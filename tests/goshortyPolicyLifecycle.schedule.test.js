// Validate wiring without starting any timer, database connection or worker.
const assert = require('node:assert/strict');
const cron = require('node-cron');
const Policy = require('../models/GoShortyPolicy');
const calls = [];
const originalSchedule = cron.schedule, originalFind = Policy.find;
cron.schedule = (expression, task, options) => { calls.push({expression, task, options}); return { stop() {} }; };
let statusReads = 0;
Policy.find = (query) => {
  statusReads++;
  assert.equal(query.project, 'goshorty');
  const cursor = { async *[Symbol.asyncIterator]() {}, async close() {} };
  const chain = { select: () => chain, lean: () => chain, cursor: () => cursor };
  return chain;
};
(async () => {
  try {
    require('../utils/cron/goShortyPolicyLifecycle').startGoShortyPolicyLifecycle();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls.length,2);
    assert.deepEqual(calls.map(x=>x.expression),['*/15 * * * * *','0 0,6,12,18 * * *']);
    assert(calls.every(x=>x.options.timezone==='Europe/London'));
    assert.equal(statusReads,1,'startup runs only a status refresh, not retention');
    assert(cron.validate(calls[0].expression)); assert(cron.validate(calls[1].expression));
    console.log('PASS: UK cron expressions, isolated startup status refresh, no startup retention');
  } finally { cron.schedule=originalSchedule; Policy.find=originalFind; }
})().catch(error=>{console.error(error);process.exitCode=1});
