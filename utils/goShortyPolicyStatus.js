// GoShorty-only equivalent of Cuvva policyStatus. For legacy same-date
// overnight rows, roll the London calendar date rather than adding a fixed
// 24 hours, which would be wrong across a BST/GMT transition.
const { policyDateTimeToInstant } = require('./policyDateTime');
const END_MINUTE_GRACE_MS = 59999;
function getPolicyWindow(policy) {
  if (!policy || !policy.startDate || !policy.endDate || !policy.startTime || !policy.endTime) return null;
  const start = policyDateTimeToInstant(policy.startDate, policy.startTime);
  let end = policyDateTimeToInstant(policy.endDate, policy.endTime);
  if (!start || !end) return null;
  const date = new Date(policy.endDate);
  if (Number.isNaN(date.getTime())) return null;
  for (let days = 1; end.getTime() <= start.getTime() && days <= 366; days++) {
    const nextDate = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + days));
    end = policyDateTimeToInstant(nextDate, policy.endTime);
    if (!end) return null;
  }
  if (end.getTime() <= start.getTime()) return null;
  const startMs = start.getTime(), endMs = end.getTime() + END_MINUTE_GRACE_MS;
  return { start, end: new Date(endMs), startMs, endMs };
}
function computePolicyStatus(policy, now = new Date()) {
  if (!policy) return null;
  if (policy.status === 'Cancelled') return 'Cancelled';
  const window = getPolicyWindow(policy);
  if (!window) return policy.status || 'Upcoming';
  const ms = now instanceof Date ? now.getTime() : new Date(now).getTime();
  if (ms < window.startMs) return 'Upcoming';
  if (ms <= window.endMs) return 'Active';
  return 'Expired';
}
function withDerivedStatus(policy, now = new Date()) {
  if (!policy) return policy;
  const plain = typeof policy.toObject === 'function' ? policy.toObject() : { ...policy };
  plain.status = computePolicyStatus(plain, now);
  return plain;
}
const withDerivedStatuses = (policies, now = new Date()) => (policies || []).map(policy => withDerivedStatus(policy, now));
module.exports = { getPolicyWindow, computePolicyStatus, withDerivedStatus, withDerivedStatuses };
