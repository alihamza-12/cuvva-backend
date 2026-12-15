const mongoose = require('mongoose');
// One history record per deleted policy, using the policy id as the _id. This
// makes retries/concurrent sweeps idempotent without a multi-document transaction.
const schema = new mongoose.Schema({
  _id: { type: mongoose.Schema.Types.ObjectId, required: true },
  project: { type: String, required: true, enum: ['goshorty'] },
  createdBy: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  customerId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  vehicleId: { type: mongoose.Schema.Types.ObjectId, required: true },
  policyNumber: { type: String, default: null },
  lastUsedAt: { type: Date, required: true },
}, { timestamps: true, versionKey: false });
schema.index({ project: 1, createdBy: 1, customerId: 1 });
module.exports = mongoose.models.GoShortyPolicyHistory || mongoose.model('GoShortyPolicyHistory', schema, 'goshorty_policy_vehicle_history');
