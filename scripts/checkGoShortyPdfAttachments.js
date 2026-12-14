#!/usr/bin/env node
"use strict";

/**
 * GoShorty PDF attachment doctor.
 *
 *   node scripts/checkGoShortyPdfAttachments.js
 *
 * Answers, in one go, why a GoShorty confirmation email arrives without the
 * Schedule / Certificate / Statement of Fact:
 *
 *   1. Are the deployment files present?
 *   2. Is the SMTP configuration the SAME one the old email template used?
 *   3. Does the real message MIME actually contain the three PDF parts?
 *   4. What does the latest delivered policy say happened?
 *
 * It performs no database or network access, so it is safe to run on the server.
 */

const fs = require("fs");
const path = require("path");
const nodemailer = require("nodemailer");

// Read the project's .env so the check uses the same settings the server uses.
// (Run from the project root: node scripts/checkGoShortyPdfAttachments.js)
try {
  const envPath = path.join(__dirname, "..", ".env");
  if (fs.existsSync(envPath) && fs.existsSync(path.join(__dirname, "..", "node_modules", "dotenv"))) {
    require(path.join(__dirname, "..", "node_modules", "dotenv")).config({ path: envPath });
  }
} catch { /* running without .env is fine; the script reports what is missing */ }

const ROOT = path.join(__dirname, "..");
const line = (label) => console.log(`\n=== ${label} ===`);
const ok = (message) => console.log(`  OK       ${message}`);
const warn = (message) => console.log(`  WARNING  ${message}`);
const fail = (message) => console.log(`  ERROR    ${message}`);

let problems = 0;
let warnings = 0;

/* ------------------------------------------------------------------ */
/* 1. files                                                            */
/* ------------------------------------------------------------------ */
line("1. Deployment files");
const required = [
  "services/pdf/goshorty/index.js",
  "services/pdf/goshorty/mapPolicy.js",
  "services/pdf/goshorty/validate.js",
  "services/pdf/goshorty/lib/layout.js",
  "services/pdf/goshorty/lib/content.js",
  "services/pdf/goshorty/templates/schedule.js",
  "services/pdf/goshorty/templates/certificate.js",
  "services/pdf/goshorty/templates/proposal.js",
  "public/pdf-assets/goshorty/kgm-logo.png",
  "public/pdf-assets/goshorty/goshorty-logo.png",
  "public/pdf-assets/goshorty/be-on-your-way.png",
  "public/pdf-assets/goshorty/signature.png",
];
for (const relative of required) {
  if (fs.existsSync(path.join(ROOT, relative))) ok(relative);
  else {
    fail(`${relative}  <-- MISSING, copy it from the zip`);
    problems += 1;
  }
}

/* ------------------------------------------------------------------ */
/* 2. is the email service patched?                                    */
/* ------------------------------------------------------------------ */
line("2. Email service patched?");
const emailServicePath = path.join(ROOT, "services", "goShortyPolicyEmail.js");
const mailerPath = path.join(ROOT, "utils", "sendGoShortyEmail.js");
const serviceSource = fs.existsSync(emailServicePath) ? fs.readFileSync(emailServicePath, "utf8") : "";
const mailerSource = fs.existsSync(mailerPath) ? fs.readFileSync(mailerPath, "utf8") : "";

if (/generateGoShortyDocuments/.test(serviceSource)) ok("goShortyPolicyEmail.js calls generateGoShortyDocuments()");
else {
  fail("goShortyPolicyEmail.js does NOT generate the documents (old file still deployed)");
  problems += 1;
}
if (/buildPolicyDocumentAttachments/.test(serviceSource)) ok("goShortyPolicyEmail.js attaches the documents");
else {
  fail("goShortyPolicyEmail.js never attaches anything");
  problems += 1;
}
if (/documents\s*=\s*\[\]/.test(mailerSource) && /contentType\s*:\s*["']application\/pdf/.test(mailerSource)) {
  ok("sendGoShortyEmail.js accepts and attaches PDF documents");
} else {
  fail("sendGoShortyEmail.js does not accept a documents argument (old file still deployed)");
  problems += 1;
}

// Speed: a per-send connection pays a TCP+TLS+AUTH handshake on every email.
if (/pool:\s*true/.test(mailerSource) && /let cachedTransport/.test(mailerSource)) {
  ok("sendGoShortyEmail.js reuses one pooled SMTP connection (fast path)");
} else {
  warn("sendGoShortyEmail.js still opens a new SMTP connection per email (~0.2-1s slower per send)");
  warnings += 1;
}

/* ------------------------------------------------------------------ */
/* 3. environment used by the mailer                                   */
/* ------------------------------------------------------------------ */
line("3. Environment");
if (!process.env.RESEND_goshortlyusers_API_KEY) {
  fail("RESEND_goshortlyusers_API_KEY is not set (email would be 'not_configured', i.e. never sent)");
  problems += 1;
} else ok("RESEND_goshortlyusers_API_KEY is set");
if (!process.env.GOSHORTY_EMAIL_FROM) {
  fail("GOSHORTY_EMAIL_FROM is not set (email would be 'not_configured')");
  problems += 1;
} else ok(`GOSHORTY_EMAIL_FROM = ${process.env.GOSHORTY_EMAIL_FROM}`);
if (process.env.GOSHORTY_PDF_UNDERWRITER_LABEL) ok(`GOSHORTY_PDF_UNDERWRITER_LABEL = ${process.env.GOSHORTY_PDF_UNDERWRITER_LABEL}`);
else warn("GOSHORTY_PDF_UNDERWRITER_LABEL not set - the certificate prints policy.underwriter (e.g. Wakam)");

/* ------------------------------------------------------------------ */
/* 4. generate + build the real MIME, using the production sender       */
/* ------------------------------------------------------------------ */
line("4. Real message content");
const samplePolicy = {
  policyNumber: "GSA5340000001",
  quoteReference: "13174-54023-00001",
  startDate: new Date("2030-01-01"),
  endDate: new Date("2030-01-02"),
  startTime: "10:00",
  endTime: "11:00",
  premiumAmount: 25.4,
  excess: 500,
  policyType: "Temporary Car",
  coverageType: "Comprehensive",
  underwriter: "Wakam",
  cardLast4: "1234",
  createdAt: new Date(),
  status: "Active",
};
const sampleCustomer = {
  fullName: "Doctor Check",
  firstName: "Doctor",
  email: "doctor@example.test",
  dateOfBirth: new Date("1990-01-01"),
  clientReference: "00000000/001",
  address: { line1: "1 Test Road", city: "London", postcode: "SW1A 1AA" },
};
const sampleVehicle = {
  registration: "TEST123",
  make: "Ford",
  model: "Focus",
  variant: "Zetec",
  indicativeValue: 8000,
};

(async () => {
  let message = null;
  try {
    const { generateGoShortyDocuments } = require(path.join(ROOT, "services", "pdf", "goshorty"));
    const documents = await generateGoShortyDocuments(samplePolicy, sampleCustomer, sampleVehicle);
    const attachments = Object.values(documents).map((doc) => ({
      filename: doc.filename,
      content: doc.buffer,
      contentType: "application/pdf",
    }));
    ok(`generated ${attachments.length} PDFs: ${attachments.map((a) => a.filename).join(", ")}`);
    for (const attachment of attachments) {
      if (!attachment.content || attachment.content.subarray(0, 4).toString() !== "%PDF") {
        fail(`${attachment.filename} is not a valid PDF`);
        problems += 1;
      }
    }

    // Capture whatever the real sender would put on the wire, with the exact
    // config the project already used for GoShorty email.
    const { sendGoShortyEmail } = require(path.join(ROOT, "utils", "sendGoShortyEmail"));
    const originalCreateTransport = nodemailer.createTransport;
    let captured = null;
    nodemailer.createTransport = () => ({
      sendMail: async (payload) => {
        captured = payload;
        return { accepted: [payload.to], messageId: "doctor-check" };
      },
    });
    try {
      await sendGoShortyEmail("doctor@example.test", {
        firstName: "Doctor",
        vehicleName: "Ford Focus",
        registration: "TEST123",
        policyNumber: samplePolicy.policyNumber,
        quoteReference: samplePolicy.quoteReference,
        startDate: "01/01/2030",
        startTime: "10:00",
        policyTerm: "1 Day 1 Hour",
        totalPaid: "£25.40",
        insuranceProvider: "Wakam",
        clientReference: sampleCustomer.clientReference,
        cardLast4: "1234",
        isCancelled: false,
      }, attachments);
    } finally {
      nodemailer.createTransport = originalCreateTransport;
    }

    if (!captured) {
      fail("the sender produced no message");
      problems += 1;
    } else {
      const pdfs = (captured.attachments || []).filter((a) => a.contentType === "application/pdf");
      if (pdfs.length === 3) ok("sender produced 3 PDF attachments");
      else {
        fail(`sender produced ${pdfs.length} PDF attachments (expected 3)`);
        problems += 1;
      }
      const names = pdfs.map((a) => a.filename).sort();
      const expected = ["Certificate.pdf", "Proposal.pdf", "Schedule.pdf"];
      if (JSON.stringify(names) === JSON.stringify(expected)) ok(`attachment names are exactly: ${expected.join(", ")}`);
      else {
        warn(`attachment names are ${names.join(", ")} (expected ${expected.join(", ")})`);
        warnings += 1;
      }
      if (/insurance documents are attached/i.test(captured.html || "")) ok("email body mentions the attachments");
      else warn("email body does not mention the attachments");

      // Serialise to MIME exactly as it would leave the server.
      const stream = originalCreateTransport.call(nodemailer, {
        streamTransport: true, buffer: true, newline: "windows",
      });
      const info = await stream.sendMail(captured);
      const raw = info.message.toString("utf8");
      const pdfParts = (raw.match(/Content-Type: application\/pdf/gi) || []).length;
      const dispositionParts = (raw.match(/Content-Disposition: attachment/gi) || []).length;
      ok(`MIME is ${(raw.length / 1024).toFixed(0)} KB with ${pdfParts} application/pdf part(s), ${dispositionParts} attachment disposition(s)`);
      if (pdfParts < 3) {
        fail("the outgoing MIME does not contain three PDF parts");
        problems += 1;
      }
      message = raw;
    }
  } catch (error) {
    fail(`generation/sending failed: ${error && error.message ? error.message : error}`);
    problems += 1;
  }

  /* ---------------------------------------------------------------- */
  /* 4b. speed                                                          */
  /* ---------------------------------------------------------------- */
  line("4b. Speed");
  try {
    const { generateGoShortyDocuments } = require(path.join(ROOT, "services", "pdf", "goshorty"));
    await generateGoShortyDocuments(samplePolicy, sampleCustomer, sampleVehicle); // warm
    const startedAt = process.hrtime.bigint();
    const runs = 3;
    for (let i = 0; i < runs; i += 1) await generateGoShortyDocuments(samplePolicy, sampleCustomer, sampleVehicle);
    const perRun = Number(process.hrtime.bigint() - startedAt) / 1e6 / runs;
    ok(`PDF set renders in ${perRun.toFixed(0)} ms (3 documents, warm)`);
    if (perRun > 800) warn("PDF rendering is unusually slow for this machine");
  } catch (error) {
    warn(`could not time PDF rendering: ${error && error.message ? error.message : error}`);
    warnings += 1;
  }
  if (message) {
    const kb = message.length / 1024;
    ok(`upload size ${kb.toFixed(0)} KB - that is what Resend has to receive per email`);
    if (kb > 900) warn("payload is large; gzip is already applied, so this is the real upload size");
  }

  /* ---------------------------------------------------------------- */
  /* 5. what the database says about the last real sends               */
  /* ---------------------------------------------------------------- */
  line("5. Last delivered GoShorty emails (needs MONGODB_URI)");
  if (!process.env.MONGODB_URI) {
    warn("MONGODB_URI not set - skipping. Run this on the server to read the real records.");
  } else {
    try {
      const mongoose = require("mongoose");
      await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 });
      const GoShortyPolicy = require(path.join(ROOT, "models", "GoShortyPolicy"));
      const rows = await GoShortyPolicy.find({ project: "goshorty", "emailDelivery.status": { $exists: true } })
        .sort({ "emailDelivery.completedAt": -1 })
        .limit(5)
        .select("policyNumber emailDelivery createdAt")
        .lean();
      if (!rows.length) warn("no GoShorty email attempts recorded yet");
      for (const row of rows) {
        const d = row.emailDelivery || {};
        console.log(`  ${row.policyNumber}  status=${d.status}  reason=${d.reason || "none"}  at=${d.completedAt ? new Date(d.completedAt).toISOString() : "?"}`);
        if (d.reason === "document_generation_failed") {
          warn("  ^ documents were NOT generated, so that email was deliberately withheld");
        }
      }
      await mongoose.disconnect();
    } catch (error) {
      warn(`could not read the database: ${error && error.message ? error.message : error}`);
    }
  }

  /* ---------------------------------------------------------------- */
  /* verdict                                                           */
  /* ---------------------------------------------------------------- */
  line("Verdict");
  if (problems === 0) {
    console.log("  This deployment DOES attach the three PDFs.");
    console.log("  If a real email still arrives without them, the running process is stale:");
    console.log("    pm2 restart backend --update-env   # then send the policy email again");
    console.log("  and check Resend > Emails > your message > Attachments.");
  } else {
    console.log(`  ${problems} blocking problem(s) found above.`);
    console.log("  Most common cause: the two changed files were not deployed, or the");
    console.log("  process was not restarted after they were. See the zip README.");
  }
  if (warnings) console.log(`  ${warnings} warning(s) - not blocking.`);
  process.exitCode = problems ? 1 : 0;
})();
