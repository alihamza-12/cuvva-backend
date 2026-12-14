// Builds the real GoShorty message into MIME locally; no email or network.
const assert=require('node:assert/strict');
const nodemailer=require('nodemailer');
const {buildGoShortyEmailData}=require('../services/goShortyEmailData');
const {sendGoShortyEmail}=require('../utils/sendGoShortyEmail');
const data=buildGoShortyEmailData({policyNumber:'GSA5340212345',quoteReference:'13174-54023-12345',startDate:'2030-01-01',endDate:'2030-01-01',startTime:'10:00',endTime:'11:00',premiumAmount:19.8,underwriter:'Wakam',cardLast4:'1234'},{firstName:'Alex',clientReference:'12345678/001'},{registration:'TEST123',make:'Ford',model:'Focus'});
(async()=>{
 process.env.RESEND_goshortlyusers_API_KEY='isolated-fake-key';process.env.GOSHORTY_EMAIL_FROM='sender@example.test';
 const original=nodemailer.createTransport;let options;
 nodemailer.createTransport=()=>({sendMail:async m=>{options=m;return {accepted:[m.to]}}});
 try {assert.equal((await sendGoShortyEmail('client@example.test',data)).status,'accepted');}
 finally {nodemailer.createTransport=original}
 assert.match(options.html,/<head>[^]*<meta name="color-scheme" content="light only">/);
 assert.match(options.html,/<meta name="supported-color-schemes" content="light only">/);
 assert.match(options.html,/background:#d0d3e9/);assert.match(options.html,/color:#fff/);
 assert.match(options.html,/GSA5340212345/);assert.match(options.html,/13174-54023-12345/);
 assert.match(options.html,/cid:goshorty-app-art/);assert.equal(options.attachments[0].cid,'goshorty-app-art');
 assert(!options.html.includes('Temporary test email'));
 const result=await original({streamTransport:true,buffer:true,newline:'windows'}).sendMail(options);
 const raw=result.message.toString('utf8');const match=raw.match(/Content-Type: text\/html; charset=utf-8\r?\nContent-Transfer-Encoding: (quoted-printable|base64|7bit|8bit)\r?\n\r?\n([\s\S]*?)\r?\n--/i);assert(match,'Expected an HTML MIME part');
 let html=match[2];if(match[1].toLowerCase()==='base64')html=Buffer.from(html.replace(/\s/g,''),'base64').toString('utf8');
 if(match[1].toLowerCase()==='quoted-printable'){const b=html.replace(/=\r?\n/g,'').replace(/=([0-9A-F]{2})/gi,(_,x)=>String.fromCharCode(parseInt(x,16)));html=Buffer.from(b,'latin1').toString('utf8');}
 assert.match(html,/<meta name="color-scheme" content="light only">/);assert.match(html,/<meta name="supported-color-schemes" content="light only">/);assert.match(html,/TEST123/);assert.match(html,/cid:goshorty-app-art/);
 console.log('PASS: light-only Gmail metadata survives local Nodemailer MIME generation; dynamic fields and inline image retained. No live email sent.');
})().catch(e=>{console.error(e);process.exitCode=1});
