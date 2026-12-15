// Read-only GoShorty retention preview. Run deliberately on the desired DB:
// node scripts/dryRunGoShortyRetention.js
require('dotenv').config();
const mongoose = require('mongoose');
mongoose.set('autoIndex', false);
(async () => {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is not configured');
  await mongoose.connect(process.env.MONGODB_URI, { autoIndex: false, autoCreate: false });
  try {
    const { runGoShortyRetention } = require('../utils/cron/goShortyPolicyLifecycle');
    const summary = await runGoShortyRetention({ dryRun: true });
    console.log('[goshorty-retention] Read-only preview:', summary);
  } finally { await mongoose.disconnect(); }
})().catch(error => { console.error('[goshorty-retention] Preview failed:', error.message); process.exitCode = 1; });
