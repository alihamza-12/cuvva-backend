const express = require('express');
const { randomInt } = require('crypto');
const mongoose = require('mongoose');
const GoShortyPolicy = require('../models/GoShortyPolicy');
const GoShortyUser = require('../models/GoShortyUser');
const Vehicle = require('../models/Vehicle');
const { verifyJWT, authorizeRoles } = require('../middlewares/auth');
const { normalizeIncomingDate } = require('../utils/normalizeDate');
const { normalizeTime } = require('../utils/normalizeTime');
const { computePolicyStatus, withDerivedStatus, withDerivedStatuses } = require('../utils/goShortyPolicyStatus');
const { policyDateTimeToInstant } = require('../utils/policyDateTime');
const { sendPolicyTestEmail, describeMail } = require('../services/goShortyPolicyEmail');
/*
 * Boot-time self-check. A GoShorty email must always carry the Schedule,
 * Certificate and Statement of Fact. If the files on disk are an older version
 * (for example a half-applied deploy), say so once at startup instead of
 * silently emailing without documents.
 */
(() => {
  try {
    const fs = require('fs');
    const path = require('path');
    const service = fs.readFileSync(path.join(__dirname, '..', 'services', 'goShortyPolicyEmail.js'), 'utf8');
    const mailer = fs.readFileSync(path.join(__dirname, '..', 'utils', 'sendGoShortyEmail.js'), 'utf8');
    const ok = /buildPolicyDocumentAttachments/.test(service) && /application\/pdf/.test(mailer) && /pool:\s*true/.test(mailer);
    if (ok) console.info('[goshorty-mail] PDF attachments enabled: Schedule, Certificate and Statement of Fact are attached to every GoShorty email');
    else console.error('[goshorty-mail] WARNING: the GoShorty email files on disk are an OLD version - emails will go out WITHOUT the three PDFs. Run: node scripts/checkGoShortyPdfAttachments.js');
  } catch { /* never block startup on a diagnostic */ }
})();
const router=express.Router();
router.use(verifyJWT,authorizeRoles('Super Admin'));
const fields=['premiumAmount','excess','startDate','endDate','startTime','endTime','policyType','coverageType','underwriter','status','internalNotes'];
const populate=q=>q.populate('customerId','fullName email role clientReference phone lastFourDigits').populate('vehicleId','registration make model colour year').populate('createdBy','fullName role');
const scoped=req=>({_id:req.params.id,project:'goshorty',createdBy:req.user._id});
const validId=id=>typeof id==='string' && /^[a-f0-9]{24}$/i.test(id);
const digits=()=>String(randomInt(100000)).padStart(5,'0');
function prepare(body,old={}) {
 const out={}; for(const f of fields) if(body[f]!==undefined) out[f]=body[f];
 const data={...old,...out};
 for(const f of ['premiumAmount','excess']) {const n=Number(data[f]);if(data[f]==='' || !Number.isFinite(n) || (f==='premiumAmount'?n<=0:n<0)) throw Error(`Invalid ${f}.`);out[f]=n;}
 for(const f of ['startDate','endDate']) {let v=data[f]; if(v instanceof Date) v=v.toISOString().slice(0,10); const d=normalizeIncomingDate(v);if(!d || !/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d)) || new Date(d).toISOString().slice(0,10)!==d)throw Error('Invalid policy date.');out[f]=new Date(d);}
 for(const f of ['startTime','endTime']) {const t=normalizeTime(data[f]);if(t===null)throw Error('Invalid policy time.');out[f]=t;}
 const start=policyDateTimeToInstant(out.startDate,out.startTime),end=policyDateTimeToInstant(out.endDate,out.endTime);if(!start||!end)throw Error('Policy time does not exist in UK London time.');if(start>=end)throw Error('Policy end time must be later than start time.');
 if(!['Temporary Car','Temporary Van','Learner Driver','Impound','Motorhome','Drive Away'].includes(data.policyType)||!['Comprehensive','Third Party Only'].includes(data.coverageType)||!['Wakam','ERS Syndicate','Crawford'].includes(data.underwriter))throw Error('Invalid policy type, coverage or underwriter.');
 if(data.status!==undefined&&!['Upcoming','Active','Expired','Cancelled'].includes(data.status))throw Error('Invalid policy status.');
 if(data.internalNotes!==undefined&&(typeof data.internalNotes!=='string'||data.internalNotes.length>5000))throw Error('Invalid policy notes.');
 out.status=data.status==='Cancelled'?'Cancelled':computePolicyStatus({...old,...data,...out,status:'Upcoming'},new Date());return out;
}
async function conflict(customerId,vehicleId,data,except) {
 // Same-project check, equivalent to the existing policy overlap rule. No Cuvva policy is modified.
 const rows=await GoShortyPolicy.find({project:'goshorty',status:{$ne:'Cancelled'},$or:[{customerId},{vehicleId}],...(except?{_id:{$ne:except}}:{})}).lean();
 const t=(date,time)=>policyDateTimeToInstant(date,time)?.getTime();
 const start=t(data.startDate,data.startTime),end=t(data.endDate,data.endTime);
 // A legacy row with an unresolvable London time cannot be safely ruled out.
 return rows.find(p=>{const rowStart=t(p.startDate,p.startTime),rowEnd=t(p.endDate,p.endTime);return rowStart===undefined||rowEnd===undefined||(start<rowEnd&&end>rowStart)});
}
async function attemptMail(policyId, creatorId) {
 try { const result=await sendPolicyTestEmail(policyId,creatorId); console.info('[goshorty-mail] outcome:',result.status, result.reason || 'none'); return result; }
 catch { console.error('[goshorty-mail] unable to start or record attempt'); return {status:'unknown',reason:'tracking_failed'}; }
}
router.get('/',async(req,res,next)=>{try{const policies=await populate(GoShortyPolicy.find({project:'goshorty',createdBy:req.user._id})).sort({createdAt:-1});res.json({success:true,policies:withDerivedStatuses(policies)});}catch(e){next(e)}});
router.post('/',async(req,res,next)=>{try{
 const b=req.body||{};if(Object.keys(b).some(k=>![...fields,'customerId','vehicleId','cardLast4'].includes(k))||b.status!==undefined)return res.status(400).json({message:'Invalid fields.'});
 if(!validId(b.customerId)||!validId(b.vehicleId)||!/^\d{4}$/.test(String(b.cardLast4||'')))return res.status(400).json({message:'Select a customer, vehicle and four card digits.'});
 const [customer,vehicle]=await Promise.all([GoShortyUser.findOne({_id:b.customerId,project:'goshorty',role:'Customer',createdBy:req.user._id}),Vehicle.findById(b.vehicleId)]);
 if(!customer||!vehicle)return res.status(404).json({message:'Customer or vehicle not found.'});
 if(!customer.fullName||!customer.dateOfBirth||!customer.drivingLicenceNumber||!vehicle.registration||!vehicle.vehicleIdentificationNumber)return res.status(400).json({message:'Customer name, birth date, licence, vehicle registration and VIN are required.'});
 let data;try{data=prepare(b)}catch(e){return res.status(400).json({message:e.message})}
 if(await conflict(customer._id,vehicle._id,data))return res.status(409).json({message:'The customer or vehicle already has an overlapping GoShorty policy.'});
 await GoShortyPolicy.init();let policy;
 for(let i=0;i<30;i++)try{policy=await GoShortyPolicy.create({...data,project:'goshorty',customerId:customer._id,vehicleId:vehicle._id,createdBy:req.user._id,cardLast4:String(b.cardLast4),policyNumber:`GSA53402${digits()}`,quoteReference:`13174-54023-${digits()}`});break;}catch(e){if(e.code!==11000)throw e;}
 if(!policy)return res.status(503).json({message:'Could not allocate unique references; retry.'});
 // Best effort after successful creation: never touch the Cuvva user collection.
 try{await GoShortyUser.updateOne({_id:customer._id,project:'goshorty',createdBy:req.user._id},{$set:{lastFourDigits:b.cardLast4}},{runValidators:true})}catch{console.error('[goshorty-policy] customer card marker update failed')}
 const emailResult=await attemptMail(policy._id,req.user._id);res.status(201).json({success:true,message:`GoShorty policy created. ${describeMail(emailResult)}`,emailStatus:emailResult.status,policy:withDerivedStatus(await GoShortyPolicy.findById(policy._id))});
 }catch(e){if(e.name==='ValidationError')return res.status(400).json({message:'Invalid policy details.'});next(e)}});
router.use('/:id',(req,res,next)=>validId(req.params.id)?next():res.status(400).json({message:'Invalid policy id.'}));
router.get('/:id',async(req,res,next)=>{try{const p=await populate(GoShortyPolicy.findOne(scoped(req)));if(!p)return res.status(404).json({message:'Policy not found.'});res.json({success:true,policy:withDerivedStatus(p)})}catch(e){next(e)}});
router.post('/:id/email',async(req,res,next)=>{try{
 if(req.body && Object.keys(req.body).length) return res.status(400).json({message:'No recipient or other fields may be supplied.'});
 const result=await attemptMail(req.params.id,req.user._id);
 if(result.status==='not_found') return res.status(404).json({message:'Policy not found.'});
 if(result.status==='sending') return res.status(409).json({message:describeMail(result),emailStatus:result.status});
 res.json({success:true,message:describeMail(result),emailStatus:result.status,policy:withDerivedStatus(await populate(GoShortyPolicy.findOne(scoped(req))))});
 }catch(e){next(e)}});
router.patch('/:id',async(req,res,next)=>{try{const b=req.body||{};if(!Object.keys(b).length||Object.keys(b).some(k=>!fields.includes(k)))return res.status(400).json({message:'Invalid update fields.'});const p=await GoShortyPolicy.findOne(scoped(req));if(!p)return res.status(404).json({message:'Policy not found.'});let data;try{data=prepare(b,p.toObject())}catch(e){return res.status(400).json({message:e.message})}if(data.status!=='Cancelled'&&await conflict(p.customerId,p.vehicleId,data,p._id))return res.status(409).json({message:'The customer or vehicle already has an overlapping GoShorty policy.'});p.set(data);await p.save();const emailResult=await attemptMail(p._id,req.user._id);res.json({success:true,message:`GoShorty policy updated. ${describeMail(emailResult)}`,emailStatus:emailResult.status,policy:withDerivedStatus(await populate(GoShortyPolicy.findOne(scoped(req))))})}catch(e){if(e.name==='ValidationError')return res.status(400).json({message:'Invalid policy details.'});next(e)}});
router.delete('/:id',async(req,res,next)=>{try{const p=await GoShortyPolicy.findOneAndDelete(scoped(req));if(!p)return res.status(404).json({message:'Policy not found.'});res.json({success:true,message:'GoShorty policy deleted.'})}catch(e){next(e)}});
module.exports=router;
