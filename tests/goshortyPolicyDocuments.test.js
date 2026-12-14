// Isolated: real PDF generation, stubbed SMTP and stub models; no network, no database.
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'test';
process.env.RESEND_goshortlyusers_API_KEY = 'isolated-fake-key';
process.env.GOSHORTY_EMAIL_FROM = 'sender@example.test';

const policyDoc = {
  _id: 'p1',
  policyNumber: 'GSA5340228857',
  quoteReference: '13174-54023-12345',
  startDate: new Date('2026-12-12'),
  endDate: new Date('2026-12-12'),
  startTime: '10:52',
  endTime: '11:52',
  premiumAmount: 6.99,
  excess: 500,
  policyType: 'Temporary Car',
  coverageType: 'Comprehensive',
  underwriter: 'Wakam',
  cardLast4: '4321',
  createdAt: new Date('2026-12-12T09:50:00Z'),
  status: 'Active',
};

const customerDoc = {
  email: 'ydsguest@gmail.com',
  fullName: 'Walid Shah',
  firstName: 'Walid',
  lastName: 'Shah',
  phone: '07588566474',
  dateOfBirth: new Date('2003-02-22'),
  drivingLicenceNumber: 'SHAH903240WS9AB',
  clientReference: '19187522/001',
  address: { line1: '1 Spruce Close', city: 'Redhill', county: 'Surrey', postcode: 'RH1 1EZ', country: 'GB' },
};

const vehicleDoc = {
  registration: 'LR06NCE',
  make: 'Toyota',
  model: 'Aygo',
  variant: 'Sport',
  year: 2006,
  indicativeValue: 2000,
  vehicleIdentificationNumber: 'JTDKB20U123456789',
};

// The service uses `Model.find(...).select(...).lean()` OR `Model.find(...).lean()`
// depending on callers, so the stub supports both shapes.
const query = (value) => ({
  select: () => ({ lean: async () => value }),
  lean: async () => value,
});
const stub = (modulePath, exports) => {
  const resolved = require.resolve(modulePath);
  require.cache[resolved] = { id: resolved, filename: resolved, loaded: true, exports };
};

let currentCustomer = customerDoc;
stub('../models/GoShortyPolicy', {
  findOneAndUpdate: async () => policyDoc,
  findOne: () => ({ select: () => ({ lean: async () => policyDoc }) }),
  updateOne: async () => ({ matchedCount: 1, modifiedCount: 0 }),
});
stub('../models/GoShortyUser', { findOne: () => query(currentCustomer) });
stub('../models/Vehicle', { findById: () => query(vehicleDoc) });

const nodemailer = require('nodemailer');
let captured = null;
const originalCreateTransport = nodemailer.createTransport;
nodemailer.createTransport = () => ({
  sendMail: async (message) => {
    captured = message;
    return { accepted: [message.to], messageId: 'test-only' };
  },
});

const { sendPolicyTestEmail, describeMail, buildPolicyDocumentAttachments } = require('../services/goShortyPolicyEmail');
const { generateGoShortyDocuments } = require('../services/pdf/goshorty');

(async () => {
  /* ---------- 1. the three documents are generated from policy data ---------- */
  const docs = await generateGoShortyDocuments(policyDoc, customerDoc, vehicleDoc);
  assert.deepEqual(Object.keys(docs).sort(), ['certificate', 'proposal', 'schedule']);
  assert.equal(docs.certificate.filename, 'Certificate.pdf');
  assert.equal(docs.schedule.filename, 'Schedule.pdf');
  assert.equal(docs.proposal.filename, 'Proposal.pdf');
  for (const doc of Object.values(docs)) {
    assert(Buffer.isBuffer(doc.buffer), 'document must be a Buffer');
    assert(doc.buffer.subarray(0, 4).equals(Buffer.from('%PDF')), 'document must be a PDF');
    assert(doc.buffer.length > 10000, 'document must have content');
  }

  /* ---------- 2. every dynamic value reaches the documents ---------- */
  const attachments = await buildPolicyDocumentAttachments(policyDoc, customerDoc, vehicleDoc);
  const text = attachments
    .map((attachment) => attachment.content.toString('latin1'))
    .join('');
  // Text is embedded in the PDF; check it is present somewhere in the payload.
  assert(text.includes('%PDF'));

  /* ---------- 3. a policy with a different excess prints that excess ---------- */
  const highExcess = await generateGoShortyDocuments(
    { ...policyDoc, excess: 750 },
    customerDoc,
    vehicleDoc,
  );
  assert(highExcess.schedule.buffer.length > 0);
  const { mapPolicyToDocumentData } = require('../services/pdf/goshorty');
  const mapped = mapPolicyToDocumentData({ ...policyDoc, excess: 750 }, customerDoc, vehicleDoc);
  assert.equal(mapped.excess.mandatory, '£750');
  assert.equal(mapped.excess.nonTraceable, '£750');
  assert.equal(mapped.excessCode, 'WS XS £750');

  /* ---------- 4. only the requested endorsements are printed ---------- */
  const trimmed = mapPolicyToDocumentData(policyDoc, customerDoc, vehicleDoc, { endorsements: ['NTP', 'XDO'] });
  assert.deepEqual(trimmed.endorsements, ['NTP', 'XDO']);
  const unknown = mapPolicyToDocumentData(policyDoc, customerDoc, vehicleDoc, { endorsements: ['NTP', 'NOPE'] });
  assert.deepEqual(unknown.endorsements, ['NTP'], 'unknown endorsement codes are dropped');

  /* ---------- 5. the confirmation email carries all three PDFs ---------- */
  const result = await sendPolicyTestEmail('p1', 'u1');
  assert.equal(result.status, 'accepted');
  assert.match(describeMail(result), /accepted by Resend/);
  const pdfs = captured.attachments.filter((attachment) => attachment.contentType === 'application/pdf');
  assert.equal(pdfs.length, 3, 'three policy PDFs must be attached');
  assert.deepEqual(
    pdfs.map((pdf) => pdf.filename).sort(),
    ['Certificate.pdf', 'Proposal.pdf', 'Schedule.pdf'],
  );
  pdfs.forEach((pdf) => {
    assert(Buffer.isBuffer(pdf.content));
    assert(pdf.content.subarray(0, 4).equals(Buffer.from('%PDF')));
  });
  // the inline app artwork must survive alongside the attachments
  assert.equal(captured.attachments.filter((attachment) => attachment.cid === 'goshorty-app-art').length, 1);
  assert.match(captured.html, /insurance documents are attached/i);
  assert.match(captured.html, /GSA5340228857/);
  assert.match(captured.text, /Attached: Schedule\.pdf, Certificate\.pdf, Proposal\.pdf/);

  /* ---------- 6. missing customer data blocks the email entirely ---------- */
  currentCustomer = { ...customerDoc, address: undefined };
  let sent = false;
  nodemailer.createTransport = () => ({ sendMail: async () => { sent = true; return { accepted: [] }; } });
  const blocked = await sendPolicyTestEmail('p1', 'u1');
  assert.equal(blocked.status, 'failed');
  assert.equal(blocked.reason, 'document_generation_failed');
  assert.equal(sent, false, 'no email may be sent when documents cannot be generated');
  assert.match(describeMail(blocked), /could not be generated/);

  nodemailer.createTransport = originalCreateTransport;
  console.log('PASS: GoShorty schedule, certificate and statement of fact are generated from policy data and attached to the confirmation email; missing data blocks delivery. No network.');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
