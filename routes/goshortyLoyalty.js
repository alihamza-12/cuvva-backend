const express=require('express');
const mongoose=require('mongoose');
const {verifyJWT,authorizeRoles}=require('../middlewares/auth');
const Customer=require('../models/GoShortyUser');
const Loyalty=require('../models/GoShortyLoyalty');
const router=express.Router();
router.use(verifyJWT,authorizeRoles('Super Admin'));
router.put('/:customerId',async(req,res,next)=>{
 try {
  const id=req.params.customerId,body=req.body;
  if(!/^[a-f\d]{24}$/i.test(id)) return res.status(400).json({message:'Invalid customer id.'});
  if(!body || Object.keys(body).length!==1 || !Number.isSafeInteger(body.points) || body.points<0 || body.points>1000000000) return res.status(400).json({message:'Points must be a whole number between 0 and 1000000000.'});
  const customer=await Customer.findOne({_id:new mongoose.Types.ObjectId(id),project:'goshorty',role:'Customer',createdBy:req.user._id}).select('_id').lean();
  if(!customer) return res.status(404).json({message:'Customer not found.'});
  const row=await Loyalty.findOneAndUpdate({_id:customer._id,project:'goshorty',createdBy:req.user._id},{$set:{points:body.points},$setOnInsert:{project:'goshorty',createdBy:req.user._id}},{upsert:true,new:true,runValidators:true});
  res.set('Cache-Control','no-store, private').json({success:true,points:row.points});
 }catch(error){if(error.code===11000)return res.status(409).json({message:'Points record could not be updated.'});next(error)}
});
module.exports=router;
