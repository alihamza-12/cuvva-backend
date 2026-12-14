/* Isolated integration test; requires mongodb-memory-server (dev-only).
 * Never points at an existing server or runs server.js/cron/seed code. */
const assert = require("node:assert/strict");
const { MongoMemoryServer } = require("mongodb-memory-server");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");

async function main() {
  process.env.NODE_ENV = "production";
  process.env.JWT_SECRET = "isolated-test-secret-not-for-deployment";
  process.env.JWT_REFRESH_SECRET = "isolated-refresh-secret";
  const mongo = await MongoMemoryServer.create({ instance: { ip: "127.0.0.1", dbName: "isolated_goshorty_test" } });
  let server;
  try {
    await mongoose.connect(mongo.getUri(), { dbName: "isolated_goshorty_test", autoIndex: true });
    const User = require("../models/User");
    const GoShortyUser = require("../models/GoShortyUser");
    const app = require("../app");
    await Promise.all([User.init(), GoShortyUser.init()]);
    const [admin, other, sub, customer] = await User.create([
      {fullName:"First Admin",email:"admin@example.test",password:"securepass",role:"Super Admin"},
      {fullName:"Other Admin",email:"other@example.test",password:"securepass",role:"Super Admin"},
      {fullName:"Sub Admin",email:"sub@example.test",password:"securepass",role:"Sub Admin"},
      {fullName:"Customer Actor",email:"actor@example.test",password:"securepass",role:"Customer"},
    ]);
    server = await new Promise(resolve => {const s=app.listen(0,"127.0.0.1",()=>resolve(s));});
    const base = `http://127.0.0.1:${server.address().port}`;
    const token = user => `accessToken=${jwt.sign({id:user._id.toString()},process.env.JWT_SECRET)}`;
    const request = async (path, {user,body,method=body?"POST":"GET"}={}) => {
      const response=await fetch(base+path,{method,headers:{...(user?{cookie:token(user)}:{}),...(body?{"content-type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})});
      return {status:response.status,body:await response.json()};
    };
    const body={project:"goshorty",fullName:"jane example",email:"GS@Example.Test",password:"strong-pass",role:"Customer",dateOfBirth:"1990-01-01",gender:"Other",drivingLicenceNumber:"licence007",address:{line1:"1 high street",city:"london",postcode:"sw1a 1aa"},createdBy:other._id.toString(),status:"Suspended",projectOverride:"cuvva"};
    let res=await request('/api/auth/register',{user:admin,body});
    assert.equal(res.status,201,JSON.stringify(res.body));
    assert.equal(res.body.user.project,"goshorty");assert.equal(res.body.message,"GoShorty Customer account created.");
    const saved=await GoShortyUser.findById(res.body.user.id);
    assert.equal(saved.createdBy.toString(),admin._id.toString());
    assert.equal(saved.project,"goshorty");assert.equal(saved.status,"Active");
    assert.equal(saved.email,"gs@example.test");assert.equal(saved.fullName,"Jane Example");
    assert.equal(saved.drivingLicenceNumber,"LICENCE007");
    assert.ok(await bcrypt.compare("strong-pass",saved.password));assert.notEqual(saved.password,"strong-pass");
    assert.equal(await User.findById(saved._id),null);
    assert.equal((await request('/api/auth/login',{body:{email:"gs@example.test",password:"strong-pass"}})).status,401);
    assert.equal((await request('/api/auth/register',{user:admin,body})).status,400);
    assert.equal((await request('/api/auth/register',{user:admin,body:{...body,email:"other-gs@example.test"}})).status,400);
    assert.equal((await request('/api/auth/register',{user:admin,body:{...body,email:"different@example.test",role:"Super Admin"}})).status,400);
    assert.equal((await request('/api/auth/register',{user:admin,body:{...body,email:"different@example.test",role:"foo"}})).status,400);
    for(const password of ["", "short", "$2literalpassword", "x".repeat(73)]) assert.equal((await request('/api/auth/register',{user:admin,body:{...body,email:"pw@example.test",password}})).status,400);
    assert.equal((await request('/api/auth/register',{user:admin,body:{...body,project:"invalid"}})).status,400);
    for (const invalid of [{dateOfBirth:"2026-02-30"},{gender:"Other value"},{address:{line1:4,city:"London",postcode:"SW1A"}},{durationDays:"1.5"},{expiresAt:"not-a-date"}]) {
      assert.equal((await request('/api/auth/register',{user:admin,body:{...body,email:"invalid@example.test",...invalid}})).status,400);
    }
    assert.equal((await request('/api/customers/'+saved._id,{user:admin})).status,404);
    assert.equal((await request('/api/management/status/'+saved._id,{user:admin,method:"PATCH",body:{status:"Suspended"}})).status,404);
    assert.equal((await request('/api/customers/me',{user:{_id:saved._id}})).status,401);
    const policy=await request('/api/policies',{user:admin,body:{customerId:saved._id,vehicleId:new mongoose.Types.ObjectId(),cardLast4:"1234",startTime:"09:00",endTime:"10:00"}});assert.equal(policy.status,404);
    assert.equal((await request('/api/auth/register',{user:sub,body:{...body,email:"bad@example.test"}})).status,403);
    assert.equal((await request('/api/auth/register',{user:customer,body})).status,403);
    assert.equal((await request('/api/auth/register',{body})).status,401);
    res=await request('/api/auth/register',{user:admin,body:{project:"goshorty",fullName:"GS Agent",email:"gs-agent@example.test",password:"strong-pass",role:"Sub Admin"}});assert.equal(res.status,201);assert.equal(res.body.message,"GoShorty Sub Admin account created.");
    res=await request('/api/auth/register',{user:other,body:{project:"goshorty",fullName:"Other Person",email:"other-person@example.test",password:"strong-pass",role:"Sub Admin"}});assert.equal(res.status,201);
    res=await request('/api/management/goshorty-users',{user:admin});assert.equal(res.status,200);assert.equal(res.body.total,2);assert.equal(res.body.users.length,2);assert.ok(res.body.users.every(x=>x.createdBy===admin._id.toString()));assert.ok(res.body.users.every(x=>!('password' in x)&&!('refreshTokens' in x)&&!('drivingLicenceNumber' in x)));
    assert.equal((await request('/api/management/goshorty-users',{user:other})).body.total,1);
    assert.equal((await request('/api/management/goshorty-users',{user:sub})).status,403);assert.equal((await request('/api/management/goshorty-users')).status,401);assert.equal((await request('/api/management/goshorty-users?page=bad',{user:admin})).status,400);
    const cuvvaList=await request('/api/management/customers',{user:admin});assert.ok(!cuvvaList.body.customers.some(x=>String(x._id)===saved._id.toString()));
    // Legacy omitted-project Cuvva registration still writes to the original model.
    const legacy=await request('/api/auth/register',{user:admin,body:{fullName:"Legacy User",email:"legacy@example.test",password:"strong-pass",role:"Sub Admin"}});assert.equal(legacy.status,201);assert.ok(await User.findById(legacy.body.user.id));assert.equal(await GoShortyUser.findById(legacy.body.user.id),null);
    const sameEmail=await request('/api/auth/register',{user:admin,body:{fullName:"Cuvva Person",email:"gs@example.test",password:"differentpass",role:"Sub Admin"}});assert.equal(sameEmail.status,201);assert.ok(await User.findById(sameEmail.body.user.id));
    const raced=await Promise.all([1,2].map(()=>request('/api/auth/register',{user:admin,body:{project:"goshorty",fullName:"Race Test",email:"race@example.test",password:"strong-pass",role:"Sub Admin"}})));assert.deepEqual(raced.map(x=>x.status).sort(),[201,400]);
    const idx=await GoShortyUser.collection.indexes();assert.ok(idx.some(i=>i.key.email===1&&i.unique));assert.ok(idx.some(i=>i.key.drivingLicenceNumber===1&&i.unique));
    console.log('GoShorty user isolation integration passed: collection, role checks, creator, hashes, duplicate races, legacy Cuvva, permissions, pagination and credential exclusion.');
  } finally { if(server) await new Promise(resolve=>server.close(resolve)); await mongoose.disconnect(); await mongo.stop(); }
}
main().catch(error=>{console.error(error);process.exitCode=1});
