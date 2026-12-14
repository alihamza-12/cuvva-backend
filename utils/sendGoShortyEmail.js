const nodemailer = require('nodemailer');
const fs = require('fs');
const path = require('path');
const {renderGoShortyConfirmation}=require('../templates/goshorty/confirmation');

function classifyMailFailure(error) {
  const code = typeof error?.code === 'string' ? error.code.toUpperCase() : '';
  const response = typeof error?.response === 'string' ? error.response.toLowerCase() : '';
  if (/domain.{0,100}not verified|not verified.{0,100}domain|verify (the )?domain/.test(response)) return {status:'failed',reason:'sender_domain_unverified'};
  if (code === 'EAUTH') return {status:'failed',reason:'authentication_rejected'};
  if (code === 'EENVELOPE' || code === 'EADDRESS') return {status:'failed',reason:'sender_or_recipient_rejected'};
  if (['ETIMEDOUT','ECONNECTION','ESOCKET','EDNS','ECONNRESET','ECONNREFUSED'].includes(code)) return {status:'unknown',reason:'connection_interrupted'};
  return {status:'unknown',reason:'provider_error'};
}
const emailLinks = () => ({
  website: process.env.GOSHORTY_EMAIL_WEBSITE_URL || 'https://goshorty.co.uk/',
  quote: process.env.GOSHORTY_EMAIL_QUOTE_URL,
  login: process.env.GOSHORTY_EMAIL_LOGIN_URL,
  returnToQuote: process.env.GOSHORTY_EMAIL_RETURN_QUOTE_URL,
  app: process.env.GOSHORTY_EMAIL_APP_URL,
  ipid: process.env.GOSHORTY_EMAIL_IPID_URL,
  policyWording: process.env.GOSHORTY_EMAIL_POLICY_WORDING_URL,
  termsOfBusiness: process.env.GOSHORTY_EMAIL_TERMS_URL,
  reviews: process.env.GOSHORTY_EMAIL_REVIEWS_URL,
  help: process.env.GOSHORTY_EMAIL_HELP_URL,
  facebook: process.env.GOSHORTY_EMAIL_FACEBOOK_URL,
  instagram: process.env.GOSHORTY_EMAIL_INSTAGRAM_URL,
});
// GoShorty-only transport. Cuvva's transporter and settings are untouched.
async function sendGoShortyEmail(to, data) {
  const key = (process.env.RESEND_goshortlyusers_API_KEY || '').trim();
  const from = (process.env.GOSHORTY_EMAIL_FROM || '').trim();
  if (!key || !from) return {sent:false,status:'not_configured',reason:!key&&!from?'missing_both':!key?'missing_api_key':'missing_sender'};
  if (typeof to !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) || to.length>254) return {sent:false,status:'failed',reason:'invalid_recipient'};
  if (!data) return {sent:false,status:'failed',reason:'policy_details_missing'};
  let artwork;
  try { artwork=fs.readFileSync(path.join(__dirname,'../templates/goshorty/app-art.jpg')); }
  catch { return {sent:false,status:'failed',reason:'email_asset_missing'}; }
  try {
    const {subject,html}=renderGoShortyConfirmation(data,emailLinks());
    const text=data.isCancelled ? `Hi ${data.firstName},\n\nYour GoShorty policy record for ${data.vehicleName} (${data.registration}) is marked as cancelled.\nPolicy No: ${data.policyNumber}\nClient Reference: ${data.clientReference}\nWeb Reference: ${data.quoteReference}` : `Hi ${data.firstName},\n\nYour GoShorty policy purchase is confirmed for ${data.vehicleName} (${data.registration}).\nPolicy No: ${data.policyNumber}\nStart: ${data.startDate} ${data.startTime}\nPolicy Term: ${data.policyTerm}\nTotal Paid: ${data.totalPaid}\nInsurance Provider: ${data.insuranceProvider}\nClient Reference: ${data.clientReference}\nWeb Reference: ${data.quoteReference}`;
    const transport = nodemailer.createTransport({host:'smtp.resend.com',port:465,secure:true,connectionTimeout:10000,greetingTimeout:10000,socketTimeout:15000,auth:{user:'resend',pass:key}});
    const info = await transport.sendMail({from,to,subject,text,html,attachments:[{filename:'goshorty-app-art.jpg',content:artwork,contentType:'image/jpeg',cid:'goshorty-app-art',contentDisposition:'inline'}]});
    if (!Array.isArray(info.accepted) || !info.accepted.some(value => (typeof value === 'string' ? value : value?.address || '').toLowerCase() === to.toLowerCase())) return {sent:false,status:'failed',reason:'sender_or_recipient_rejected'};
    const messageId = typeof info.messageId === 'string' && /^[\x21-\x7e]{1,200}$/.test(info.messageId) ? info.messageId : null;
    return {sent:true,status:'accepted',reason:null,messageId};
  } catch(error) { return {sent:false,...classifyMailFailure(error)}; }
}
module.exports = {sendGoShortyEmail, classifyMailFailure};
