const mongoose = require('mongoose');
// Independent from Cuvva Policy: its hooks, indexes, jobs and collection stay unchanged.
const schema = new mongoose.Schema({
  project: {type:String, enum:['goshorty'], required:true, default:'goshorty', immutable:true},
  policyNumber:{type:String,required:true,unique:true,match:/^GSA53402\d{5}$/},
  quoteReference:{type:String,required:true,unique:true,match:/^13174-54023-\d{5}$/},
  customerId:{type:mongoose.Schema.Types.ObjectId,ref:'GoShortyUser',required:true,immutable:true},
  vehicleId:{type:mongoose.Schema.Types.ObjectId,ref:'Vehicle',required:true,immutable:true},
  createdBy:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true,immutable:true},
  premiumAmount:{type:Number,required:true,min:0.01}, excess:{type:Number,default:500,min:0},
  cardLast4:{type:String,required:true,match:/^\d{4}$/},
  startDate:{type:Date,required:true},endDate:{type:Date,required:true},startTime:{type:String,required:true},endTime:{type:String,required:true},
  policyType:{type:String,required:true,enum:['Temporary Car','Temporary Van','Learner Driver','Impound','Motorhome','Drive Away']},
  coverageType:{type:String,required:true,enum:['Comprehensive','Third Party Only']},
  underwriter:{type:String,required:true,enum:['Wakam','ERS Syndicate','Crawford']},
  // Absent for policies created before email tracking; do not imply past delivery.
  emailDelivery: {
    status:{type:String,enum:['sending','accepted','failed','not_configured','unknown'],default:undefined},
    reason:{type:String,default:undefined},
    attemptedAt:{type:Date,default:undefined},
    completedAt:{type:Date,default:undefined},
    recipient:{type:String,default:undefined},
    messageId:{type:String,default:undefined},
    attemptId:{type:String,default:undefined,select:false},
  },
  status:{type:String,default:'Upcoming',enum:['Upcoming','Active','Expired','Cancelled']},internalNotes:{type:String,trim:true,maxlength:5000},
},{timestamps:true});
schema.index({createdBy:1,createdAt:-1});schema.index({customerId:1});schema.index({vehicleId:1});
module.exports=mongoose.models.GoShortyPolicy || mongoose.model('GoShortyPolicy',schema,'goshorty_policies');
