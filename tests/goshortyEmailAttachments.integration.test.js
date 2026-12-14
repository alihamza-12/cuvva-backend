// Disposable loopback MongoDB only: no server.js, no scheduled jobs, no real email.
// Proves the three GoShorty PDFs ride along with the GoShorty confirmation email
// on BOTH creation (POST /api/goshorty-policies) and update (PATCH .../:id),
// and that Cuvva policies are untouched.
const assert = require('node:assert/strict');
const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');

(async () => {
  process.env.NODE_ENV = 'production';
  process.env.JWT_SECRET = 'isolated-test-only';
  const mongo = await MongoMemoryServer.create({
    instance: { ip: '127.0.0.1', dbName: 'isolated_goshorty_pdfs' },
  });
  let server;

  try {
    await mongoose.connect(mongo.getUri(), { dbName: 'isolated_goshorty_pdfs' });

    const User = require('../models/User');
    const GoShortyUser = require('../models/GoShortyUser');
    const GoShortyPolicy = require('../models/GoShortyPolicy');
    const Policy = require('../models/Policy');
    const Vehicle = require('../models/Vehicle');
    await Promise.all([User.init(), GoShortyUser.init(), GoShortyPolicy.init(), Vehicle.init()]);

    const [admin] = await User.create([
      { fullName: 'Admin One', email: 'admin@example.test', password: 'password', role: 'Super Admin' },
    ]);

    // A GoShorty customer exactly as the admin form creates one.
    const customer = await GoShortyUser.create({
      project: 'goshorty',
      fullName: 'Jane Example',
      firstName: 'Jane',
      lastName: 'Example',
      email: 'gs-client@example.test',
      password: 'strong-pass',
      role: 'Customer',
      dateOfBirth: '1990-01-01',
      gender: 'Other',
      drivingLicenceNumber: 'TEST00001',
      clientReference: '12345678/001',
      address: { line1: '1 Road', city: 'London', postcode: 'SW1A 1AA' },
      createdBy: admin._id,
    });

    const vehicle = await Vehicle.create({
      createdBy: admin._id,
      registration: 'TEST123',
      make: 'Ford',
      model: 'Focus',
      variant: 'Zetec',
      year: 2020,
      vehicleIdentificationNumber: 'ABC123456',
      fuelType: 'PETROL',
      indicativeValue: 8500,
    });

    // Stub the SMTP transport: capture the message, never touch the network.
    const nodemailer = require('nodemailer');
    const originalCreateTransport = nodemailer.createTransport;
    const messages = [];
    nodemailer.createTransport = () => ({
      sendMail: async (message) => {
        messages.push(message);
        return { accepted: [message.to], messageId: `test-${messages.length}` };
      },
    });
    process.env.RESEND_goshortlyusers_API_KEY = 'isolated-fake-key';
    process.env.GOSHORTY_EMAIL_FROM = 'sender@example.test';

    server = await new Promise((resolve) => {
      const instance = require('../app').listen(0, '127.0.0.1', () => resolve(instance));
    });
    const base = `http://127.0.0.1:${server.address().port}`;
    const token = jwt.sign({ id: String(admin._id) }, process.env.JWT_SECRET);

    const request = async (path, method = 'GET', body) => {
      const response = await fetch(base + path, {
        method,
        headers: { cookie: `accessToken=${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return { status: response.status, body: await response.json() };
    };

    const pdfAttachments = (message) =>
      message.attachments.filter((attachment) => attachment.contentType === 'application/pdf');

    const assertThreePdfs = (message, policyNumber, label) => {
      const pdfs = pdfAttachments(message);
      assert.equal(pdfs.length, 3, `${label}: three PDFs must be attached`);
      assert.deepEqual(
        pdfs.map((pdf) => pdf.filename).sort(),
        ['Certificate.pdf', 'Proposal.pdf', 'Schedule.pdf'],
        `${label}: filenames must be the three policy documents`,
      );
      for (const pdf of pdfs) {
        assert(Buffer.isBuffer(pdf.content), `${label}: ${pdf.filename} must be a Buffer`);
        assert(pdf.content.subarray(0, 4).equals(Buffer.from('%PDF')), `${label}: ${pdf.filename} must be a PDF`);
        assert(pdf.content.length > 10000, `${label}: ${pdf.filename} must have content`);
      }
      // the inline app artwork must still be there, unchanged
      assert.equal(message.attachments.filter((attachment) => attachment.cid === 'goshorty-app-art').length, 1);
      assert.match(message.html, /insurance documents are attached/i, `${label}: email must mention the documents`);
    };

    const payload = {
      customerId: String(customer._id),
      vehicleId: String(vehicle._id),
      premiumAmount: 20,
      excess: 500,
      cardLast4: '1234',
      startDate: '2030-01-01',
      endDate: '2030-01-02',
      startTime: '10:00',
      endTime: '11:00',
      policyType: 'Temporary Car',
      coverageType: 'Comprehensive',
      underwriter: 'Wakam',
      internalNotes: '',
    };

    /* ---------- CREATE: the confirmation email carries all three PDFs ---------- */
    const created = await request('/api/goshorty-policies', 'POST', payload);
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.equal(created.body.emailStatus, 'accepted');
    const policyNumber = created.body.policy.policyNumber;
    assert.equal(messages.length, 1, 'create must send exactly one email');
    const createdMessage = messages[0];
    assert.equal(createdMessage.to, 'gs-client@example.test');
    assertThreePdfs(createdMessage, policyNumber, 'create');

    /* ---------- UPDATE: the new values are reflected and PDFs re-attach ---------- */
    const updated = await request(`/api/goshorty-policies/${created.body.policy._id}`, 'PATCH', {
      premiumAmount: 47.3,
      excess: 750,
    });
    assert.equal(updated.status, 200, JSON.stringify(updated.body));
    assert.equal(updated.body.emailStatus, 'accepted');
    assert.equal(messages.length, 2, 'update must send one further email');
    const updatedMessage = messages[1];
    assert.equal(updatedMessage.to, 'gs-client@example.test');
    assertThreePdfs(updatedMessage, policyNumber, 'update');

    /* ---------- the updated values really are in the regenerated PDFs ---------- */
    const { generateGoShortyDocuments } = require('../services/pdf/goshorty');
    const saved = await GoShortyPolicy.findById(created.body.policy._id).lean();
    const refreshedCustomer = await GoShortyUser.findById(customer._id).lean();
    const refreshedVehicle = await Vehicle.findById(vehicle._id).lean();
    const docs = await generateGoShortyDocuments(saved, refreshedCustomer, refreshedVehicle);
    assert.equal(docs.schedule.filename, 'Schedule.pdf');
    assert(Buffer.isBuffer(docs.schedule.buffer));

    // Verify the updated premium/excess reach the document data.
    const { mapPolicyToDocumentData } = require('../services/pdf/goshorty');
    const mapped = mapPolicyToDocumentData(saved, refreshedCustomer, refreshedVehicle);
    assert.equal(mapped.premium, '£47.30');
    assert.equal(mapped.excess.mandatory, '£750');
    assert.equal(mapped.excessCode, 'WS XS £750');
    assert.equal(mapped.insured.addressLine, '1 Road, London, SW1A 1AA');
    assert.equal(mapped.vehicle.registration, 'TEST123');

    /* ---------- the saved policy is a GoShorty policy, not a Cuvva one ---------- */
    assert.equal(await Policy.findById(created.body.policy._id), null, 'no Cuvva policy may be created');

    /* ---------- manual resend still attaches the three PDFs ---------- */
    await GoShortyPolicy.updateOne({ _id: created.body.policy._id }, { $unset: { emailDelivery: 1 } });
    const resent = await request(`/api/goshorty-policies/${created.body.policy._id}/email`, 'POST', {});
    assert.equal(resent.status, 200, JSON.stringify(resent.body));
    assert.equal(resent.body.emailStatus, 'accepted');
    assertThreePdfs(messages.at(-1), policyNumber, 'manual resend');

    /* ---------- a customer record with NO clientReference must still get its email + PDFs ---------- */
    await GoShortyUser.collection.updateOne({ _id: customer._id }, { $unset: { clientReference: 1 } });
    const legacy = await GoShortyUser.findById(customer._id).lean();
    assert.equal(legacy.clientReference, undefined, 'precondition: customer has no client reference');

    const beforeLegacyCreate = messages.length;
    const legacyVehicle = await Vehicle.create({
      createdBy: admin._id, registration: 'LEG123X', make: 'Ford', model: 'Fiesta', year: 2019,
      vehicleIdentificationNumber: 'LEGVIN123', fuelType: 'PETROL',
    });
    const legacyCreated = await request('/api/goshorty-policies', 'POST', {
      ...payload,
      customerId: String(customer._id),
      vehicleId: String(legacyVehicle._id),
      premiumAmount: 55,
      excess: 750,
      startDate: '2026-12-21',
      endDate: '2026-12-22',
      startTime: '10:00',
      endTime: '12:00',
    });
    assert.equal(legacyCreated.status, 201, JSON.stringify(legacyCreated.body));
    assert.equal(legacyCreated.body.emailStatus, 'accepted', 'email must still be sent without a client reference');
    assert.equal(messages.length, beforeLegacyCreate + 1, 'one email for the legacy-record create');
    assertThreePdfs(messages.at(-1), legacyCreated.body.policy.policyNumber, 'legacy record create');

    const beforeLegacyUpdate = messages.length;
    const legacyUpdated = await request(`/api/goshorty-policies/${legacyCreated.body.policy._id}`, 'PATCH', { premiumAmount: 61.5 });
    assert.equal(legacyUpdated.status, 200, JSON.stringify(legacyUpdated.body));
    assert.equal(legacyUpdated.body.emailStatus, 'accepted');
    assert.equal(messages.length, beforeLegacyUpdate + 1, 'one email for the legacy-record update');
    assertThreePdfs(messages.at(-1), legacyCreated.body.policy.policyNumber, 'legacy record update');

    nodemailer.createTransport = originalCreateTransport;
    console.log('PASS: GoShorty create, update and manual resend each attach the Schedule, Certificate and Statement of Fact PDFs to the GoShorty confirmation email; no Cuvva policy or email is affected.');
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
    await mongo.stop();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
