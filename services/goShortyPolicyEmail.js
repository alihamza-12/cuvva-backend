const { randomUUID } = require('crypto');
const GoShortyPolicy = require('../models/GoShortyPolicy');
const GoShortyUser = require('../models/GoShortyUser');
const Vehicle = require('../models/Vehicle');
const {buildGoShortyEmailData, durationLabel} = require('./goShortyEmailData');
const {calculatePaymentBreakdown} = require('./pdf/generatePolicyCertificate');
const { sendGoShortyEmail } = require('../utils/sendGoShortyEmail');
const { generateGoShortyDocuments } = require('./pdf/goshorty');
const STALE_MS = 2 * 60 * 1000;

// This tracks only the latest attempt, not final delivery or a durable outbox.
// The atomic per-policy claim prevents concurrent manual/automatic submissions.
async function sendPolicyTestEmail(policyId, creatorId) {
  const filter = {_id:policyId,project:'goshorty',createdBy:creatorId};
  const attemptId = randomUUID();
  const now = new Date();
  const locked = await GoShortyPolicy.findOneAndUpdate(
    {...filter,'emailDelivery.status':{$ne:'sending'}},
    {$set:{emailDelivery:{status:'sending',attemptedAt:now,attemptId}}},
    {new:true},
  );
  if (!locked) {
    const old = await GoShortyPolicy.findOne(filter).select('emailDelivery').lean();
    if (!old) return {status:'not_found',reason:'policy_not_found'};
    // A worker could have died after the provider accepted the message. Never
    // automatically resend a stale attempt; require a second explicit action.
    if (old.emailDelivery?.status === 'sending' && old.emailDelivery.attemptedAt && new Date(old.emailDelivery.attemptedAt).getTime() < Date.now()-STALE_MS) {
      const changed = await GoShortyPolicy.updateOne({...filter,'emailDelivery.status':'sending','emailDelivery.attemptedAt':old.emailDelivery.attemptedAt},{$set:{'emailDelivery.status':'unknown','emailDelivery.reason':'interrupted','emailDelivery.completedAt':now},$unset:{'emailDelivery.attemptId':1}});
      if (changed.modifiedCount) return {status:'unknown',reason:'interrupted'};
    }
    return {status:'sending',reason:'in_progress'};
  }
  let recipient;
  let result = null;
  try {
    const [customer,vehicle] = await Promise.all([
      // Full records are needed: the three PDFs print the customer's address,
      // date of birth, licence and the vehicle's make/model/VIN/value.
      GoShortyUser.findOne({_id:locked.customerId,project:'goshorty',role:'Customer',createdBy:creatorId}).lean(),
      Vehicle.findById(locked.vehicleId).lean(),
    ]);
    recipient = customer?.email;
    const data=buildGoShortyEmailData(locked,customer,vehicle) || buildLastResortEmailData(locked,customer,vehicle);
    if (!recipient) {
      result = {status:'failed',reason:'customer_missing'};
    } else if (!data) {
      result = {status:'failed',reason:'policy_details_missing'};
    } else {
      // The Schedule, Certificate and Statement of Fact are generated fresh from
      // this policy/customer/vehicle on every send, then attached to the email.
      let documents = [];
      try {
        documents = await buildPolicyDocumentAttachments(locked, customer, vehicle);
      } catch (error) {
        // Never send a confirmation that claims documents are attached when the
        // documents could not be produced; surface it as a tracked failure.
        console.error('[goshorty-mail] document generation failed:', error && error.code ? error.code : 'error', error && error.message ? error.message : '');
        result = {status:'failed',reason:'document_generation_failed'};
      }
      if (!result) result = await sendGoShortyEmail(recipient,data,documents);
    }
  } catch {
    result = {status:'unknown',reason:'provider_error'};
  }
  const details = {status:result.status,reason:result.reason || null,attemptedAt:now,completedAt:new Date(),recipient:recipient || null,messageId:result.messageId || null};
  // Proves what actually went out with this attempt, not just that it was accepted.
  console.info('[goshorty-mail] attachments:', result.attachmentNames && result.attachmentNames.length ? result.attachmentNames.join(', ') : 'none',
    result.payloadBytes !== undefined ? `| ${Math.round(result.payloadBytes/1024)} KB | ${result.elapsedMs} ms to Resend` : '');
  try {
    const saved = await GoShortyPolicy.updateOne({...filter,'emailDelivery.attemptId':attemptId},{$set:{emailDelivery:details}});
    if (!saved.matchedCount) return {status:'unknown',reason:'tracking_failed'};
  } catch {
    // The message may already have been accepted. Do not report a hard failure
    // and do not retry automatically when recording the outcome fails.
    console.error('[goshorty-mail] Unable to record email outcome. Check Resend before retrying.');
    return {status:'unknown',reason:'tracking_failed'};
  }
  return details;
}
/**
 * Fallback email data for records the strict guard rejects.
 *
 * buildGoShortyEmailData() returns null when a GoShorty customer has no
 * clientReference (records created before that field existed, or a record whose
 * allocation failed). That used to abort the whole confirmation email, which
 * also suppressed the policy documents. The client reference is optional in the
 * template, so fill it in with a safe placeholder instead of failing.
 */
function buildLastResortEmailData(policy, customer, vehicle) {
  if (!policy || !customer || !vehicle || !customer.email) return null;
  const firstName = customer.firstName || String(customer.fullName || '').trim().split(/\s+/)[0] || 'there';
  const vehicleName = [vehicle.make, vehicle.model, vehicle.variant].filter(Boolean).join(' ');
  const policyTerm = durationLabel(policy.startDate, policy.startTime, policy.endDate, policy.endTime);
  const start = new Date(policy.startDate);
  if (!vehicleName || !vehicle.registration || !policy.policyNumber || Number.isNaN(start.getTime()) || !policyTerm) return null;
  const price = Number(policy.premiumAmount);
  if (!Number.isFinite(price) || price <= 0) return null;
  const split = calculatePaymentBreakdown(price);
  return {
    firstName,
    vehicleName,
    registration: vehicle.registration,
    policyNumber: policy.policyNumber,
    quoteReference: policy.quoteReference || '',
    startDate: `${String(start.getUTCDate()).padStart(2,'0')}/${String(start.getUTCMonth()+1).padStart(2,'0')}/${start.getUTCFullYear()}`,
    startTime: policy.startTime,
    policyTerm,
    totalPaid: `£${price.toFixed(2)}`,
    insuranceProvider: policy.underwriter || 'KGM',
    clientReference: customer.clientReference || 'Not issued',
    insurancePremium: `£${split.insurancePremium}`,
    administrationFee: `£${split.adminFee}`,
    insurancePremiumTax: `£${split.insurancePremiumTax}`,
    cardLast4: policy.cardLast4,
    documentsAttached: false,
    isCancelled: policy.status === 'Cancelled',
  };
}

/**
 * Renders the three GoShorty policy PDFs for this policy and shapes them as
 * nodemailer attachments.
 */
async function buildPolicyDocumentAttachments(policy, customer, vehicle) {
  const docs = await generateGoShortyDocuments(policy, customer, vehicle);
  return Object.values(docs).map((doc) => ({
    filename: doc.filename,
    content: doc.buffer,
    contentType: 'application/pdf',
  }));
}
function describeMail(result) {
  if (result.status==='failed' && result.reason==='document_generation_failed') return 'GoShorty email was not sent: the policy documents (schedule, certificate, statement of fact) could not be generated. Check the policy and customer details.';
  if (result.status==='failed' && result.reason==='policy_details_missing') return 'GoShorty email was not sent: this policy is missing details the confirmation needs (vehicle make/model, registration, policy number, dates, times or premium).';
  if (result.status==='accepted') return 'GoShorty email accepted by Resend; delivery to the inbox is not confirmed.';
  if (result.status==='not_configured') return 'GoShorty email not sent: GoShorty email is not configured in the backend environment.';
  if (result.status==='failed') return 'GoShorty email was not sent. Check the GoShorty email configuration and policy details.';
  if (result.status==='sending') return 'An email attempt is already in progress.';
  return 'Email outcome is unknown. Check Resend activity before retrying to avoid duplicates.';
}
module.exports = {sendPolicyTestEmail, describeMail, buildPolicyDocumentAttachments};
