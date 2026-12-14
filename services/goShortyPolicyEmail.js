const { randomUUID } = require('crypto');
const GoShortyPolicy = require('../models/GoShortyPolicy');
const GoShortyUser = require('../models/GoShortyUser');
const Vehicle = require('../models/Vehicle');
const {buildGoShortyEmailData} = require('./goShortyEmailData');
const { sendGoShortyEmail } = require('../utils/sendGoShortyEmail');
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
  let result;
  try {
    const [customer,vehicle] = await Promise.all([
      GoShortyUser.findOne({_id:locked.customerId,project:'goshorty',role:'Customer',createdBy:creatorId}).select('email fullName firstName clientReference').lean(),
      Vehicle.findById(locked.vehicleId).select('registration make model variant').lean(),
    ]);
    recipient = customer?.email;
    const data=buildGoShortyEmailData(locked,customer,vehicle);
    result = recipient ? await sendGoShortyEmail(recipient,data) : {status:'failed',reason:'customer_missing'};
  } catch {
    result = {status:'unknown',reason:'provider_error'};
  }
  const details = {status:result.status,reason:result.reason || null,attemptedAt:now,completedAt:new Date(),recipient:recipient || null,messageId:result.messageId || null};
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
function describeMail(result) {
  if (result.status==='accepted') return 'GoShorty email accepted by Resend; delivery to the inbox is not confirmed.';
  if (result.status==='not_configured') return 'GoShorty email not sent: GoShorty email is not configured in the backend environment.';
  if (result.status==='failed') return 'GoShorty email was not sent. Check the GoShorty email configuration and policy details.';
  if (result.status==='sending') return 'An email attempt is already in progress.';
  return 'Email outcome is unknown. Check Resend activity before retrying to avoid duplicates.';
}
module.exports = {sendPolicyTestEmail, describeMail};
