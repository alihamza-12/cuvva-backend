const cron = require('node-cron');
const GoShortyPolicy = require('../../models/GoShortyPolicy');
const GoShortyPolicyHistory = require('../../models/GoShortyPolicyHistory');
const AuditLog = require('../../models/AuditLog');
const { computePolicyStatus, getPolicyWindow } = require('../goShortyPolicyStatus');
const { policyDateTimeToInstant } = require('../policyDateTime');

// Match the Cuvva default and its optional retention setting, but fail closed
// rather than deleting when that setting is malformed.
const DAY_MS = 86400000;
function retentionDays() {
  const raw = process.env.POLICY_RETENTION_DAYS;
  if (raw == null || raw === '') return 20;
  const days = Number(raw);
  if (!Number.isInteger(days) || days < 1 || days > 36500) throw new Error('Invalid POLICY_RETENTION_DAYS; GoShorty retention is disabled');
  return days;
}
function validWindow(p) {
  if (!p || !p.startDate || !p.endDate || !p.startTime || !p.endTime) return null;
  const start = policyDateTimeToInstant(p.startDate, p.startTime);
  const end = policyDateTimeToInstant(p.endDate, p.endTime);
  if (!start || !end) return null;
  const window = getPolicyWindow(p);
  return window && window.endMs > window.startMs ? window : null;
}
function dueForDeletion(p, now, days = retentionDays()) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime()) || !Number.isInteger(days) || days < 1) return false;
  const window = validWindow(p);
  if (!window) return false;
  const status = computePolicyStatus(p, now);
  if (status === 'Active' || status === 'Upcoming') return false;
  // As with Cuvva, Cancelled rows are retained until 20 days after scheduled end.
  return now.getTime() - window.endMs >= days * DAY_MS;
}
// Every mutation checks the previously read cover window and status. Concurrent
// admin edits/cancellations or another worker must not be overwritten/deleted.
function snapshotFilter(p) {
  const f = { _id: p._id, project: 'goshorty', status: p.status,
    startDate: p.startDate, endDate: p.endDate, startTime: p.startTime, endTime: p.endTime };
  if (p.updatedAt) f.updatedAt = p.updatedAt;
  return f;
}
async function updateGoShortyStatuses(now = new Date()) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new Error('Invalid status evaluation time');
  const result = { checked: 0, changed: 0, skippedInvalid: 0 };
  const cursor = GoShortyPolicy.find({ project: 'goshorty', status: { $ne: 'Cancelled' } })
    .select('_id project status startDate endDate startTime endTime updatedAt').lean().cursor();
  try {
    for await (const p of cursor) {
      result.checked++;
      if (!validWindow(p)) { result.skippedInvalid++; continue; }
      const status = computePolicyStatus(p, now);
      if (status !== p.status && ['Upcoming', 'Active', 'Expired'].includes(status)) {
        const update = await GoShortyPolicy.updateOne(snapshotFilter(p), { $set: { status } }, { timestamps: false });
        result.changed += update.modifiedCount;
      }
    }
  } finally { await cursor.close(); }
  return result;
}
async function runGoShortyRetention(options = {}) {
  const now = options.now || new Date(), dryRun = Boolean(options.dryRun), days = retentionDays();
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new Error('Invalid retention evaluation time');
  const summary = { scanned: 0, due: 0, deleted: 0, skipped: 0, failed: 0, dryRun };
  // Dates are UTC-midnight representations of a London calendar day. Add two
  // days of slack to avoid missing BST, end-minute and overnight boundaries;
  // the exact test above decides eligibility. Unlike subtracting slack, this
  // does not delay deletion by another two days.
  const cutoff = new Date(now.getTime() - days * DAY_MS + 2 * DAY_MS);
  const cursor = GoShortyPolicy.find({ project: 'goshorty', endDate: { $lte: cutoff } })
    .select('_id project createdBy customerId vehicleId policyNumber status startDate endDate startTime endTime updatedAt').lean().cursor();
  try {
    for await (const p of cursor) {
      summary.scanned++;
      if (!dueForDeletion(p, now, days)) { summary.skipped++; continue; }
      if (!p.createdBy || !p.customerId || !p.vehicleId) { summary.failed++; console.error('[goshorty-retention] Missing relationship; policy retained:', String(p._id)); continue; }
      summary.due++;
      if (dryRun) continue;
      try {
        const window = validWindow(p);
        // Archive before delete; the per-policy ID guarantees retries cannot
        // inflate the historical policy count. Never write Cuvva's history.
        await GoShortyPolicyHistory.updateOne({ _id: p._id, project: 'goshorty' }, { $set: {
          project: 'goshorty', createdBy: p.createdBy, customerId: p.customerId,
          vehicleId: p.vehicleId, policyNumber: p.policyNumber || null, lastUsedAt: new Date(window.endMs),
        } }, { upsert: true, runValidators: true });
        // Pre-deletion audit records an attempt, not a claim of successful delete.
        await AuditLog.updateOne({ _id: p._id, action: 'GOSHORTY_POLICY_AUTO_DELETE', module: 'goshorty-policies' }, { $setOnInsert: {
          targetId: String(p._id), success: false,
          payloadBefore: { policyNumber: p.policyNumber || null, customerId: String(p.customerId), vehicleId: String(p.vehicleId), endedAt: new Date(window.endMs).toISOString(), storedStatus: p.status, derivedStatus: computePolicyStatus(p, now), reason: `retention:${days}d-after-expiry` },
        } }, { upsert: true, runValidators: true });
        const deleted = await GoShortyPolicy.deleteOne({ ...snapshotFilter(p), createdBy: p.createdBy, customerId: p.customerId, vehicleId: p.vehicleId });
        if (!deleted.deletedCount) { summary.skipped++; continue; }
        summary.deleted++;
        try { await AuditLog.updateOne({ _id: p._id, action: 'GOSHORTY_POLICY_AUTO_DELETE', module: 'goshorty-policies' }, { $set: { success: true } }); }
        catch (e) { console.error('[goshorty-retention] Could not mark audit complete:', e.message); }
      } catch (e) {
        summary.failed++;
        console.error('[goshorty-retention] Policy retained after error:', String(p._id), e.message);
      }
    }
  } finally { await cursor.close(); }
  return summary;
}
function startGoShortyPolicyLifecycle() {
  let statusRunning = false, retentionRunning = false;
  const statusTick = async () => {
    if (statusRunning) return;
    statusRunning = true;
    try { const r = await updateGoShortyStatuses(); if (r.changed || r.skippedInvalid) console.log('[goshorty-status]', r); }
    catch (e) { console.error('[goshorty-status] Update failed:', e.message); }
    finally { statusRunning = false; }
  };
  const retentionTick = async () => {
    if (retentionRunning) return;
    retentionRunning = true;
    try { const r = await runGoShortyRetention(); if (r.deleted || r.failed) console.log('[goshorty-retention]', r); }
    catch (e) { console.error('[goshorty-retention] Sweep failed:', e.message); }
    finally { retentionRunning = false; }
  };
  cron.schedule('*/15 * * * * *', statusTick, { timezone: 'Europe/London' });
  cron.schedule('0 0,6,12,18 * * *', retentionTick, { timezone: 'Europe/London' });
  void statusTick();
  console.log('[goshorty-cron] Status every 15 seconds; retention at 00:00, 06:00, 12:00, 18:00 Europe/London.');
}
module.exports = { retentionDays, dueForDeletion, updateGoShortyStatuses, runGoShortyRetention, startGoShortyPolicyLifecycle };
