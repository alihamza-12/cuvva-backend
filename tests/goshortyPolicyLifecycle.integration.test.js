// Disposable, loopback-only MongoDB. Never import server.js or start scheduled jobs.
const assert = require('node:assert/strict');
const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
(async () => {
  process.env.JWT_SECRET = 'isolated-test-only';
  delete process.env.POLICY_RETENTION_DAYS;
  const mongo = await MongoMemoryServer.create({ instance: { ip: '127.0.0.1', dbName: 'gs_lifecycle' } });
  let server;
  try {
    await mongoose.connect(mongo.getUri());
    const User = require('../models/User'), GS = require('../models/GoShortyUser'), Vehicle = require('../models/Vehicle');
    const GP = require('../models/GoShortyPolicy'), History = require('../models/GoShortyPolicyHistory'), Audit = require('../models/AuditLog');
    const { updateGoShortyStatuses, runGoShortyRetention, dueForDeletion, retentionDays } = require('../utils/cron/goShortyPolicyLifecycle');
    const { getPolicyWindow } = require('../utils/goShortyPolicyStatus');
    const admin = await User.create({ fullName: 'Admin', email: 'admin@example.test', password: 'password', role: 'Super Admin' });
    const other = await User.create({ fullName: 'Other', email: 'other@example.test', password: 'password', role: 'Super Admin' });
    const customer = await GS.create({ project:'goshorty', fullName:'Jane Example', email:'customer@example.test', password:'strong-pass', role:'Customer', dateOfBirth:'1990-01-01', gender:'Other', drivingLicenceNumber:'TEST00001', createdBy:admin._id });
    const vehicle = await Vehicle.create({ createdBy:admin._id, registration:'TEST123', make:'Ford', model:'Focus', year:2020, vehicleIdentificationNumber:'ABC123456', fuelType:'PETROL' });
    const now = new Date('2026-09-30T12:00:00Z');
    let seq = 0;
    const make = async (overrides = {}) => {
      seq++;
      const p = { _id:new mongoose.Types.ObjectId(), project:'goshorty', createdBy:admin._id, customerId:customer._id, vehicleId:vehicle._id,
        policyNumber:`GSA53402${String(seq).padStart(5,'0')}`, quoteReference:`13174-54023-${String(seq).padStart(5,'0')}`,
        premiumAmount:20, excess:500, cardLast4:'1234', policyType:'Temporary Car', coverageType:'Comprehensive', underwriter:'Wakam',
        startDate:new Date('2026-09-10'), endDate:new Date('2026-09-10'), startTime:'09:00', endTime:'11:00', status:'Active', updatedAt:new Date('2026-09-01'), ...overrides };
      await GP.collection.insertOne(p); return p;
    };
    const due = await make();
    const young = await make({ startDate:new Date('2026-09-11'), endDate:new Date('2026-09-11') });
    const active = await make({ startDate:new Date('2026-09-30'), endDate:new Date('2026-09-30'), startTime:'11:00', endTime:'14:00', status:'Expired' });
    const future = await make({ startDate:new Date('2026-10-01'), endDate:new Date('2026-10-01'), status:'Active' });
    const cancelled = await make({ startDate:new Date('2026-09-01'), endDate:new Date('2026-09-01'), status:'Cancelled' });
    const invalid = await make({ startDate:new Date('2026-03-29'), endDate:new Date('2026-03-29'), startTime:'01:30', endTime:'03:30', status:'Expired' });
    const wrongProject = await make({ project:'cuvva' });
    const cuvvaId = new mongoose.Types.ObjectId();
    await mongoose.connection.db.collection('policies').insertOne({ _id:cuvvaId, status:'Active', endDate:new Date('2020-01-01') });
    const window=getPolicyWindow(due), boundary=window.endMs + 20*86400000;
    assert.equal(dueForDeletion(due,new Date(boundary-1)),false);
    assert.equal(dueForDeletion(due,new Date(boundary)),true);
    assert.equal(retentionDays(),20);
    process.env.POLICY_RETENTION_DAYS='bad'; await assert.rejects(runGoShortyRetention({now}),/disabled/); delete process.env.POLICY_RETENTION_DAYS;
    const statusResult=await updateGoShortyStatuses(now);
    assert.equal(statusResult.skippedInvalid,1);
    assert.equal((await GP.collection.findOne({_id:due._id})).status,'Expired');
    assert.equal((await GP.collection.findOne({_id:active._id})).status,'Active');
    assert.equal((await GP.collection.findOne({_id:future._id})).status,'Upcoming');
    assert.equal((await GP.collection.findOne({_id:cancelled._id})).status,'Cancelled');
    assert.equal((await GP.collection.findOne({_id:wrongProject._id})).status,'Active');
    assert.equal((await mongoose.connection.db.collection('policies').findOne({_id:cuvvaId})).status,'Active');
    let r=await runGoShortyRetention({now,dryRun:true}); assert.equal(r.due,2); assert.equal(r.deleted,0); assert.equal(await History.countDocuments(),0);
    // The operator CLI is read-only and does not start app/server.js or seed users.
    const { promisify }=require('node:util'); const execFile=promisify(require('node:child_process').execFile);
    const before=await GP.countDocuments();
    const cli=await execFile(process.execPath,['scripts/dryRunGoShortyRetention.js'],{cwd:require('node:path').resolve(__dirname,'..'),env:{...process.env,MONGODB_URI:mongo.getUri(),POLICY_RETENTION_DAYS:'20'}});
    assert.match(cli.stdout,/Read-only preview/); assert.equal(await GP.countDocuments(),before); assert.equal(await History.countDocuments(),0);

    // Failure to archive must retain the policy and prevent any audit/delete.
    const originalArchive=History.updateOne; History.updateOne=async()=>{throw new Error('simulated archive failure')};
    r=await runGoShortyRetention({now}); assert.equal(r.failed,2); assert.equal(await GP.countDocuments({_id:{$in:[due._id,cancelled._id]}}),2); assert.equal(await Audit.countDocuments(),0); History.updateOne=originalArchive;
    // Failure to audit also leaves policy intact; subsequent retries must not double-count.
    const originalAudit=Audit.updateOne; Audit.updateOne=async()=>{throw new Error('simulated audit failure')};
    r=await runGoShortyRetention({now}); assert.equal(r.failed,2); assert.equal(await GP.countDocuments({_id:{$in:[due._id,cancelled._id]}}),2); assert.equal(await History.countDocuments(),2); Audit.updateOne=originalAudit;
    server=await new Promise(ok=>{const s=require('../app').listen(0,'127.0.0.1',()=>ok(s))});
    const path=`http://127.0.0.1:${server.address().port}/api/management/goshorty-users/${customer._id}/vehicles`;
    const token=user=>jwt.sign({id:String(user._id)},process.env.JWT_SECRET);
    const fetchHistory=async(user)=>{const res=await fetch(path,{headers:{cookie:`accessToken=${token(user)}`}});return {status:res.status,body:await res.json()}};
    let hist=await fetchHistory(admin); assert.equal(hist.status,200); assert.equal(hist.body.vehicles[0].policyCount,6); // 6 live GoShorty rows; archives must not double-count
    assert.equal((await fetchHistory(other)).status,404);
    // Concurrent edit extends the due row after archive but before deletion.
    let edited=false; Audit.updateOne=async function(filter,update,options){
      const result=await originalAudit.call(this,filter,update,options);
      if(!edited && String(filter._id)===String(due._id)) { edited=true; await GP.collection.updateOne({_id:due._id},{$set:{endDate:new Date('2027-01-01'),updatedAt:new Date('2026-09-30')}}); }
      return result;
    };
    r=await runGoShortyRetention({now}); Audit.updateOne=originalAudit;
    assert.equal(r.deleted,1); assert.equal(r.skipped,3); assert.ok(await GP.collection.findOne({_id:due._id})); assert.equal(await GP.collection.findOne({_id:cancelled._id}),null);
    hist=await fetchHistory(admin); assert.equal(hist.body.vehicles[0].policyCount,6); // 5 live + 1 deleted
    assert.equal((await Audit.findById(cancelled._id)).success,true);
    assert.equal(await GP.collection.findOne({_id:wrongProject._id}).then(Boolean),true);
    assert.ok(await mongoose.connection.db.collection('policies').findOne({_id:cuvvaId}));
    // Repeat sweep is safe; the preserved young/active/future/invalid rows survive.
    r=await runGoShortyRetention({now}); assert.equal(r.deleted,0); assert.equal(await History.countDocuments(),2);
    assert.equal((await fetchHistory(admin)).body.vehicles[0].policyCount,6);
    for(const p of [due,young,active,future,invalid]) assert.ok(await GP.collection.findOne({_id:p._id}));
    // Legacy same-date overnight policies roll the London calendar day, not
    // 24 hours; on spring-forward night those are different durations.
    const legacy={startDate:new Date('2026-03-28'),endDate:new Date('2026-03-28'),startTime:'23:00',endTime:'03:00',status:'Upcoming'};
    const legacyWindow=getPolicyWindow(legacy);
    assert.equal(legacyWindow.endMs,Date.parse('2026-03-29T02:00:59.999Z'));
    assert.equal(require('../utils/goShortyPolicyStatus').computePolicyStatus(legacy,new Date('2026-03-29T02:01:00Z')),'Expired');
    // An overdue policy is actually selected at the 20-day boundary (the
    // coarse query must not postpone deletion by its timezone slack).
    const boundaryPolicy=await make({startDate:new Date('2026-09-01'),endDate:new Date('2026-09-01'),status:'Expired'});
    const boundaryTime=getPolicyWindow(boundaryPolicy).endMs+20*86400000;
    assert.equal((await runGoShortyRetention({now:new Date(boundaryTime-1)})).deleted,0);
    assert.equal((await runGoShortyRetention({now:new Date(boundaryTime)})).deleted,1);
    assert.equal(await GP.collection.findOne({_id:boundaryPolicy._id}),null);
    // Competing processes cannot delete twice or inflate the archive count.
    const concurrent=await make({startDate:new Date('2026-08-01'),endDate:new Date('2026-08-01'),status:'Expired'});
    const runs=await Promise.all([runGoShortyRetention({now}),runGoShortyRetention({now})]);
    assert.equal(runs[0].deleted+runs[1].deleted,1);
    assert.equal(await History.countDocuments({_id:concurrent._id}),1);
    assert.equal((await Audit.findById(concurrent._id)).success,true);
    assert.equal((await fetchHistory(admin)).body.vehicles[0].policyCount,8);
    // Like Cuvva, old policies must keep the customer's vehicle in the
    // selection history, with a correct count and latest policy/date. Multiple
    // old policies and one still-live policy share the same vehicle.
    const secondVehicle=await Vehicle.create({createdBy:admin._id, registration:'TEST456', make:'Honda', model:'Jazz', year:2019, vehicleIdentificationNumber:'DEF456789', fuelType:'PETROL'});
    const oldA=await make({vehicleId:secondVehicle._id,startDate:new Date('2026-08-01'),endDate:new Date('2026-08-01'),status:'Expired'});
    const oldB=await make({vehicleId:secondVehicle._id,startDate:new Date('2026-09-02'),endDate:new Date('2026-09-02'),status:'Expired'});
    const current=await make({vehicleId:secondVehicle._id,startDate:new Date('2026-09-25'),endDate:new Date('2026-09-25'),status:'Expired'});
    // A foreign creator's history and a Cuvva row must never be merged.
    const outsider=await History.create({_id:new mongoose.Types.ObjectId(),project:'goshorty',createdBy:other._id,customerId:customer._id,vehicleId:secondVehicle._id,policyNumber:'FOREIGN',lastUsedAt:new Date('2035-01-01')});
    const beforeHistory=await fetchHistory(admin);
    const rowBefore=beforeHistory.body.vehicles.find(v=>String(v._id)===String(secondVehicle._id));
    assert.equal(rowBefore.policyCount,3);assert.equal(rowBefore.lastPolicyNumber,current.policyNumber);
    assert.equal((await runGoShortyRetention({now})).deleted,2);
    assert.equal(await GP.collection.findOne({_id:oldA._id}),null);assert.equal(await GP.collection.findOne({_id:oldB._id}),null);
    const afterHistory=await fetchHistory(admin);
    const rowAfter=afterHistory.body.vehicles.find(v=>String(v._id)===String(secondVehicle._id));
    assert.equal(rowAfter.policyCount,3);assert.equal(rowAfter.lastPolicyNumber,current.policyNumber);
    assert.equal(new Date(rowAfter.lastUsedAt).getTime(),getPolicyWindow(current).endMs);
    // When the last live policy is later deleted by retention, history still
    // exposes the latest archived policy and accurate count.
    assert.equal((await runGoShortyRetention({now:new Date('2026-10-20T12:00:00Z')})).deleted,2); // second vehicle + one other aged row
    const allArchived=await fetchHistory(admin);
    const archivedRow=allArchived.body.vehicles.find(v=>String(v._id)===String(secondVehicle._id));
    assert.equal(archivedRow.policyCount,3);assert.equal(archivedRow.lastPolicyNumber,current.policyNumber);
    assert.equal(new Date(archivedRow.lastUsedAt).getTime(),getPolicyWindow(current).endMs);
    await History.deleteOne({_id:outsider._id});
    // Unchanged Cuvva convention for the two DST seasons and its end-minute.
    for (const [start,end,startUTC,expiryUTC] of [
      ['2026-01-15','2026-01-15','2026-01-15T10:00:00Z','2026-01-15T11:01:00Z'],
      ['2026-07-15','2026-07-15','2026-07-15T09:00:00Z','2026-07-15T10:01:00Z']
    ]) {
      const p={ startDate:new Date(start),endDate:new Date(end),startTime:'10:00',endTime:'11:00',status:'Upcoming' };
      const {computePolicyStatus}=require('../utils/goShortyPolicyStatus');
      assert.equal(computePolicyStatus(p,new Date(Date.parse(startUTC)-1)),'Upcoming');
      assert.equal(computePolicyStatus(p,new Date(startUTC)),'Active');
      assert.equal(computePolicyStatus(p,new Date(Date.parse(expiryUTC)-1)),'Active');
      assert.equal(computePolicyStatus(p,new Date(expiryUTC)),'Expired');
    }
    console.log('PASS: isolated GoShorty status, DST, exact retention, dry-run, archive/audit failures, retry, concurrent edit, history and Cuvva/project isolation');
  } finally { if(server) await new Promise(ok=>server.close(ok)); await mongoose.disconnect(); await mongo.stop(); }
})().catch(error=>{console.error(error);process.exitCode=1});
