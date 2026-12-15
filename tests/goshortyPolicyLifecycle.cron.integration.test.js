// Isolated accelerated real-cron smoke test: no app/server, no live DB or SMTP.
const assert = require('node:assert/strict');
const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const cron = require('node-cron');
(async () => {
  delete process.env.POLICY_RETENTION_DAYS;
  const mongo = await MongoMemoryServer.create({ instance: { ip:'127.0.0.1', dbName:'gs_cron' } });
  const tasks=[]; const schedules=[]; const original=cron.schedule;
  try {
    await mongoose.connect(mongo.getUri());
    const Policy=require('../models/GoShortyPolicy'), History=require('../models/GoShortyPolicyHistory');
    const today=new Date(); const day=offset=>new Date(Date.UTC(today.getUTCFullYear(),today.getUTCMonth(),today.getUTCDate()+offset));
    const common={project:'goshorty',createdBy:new mongoose.Types.ObjectId(),customerId:new mongoose.Types.ObjectId(),vehicleId:new mongoose.Types.ObjectId(),
      premiumAmount:20,excess:500,cardLast4:'1234',policyType:'Temporary Car',coverageType:'Comprehensive',underwriter:'Wakam',updatedAt:new Date()};
    const active={...common,_id:new mongoose.Types.ObjectId(),policyNumber:'GSA5340210001',quoteReference:'13174-54023-10001',status:'Expired',startDate:day(-1),endDate:day(1),startTime:'00:00',endTime:'23:59'};
    const old={...common,_id:new mongoose.Types.ObjectId(),policyNumber:'GSA5340210002',quoteReference:'13174-54023-10002',status:'Active',startDate:day(-31),endDate:day(-30),startTime:'09:00',endTime:'11:00'};
    const foreign={...old,_id:new mongoose.Types.ObjectId(),project:'cuvva'};
    await Policy.collection.insertMany([active,old,foreign]);
    // Keep the production callbacks and timezone, but accelerate both schedules
    // to one second; the exact production cron expressions are tested separately.
    cron.schedule=(expression,callback,options)=>{
      schedules.push(expression);const task=original.call(cron,'*/1 * * * * *',callback,options);tasks.push(task);return task;
    };
    require('../utils/cron/goShortyPolicyLifecycle').startGoShortyPolicyLifecycle();
    await new Promise(resolve=>setTimeout(resolve,3500));
    assert.deepEqual(schedules,['*/15 * * * * *','0 0,6,12,18 * * *']);
    assert.equal((await Policy.collection.findOne({_id:active._id})).status,'Active');
    assert.equal(await Policy.collection.findOne({_id:old._id}),null);
    assert.ok(await History.collection.findOne({_id:old._id,vehicleId:old.vehicleId,customerId:old.customerId}));
    assert.ok(await Policy.collection.findOne({_id:foreign._id}));
    console.log('PASS: actual accelerated cron callbacks update GoShorty status and archive/delete only eligible GoShorty policies');
  } finally {
    cron.schedule=original; for(const task of tasks) task.stop();
    await mongoose.disconnect(); await mongo.stop();
  }
})().catch(e=>{console.error(e);process.exitCode=1});
