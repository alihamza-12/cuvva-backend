const {policyDateTimeToInstant} = require('../utils/policyDateTime');
const {calculatePaymentBreakdown} = require('./pdf/generatePolicyCertificate');

function durationLabel(startDate, startTime, endDate, endTime) {
  const start=policyDateTimeToInstant(startDate,startTime);
  const end=policyDateTimeToInstant(endDate,endTime);
  if(!start || !end || end<=start) return null;
  let mins=Math.round((end-start)/60000);
  const days=Math.floor(mins/1440);mins%=1440;
  const hours=Math.floor(mins/60);mins%=60;
  return [[days,'Day'],[hours,'Hour'],[mins,'Minute']].filter(([n])=>n).map(([n,u])=>`${n} ${u}${n===1?'':'s'}`).join(' ');
}
function dateLabel(date){const d=new Date(date);return Number.isNaN(d.getTime())?null:`${String(d.getUTCDate()).padStart(2,'0')}/${String(d.getUTCMonth()+1).padStart(2,'0')}/${d.getUTCFullYear()}`;}
function buildGoShortyEmailData(policy,customer,vehicle){
  if(!policy || !customer || !vehicle) return null;
  const firstName=customer.firstName || String(customer.fullName||'').trim().split(/\s+/)[0];
  const vehicleName=[vehicle.make,vehicle.model,vehicle.variant].filter(Boolean).join(' ');
  const policyTerm=durationLabel(policy.startDate,policy.startTime,policy.endDate,policy.endTime);
  const date=dateLabel(policy.startDate), price=Number(policy.premiumAmount);
  if(!firstName || !vehicleName || !vehicle.registration || !policy.policyNumber || !policy.quoteReference || !customer.clientReference || !policy.underwriter || !date || !policy.startTime || !policyTerm || !Number.isFinite(price) || price<=0) return null;
  // Explicitly requested Cuvva-style estimate; not a payment processor record.
  const split=calculatePaymentBreakdown(price);
  return {firstName,vehicleName,registration:vehicle.registration,policyNumber:policy.policyNumber,quoteReference:policy.quoteReference,startDate:date,startTime:policy.startTime,policyTerm,totalPaid:`£${price.toFixed(2)}`,insuranceProvider:policy.underwriter,clientReference:customer.clientReference,insurancePremium:`£${split.insurancePremium}`,administrationFee:`£${split.adminFee}`,insurancePremiumTax:`£${split.insurancePremiumTax}`,cardLast4:policy.cardLast4,documentsAttached:false,isCancelled:policy.status==='Cancelled'};
}
module.exports={buildGoShortyEmailData,durationLabel,dateLabel};
