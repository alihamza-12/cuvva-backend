// GoShorty-only email renderer. Values are supplied by the policy email service.
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const e = escapeHtml;
const safeUrl = value => { try { const u=new URL(value); return ['https:','mailto:','tel:'].includes(u.protocol) ? e(u.href) : ''; } catch { return ''; } };
const link = (label, url, color='#267a43') => {const u=safeUrl(url);return u?`<a href="${u}" style="color:${color};text-decoration:underline;">${e(label)}</a>`:`<span style="color:${color};text-decoration:underline;">${e(label)}</span>`;};
const button = (label, url, light=false) => {const u=safeUrl(url);const style=`display:inline-block;background:${light?'#70e8a1':'#004a09'};color:${light?'#063512':'#fff'};padding:18px 28px;border-radius:40px;font-family:Georgia,serif;font-size:21px;font-weight:bold;text-decoration:none;box-sizing:border-box;max-width:100%;overflow-wrap:anywhere;`;return u?`<a href="${u}" style="${style}">${e(label)} &nbsp;⊕</a>`:`<span style="${style}">${e(label)} &nbsp;⊕</span>`;};
const row=(label,value)=>`<tr><td class="gs-detail-label" style="padding:8px 4px;font:20px Arial,sans-serif;color:#5c5c63;">${e(label)}:</td><td class="gs-detail-value" align="right" style="padding:8px 4px;font:bold 20px Arial,sans-serif;color:#22834f;overflow-wrap:anywhere;word-break:break-word;">${e(value)}</td></tr>`;
/** Pure renderer: no network, database or mail operations. */
function renderGoShortyConfirmation(d, links={}) {
 const ref=String(d.clientReference ?? '').replace(/[\r\n]/g,' ');
 const subject=d.isCancelled ? `Your GoShorty policy update | Client Ref: ${ref}` : `Your Confirmation of Cover! GoShorty Client Ref: ${ref}`;
 const breakdown = d.insurancePremium != null && d.administrationFee != null && d.insurancePremiumTax != null ? `<p style="font:15px Arial,sans-serif;color:#555;text-align:center;">Payment Breakdown - Insurance Premium: <b>${e(d.insurancePremium)}</b><br>Administration Fee: <b>${e(d.administrationFee)}</b> IPT (Insurance Premium Tax): <b>${e(d.insurancePremiumTax)}</b></p>` : '';
 const documents = d.documentsAttached === true ? 'Your insurance documents are attached to this email.<br>' : '';
 const documentLinks = links.ipid || links.policyWording || links.termsOfBusiness;
 const card = d.cardLast4 && /^\d{4}$/.test(String(d.cardLast4)) ? `<p style="font:15px Arial,sans-serif;color:#555;text-align:center;">Card ending ${e(d.cardLast4)}</p>` : '';
 const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only"><title>${e(subject)}</title><style>
@media screen and (max-width: 600px) {
  .gs-email-content { padding-left:12.5% !important; padding-right:12.5% !important; }
  .gs-nav { font-size:12px !important; }
  .gs-hero { font-size:30px !important; margin-top:55px !important; }
  .gs-intro { font-size:13px !important; line-height:1.7 !important; }
  .gs-detail-title { font-size:20px !important; }
  .gs-detail-label, .gs-detail-value { font-size:14px !important; }
  .gs-provider { font-size:13px !important; }
}
@media screen and (max-width: 350px) { .gs-hero { font-size:26px !important; } }
</style></head>
<body style="margin:0;padding:0;background:#eff0f7"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background:#d0d3e9;table-layout:fixed;"><tr><td class="gs-email-content" style="padding:28px 9%;">
<table role="presentation" width="100%"><tr><td></td><td class="gs-nav" align="right" style="font:16px Arial,sans-serif;">${link('Get A Quote',links.quote)} &nbsp;&nbsp;&nbsp; ${link('Login',links.login,'#7298d7')}</td></tr></table>
<h1 class="gs-hero" style="font:bold 44px/1.08 Georgia,serif;color:#fff;margin:68px 0 30px;">${d.isCancelled ? 'Policy update' : "You're covered,<br>be on your way!"}</h1>
<p class="gs-intro" style="font:18px/1.8 Arial,sans-serif;color:#fff;">Hey there, ${e(d.firstName)},</p>
<p class="gs-intro" style="font:18px/1.8 Arial,sans-serif;color:#fff;">${d.isCancelled ? `Your GoShorty policy record for <b>${e(d.vehicleName)}</b> with registration <b>${e(d.registration)}</b> is marked as cancelled.` : `Great news! Your GoShorty policy purchase is officially confirmed on <b>${e(d.vehicleName)}</b> with registration <b>${e(d.registration)}</b>.<br>We're thrilled you've chosen ${link('GoShorty',links.website,'#7298d7')} for your temporary insurance needs.`}</p>
<h2 class="gs-detail-title" style="font:bold 29px Georgia,serif;color:#303039;text-align:center;margin:48px 0 22px;">Policy Details</h2>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="table-layout:fixed;width:100%;">${row('Registration',d.registration)}${row('Policy No',d.policyNumber)}${row('Start Date',d.startDate)}${row('Start Time',d.startTime)}${row('Policy Term',d.policyTerm)}${row('Total Paid',d.totalPaid)}</table>
<p class="gs-provider" style="font:18px/1.8 Arial,sans-serif;color:#595a60;text-align:center;margin-top:50px;">Insurance Provider: <b style="color:#303039;">${e(d.insuranceProvider)}</b><br>Client Reference No: <b style="color:#303039;">${e(d.clientReference)}</b></p>${breakdown}${card}
<p style="font:bold 21px/1.5 Arial,sans-serif;color:#075c26;text-align:center;margin-top:48px;">Need more cover? Get another quote<br>in the new GoShorty App:</p><p style="text-align:center;margin:25px 0 72px;">${button('Get a New Quote',links.quote)}</p>
${documentLinks ? `<h2 style="font:bold 29px Georgia,serif;color:#303039;text-align:center;">Important Documents</h2>${links.ipid ? `<p style="text-align:center;">${button('IPID',links.ipid)}</p>` : ''}${links.policyWording ? `<p style="text-align:center;">${button('Policy Wording',links.policyWording)}</p>` : ''}${links.termsOfBusiness ? `<p style="text-align:center;">${button('Terms of Business',links.termsOfBusiness)}</p>` : ''}` : ''}
<p style="font:16px/1.9 Arial,sans-serif;color:#fff;margin-top:65px;">Web Reference: ${e(d.quoteReference)}</p>${documents ? `<p style="font:18px/1.8 Arial,sans-serif;color:#fff;">${documents}</p>` : ''}${links.app ? `<p style="text-align:center;">${button('Launch the GoShorty App',links.app)}</p>` : ''}
<p style="font:17px/1.8 Arial,sans-serif;color:#5c5c63;text-align:right;margin:90px 0 60px;">For policy enquiries email:<br>${link('info@goshorty.co.uk','mailto:info@goshorty.co.uk','#5c5c63')}<br>For claims queries contact: <b style="font-size:22px;">${link('0333 555 5909','tel:03335555909','#303039')}</b></p>
<p style="font:bold 18px Arial,sans-serif;color:#ce71e7;text-align:center;">BE ON YOUR WAY</p><h2 style="font:38px/1.1 Georgia,serif;color:#222;text-align:center;margin:12px 0;">Ready to hit the<br>road?</h2><p style="font:18px/1.8 Arial,sans-serif;color:#626269;text-align:center;">Complete your journey by turning that quote into reality. Just a click away from worry-free driving - hit the button below and let's make it official.</p><p style="text-align:center;margin:24px 0 90px;">${button('Return To Your Quote',links.returnToQuote,true)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td width="56%" valign="top"><span style="font:bold 18px/1.3 Arial,sans-serif;color:#ce71e7;">YOUR NEW WAY TO GO</span><p style="font:36px/1.05 Georgia,serif;margin:8px 0;">Introducing the GoShorty App!</p><p style="font:18px/1.8 Arial,sans-serif;color:#626269;">We're all about making your journey even easier. See your quotes, purchases and documents all in one place with the GoShorty App. You can even buy more cover even quicker than it is already.</p></td><td width="44%" valign="top" align="center"><img src="cid:goshorty-app-art" alt="GoShorty App" style="display:block;width:100%;max-width:180px;height:auto;"></td></tr></table><p style="margin:40px 0 25px;">${button('Download The App',links.app,true)}</p><p style="font:38px/1.1 Georgia,serif;color:#222;text-align:center;">We are<br>rated<br>Excellent<br>on<br>Trustpilot!</p><p style="text-align:center;color:#fff;font:28px Arial,sans-serif;"><span style="background:#00a879;">★ ★ ★ ★ ★</span><br>${link('Read all reviews',links.reviews,'#7298d7')}</p>
<p style="font:18px/1.8 Arial,sans-serif;color:#626269;margin-top:45px;">Remember you can always visit our website at ${link('GoShorty.co.uk',links.website)} to explore your next journey and get a ${link('quick quote.',links.quote)}</p><p style="font:18px/1.8 Arial,sans-serif;color:#626269;">Seize the wheel and make that quote your next unforgettable adventure!</p><p style="font:18px Arial,sans-serif;color:#626269;">The GoShorty Crew</p><p style="font:bold 38px Arial,sans-serif;color:#fff;margin:46px 0;">GoShorty</p>
<p style="font:15px/1.5 Arial,sans-serif;color:#5c5c63;margin-top:70px;">Questions or concerns? Get in touch with us at ${link('info@goshorty.co.uk','mailto:info@goshorty.co.uk','#7298d7')} or visit our ${link('Help Center.',links.help)}<br>Never miss a beat! Follow us on ${link('Facebook',links.facebook)} and ${link('Instagram.',links.instagram)}</p>
<p style="font:15px/1.5 Arial,sans-serif;color:#5c5c63;margin-top:35px;">We are a UK based insurance broker and we are authorised and regulated by the Financial Conduct Authority under reference number 751221. ${link('GoShorty.co.uk',links.website,'#7298d7')} is a trading style of Complex to Clear Group Limited registered in England and Wales. Company Registration Number 05044963. Data Protection Registration ZA456686.</p>
<p style="font:15px/1.5 Arial,sans-serif;color:#5c5c63;margin-top:35px;">The content of this email is confidential and intended for the recipient specified in message only. It is strictly forbidden to share any part of this message with any third party, without a written consent of the sender. If you received this message by mistake, please reply to this message and follow with its deletion, so that we can ensure such a mistake does not occur in the future.</p>
</td></tr></table></td></tr></table></body></html>`;
 return {subject,html};
}
// Cuvva's existing split is an estimate, not evidence of GoShorty charges.
// Preview-only: obtain actual insurer/broker amounts before customer use.
function calculateCuvvaStylePreviewBreakdown(total) {
 const result = require('../../services/pdf/generatePolicyCertificate').calculatePaymentBreakdown(total);
 return {insurancePremium:`£${result.insurancePremium}`,administrationFee:`£${result.adminFee}`,insurancePremiumTax:`£${result.insurancePremiumTax}`};
}
module.exports={renderGoShortyConfirmation,calculateCuvvaStylePreviewBreakdown};
