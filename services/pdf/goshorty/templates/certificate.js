"use strict";

/**
 * CERTIFICATE OF MOTOR INSURANCE — A4, KGM branded, 2 pages.
 * Sections 1-6 use the grey watermarked panels from the original.
 */

const PDFDocument = require("pdfkit");
const {
  PAGE, FONT, COLOR, asset, longDate, scheduleStamp,
  drawRunningHead, drawUnderwriterFootnotes, watermarkPanel, para, fitLine, registerFonts,
} = require("../lib/layout");
const {
  CERTIFICATE_PERSONS_PREAMBLE, CERTIFICATE_USE, CERTIFICATE_CERTIFY,
  CERTIFICATE_CHANGE, CERTIFICATE_EUROPE,
} = require("../lib/content");

const TILE = "CERTIFICATE OF MOTOR INSURANCE";
const L = 43.2;
const R = 552.1;
const W = R - L;

const buildCertificate = (policy, options = {}) => {
  const documentName = options.documentName || "A_KGPCXCRT";
  const doc = registerFonts(new PDFDocument({
    size: "A4",
    margins: { top: 0, bottom: 0, left: 0, right: 0 },
    info: {
      Title: `Certificate of Motor Insurance - ${policy.policyNumber}`,
      Author: "GoShorty",
      Subject: "KGM Short Period Private Car Insurance",
      Creator: "cuvva-backend/goshorty-pdf",
    },
    autoFirstPage: false,
  }));

  doc.addPage({ size: "A4", margins: { top: 0, bottom: 0, left: 0, right: 0 } });
  drawRunningHead(doc, policy, { variant: "Short Period", documentName });

  doc.lineWidth(0.9).strokeColor(COLOR.black).rect(22.6, 78.5, 546.9, 642.9).stroke();

  doc.font(FONT.bold).fontSize(8).fillColor(COLOR.black)
    .text(policy.excessCode, 0, 87.9, { width: 552, align: "right" });
  doc.fontSize(14.4).text("CERTIFICATE OF MOTOR INSURANCE", 0, 97.0, { width: PAGE.width, align: "center" });
  doc.fontSize(10).text(policy.underwriter, 0, 125.0, { width: PAGE.width, align: "center" });

  // Document number / date issued
  watermarkPanel(doc, 40.1, 146.9, 508.6, 21.4, null);
  doc.font(FONT.reg).fontSize(8).fillColor(COLOR.black).text("Document Number", 46.8, 154.1);
  doc.font(FONT.bold).text(policy.policyNumber, 124.7, 154.5);
  doc.font(FONT.reg).text("Date Issued", 414.0, 154.1);
  doc.font(FONT.bold).text(longDate(policy.issuedAt), 464.9, 154.5);

  // 1 — registration mark
  section(doc, "1.", 33.1, 173.1);
  doc.font(FONT.reg).text("Registration Mark of Vehicle", 48.5, 173.1);
  watermarkPanel(doc, 40.3, 183.8, 507.9, 21.1, TILE);
  doc.font(FONT.bold).text(policy.vehicle.registration, 62.4, 192.0);

  // 2 — name of insured
  section(doc, "2.", 32.6, 209.6);
  doc.font(FONT.reg).text("Name of Insured", 48.0, 209.3);
  watermarkPanel(doc, 40.3, 218.9, 507.9, 21.3, TILE);
  doc.font(FONT.bold).text(policy.insured.name, 62.4, 227.6);

  // 3 / 4 — effective + expiry
  section(doc, "3.", 32.6, 246.0);
  doc.font(FONT.reg).text("Effective Date of the Commencement of Insurance", 47.8, 246.0);
  doc.text("for the Purposes of the Relevant Law", 47.8, 253.7);
  section(doc, "4.", 352.1, 254.2);
  doc.font(FONT.reg).text("Date of Expiry of Insurance", 364.6, 254.0);

  watermarkPanel(doc, 40.8, 264.5, 187.7, 21.8, TILE);
  watermarkPanel(doc, 360.9, 264.5, 187.8, 21.8, TILE);
  doc.font(FONT.bold).text(scheduleStamp(policy.startDate, policy.startTime), 62.4, 273.0);
  doc.text(scheduleStamp(policy.endDate, policy.endTime), 382.7, 273.0);

  // 5 — person or persons entitled to drive
  section(doc, "5.", 32.6, 290.0);
  doc.font(FONT.reg).text("Person or Persons Entitled to Drive", 47.8, 290.0);
  watermarkPanel(doc, 40.8, 300.0, 507.4, 108.5, TILE);
  let personsY = 304.6;
  for (const line of CERTIFICATE_PERSONS_PREAMBLE) {
    doc.font(FONT.reg).fontSize(8).text(line, 47.5, personsY);
    personsY += 8.6;
  }
  doc.font(FONT.bold).text(policy.insured.name, 62.4, 322.6);
  let driverY = 331.2;
  for (const driver of policy.drivers) {
    doc.font(FONT.bold).text(driver, 62.4, driverY);
    driverY += 8.6;
  }

  // 6 — limitations to use (wording chosen from the policy's permitted use)
  section(doc, "6.", 32.6, 411.9);
  doc.font(FONT.reg).text("Limitations to Use subject to the Exclusions Below", 47.8, 411.9);
  watermarkPanel(doc, 41.3, 421.4, 506.4, 108.3, TILE);
  const useClause = policy.permittedUse === "pleasure" ? CERTIFICATE_USE.pleasure : CERTIFICATE_USE.business;
  let useY = 430.3;
  for (const line of useClause) {
    doc.font(FONT.bold).fontSize(8).text(line, 62.4, useY);
    useY += 10;
  }
  useY += 10;
  for (const line of CERTIFICATE_USE.exclusions) {
    doc.font(FONT.bold).text(line, 62.4, useY);
    useY += 10;
  }

  // Lower legal block — measured so nothing overlaps on long values
  let y = 534;
  fitLine(doc, CERTIFICATE_CERTIFY.laser, 43.2, y, { width: W, size: 8, bold: true });
  y += 11;

  y = para(doc, "CERTIFICATE OF MOTOR INSURANCE", 43.7, y + 8.2, { size: 10, leading: 12, bold: true, width: W }).bottom;
  y = para(doc, CERTIFICATE_CERTIFY.line1, 43.7, y + 0.5, { size: 8, leading: 9, width: W }).bottom;
  y = para(doc, CERTIFICATE_CERTIFY.line2, 43.7, y - 1.5, { size: 8, leading: 9, width: W }).bottom;
  y = para(doc, CERTIFICATE_CERTIFY.signatory, 43.7, y + 5, { size: 8, leading: 9, width: W }).bottom;
  y = para(doc, policy.underwriter, 43.2, y + 1.5, { size: 8, leading: 9, width: W }).bottom;

  // Signature block keeps the scanned signature at its original anchor
  doc.image(asset("signature.png"), 43.8, 612, { width: 118 });
  para(doc, CERTIFICATE_CERTIFY.signName, 43.2, 652.8, { size: 8, leading: 9, width: W });
  para(doc, CERTIFICATE_CERTIFY.signRole, 43.2, 663.6, { size: 8, leading: 9, width: W });
  doc.image(asset("kgm-logo.png"), 420, 620, { width: 108 });

  let smallY = 682.1;
  smallY = para(doc, CERTIFICATE_CERTIFY.advice, 44.6, smallY, { size: 8, leading: 9.9, bold: true, width: W }).bottom;
  fitLine(doc, CERTIFICATE_CERTIFY.note, 43.7, smallY, { width: W, size: 8, bold: true });
  smallY += 9.9;
  smallY = para(doc, CERTIFICATE_CERTIFY.warning, 44.6, smallY, { size: 7.4, leading: 9, bold: true, width: W }).bottom;

  smallY = para(doc, CERTIFICATE_CHANGE.changeTitle, 44.2, smallY + 6, { size: 8, leading: 9, bold: true, width: W }).bottom;
  smallY = para(doc, CERTIFICATE_CHANGE.changeBody, 44.2, smallY, { size: 8, leading: 7.6, width: W }).bottom;
  smallY = para(doc, CERTIFICATE_CHANGE.transferTitle, 44.4, smallY + 2, { size: 8, leading: 9, bold: true, width: W }).bottom;
  para(doc, CERTIFICATE_CHANGE.transferBody, 44.4, smallY, { size: 8, leading: 6.4, width: W });

  drawUnderwriterFootnotes(doc, 797.4);

  // Page 2 — European cover wording
  doc.addPage({ size: "A4", margins: { top: 0, bottom: 0, left: 0, right: 0 } });
  drawRunningHead(doc, policy, { variant: "Short Period", documentName });
  doc.lineWidth(0.5).strokeColor(COLOR.black).rect(32.4, 24.7, 522.5, 798.1).stroke();
  let europeY = 101.5;
  for (const block of CERTIFICATE_EUROPE) {
    europeY = para(doc, block.lead, 55.9, europeY, { size: 8, leading: 13, bold: true, width: 470 }).bottom;
    europeY = para(doc, block.a, 55.9, europeY + 4, { size: 8, leading: 13, bold: true, width: 470 }).bottom;
    europeY = para(doc, block.b, 55.9, europeY + 2, { size: 8, leading: 13, bold: true, width: 470 }).bottom;
    europeY += 22;
  }

  return doc;
};

const section = (doc, text, x, y) => {
  doc.font(FONT.reg).fontSize(8).fillColor(COLOR.black).text(text, x, y);
};

module.exports = { buildCertificate };
