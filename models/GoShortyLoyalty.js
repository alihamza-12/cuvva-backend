const mongoose = require('mongoose');
// Customer ObjectId is the document key: one balance per GoShorty customer.
const schema = new mongoose.Schema({
  _id: {type:mongoose.Schema.Types.ObjectId,required:true},
  project: {type:String,required:true,enum:['goshorty'],default:'goshorty',immutable:true},
  createdBy: {type:mongoose.Schema.Types.ObjectId,ref:'User',required:true,immutable:true},
  points: {type:Number,required:true,min:0,max:1000000000,validate:Number.isSafeInteger},
}, {timestamps:true,versionKey:false});
module.exports = mongoose.models.GoShortyLoyalty || mongoose.model('GoShortyLoyalty',schema,'goshorty_loyalty');
