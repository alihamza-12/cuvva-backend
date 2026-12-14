"use strict";

/**
 * SCHEDULE OF INSURANCE — A4, KGM branded, 2 pages.
 * Coordinates match the CDL template supplied by GoShorty.
 */

const PDFDocument = require("pdfkit");
const {
  PAGE, FONT, COLOR, asset, longDate, scheduleStamp, money,
  drawRunningHead, drawScheduleFrame, drawUnderwriterFootnotes, para, registerFonts,
} = require("../lib/layout");
const { ENDORSEMENT_LIBRARY, ENDORSEMENT_PAGE_BREAK_AFTER } = require("../lib/content");

/** Endorsement copy is clamped inside the schedule frame (x 21.1 -> 576.3). */
const ENDORSEMENT_RIGHT = 566;
const ENDORSEMENT_LEFT = 28.3;

const buildSchedule = (policy, options = {}) => {
  const documentName = options.documentName || "A_KGPCXSCH";
  const doc = registerFonts(new PDFDocument({
    size: "A4",
    margins: { top: 0, bottom: 0, left: 0, right: 0 },
    info: {
      Title: `Schedule of Insurance - ${policy.policyNumber}`,
      Author: "GoShorty",
      Subject: "KGM Short Period Private Car Insurance",
      Creator: "cuvva-backend/goshorty-pdf",
    },
    autoFirstPage: false,
  }));

  doc.addPage({ size: "A4", margins: { top: 0, bottom: 0, left: 0, right: 0 } });
  drawRunningHead(doc, policy, { variant: "Short Period", documentName });
  drawScheduleFrame(doc);

  // Title + brand
  doc.font(FONT.bold).fontSize(14.4).fillColor(COLOR.black)
    .text("THE SCHEDULE", 0, 90.8, { width: PAGE.width, align: "center" });
  doc.image(asset("kgm-logo.png"), 231.6, 122, { width: 103.4 });

  // Intro line
  doc.font(FONT.reg).fontSize(8).text("The", 43.2, 192.8, { continued: true })
    .font(FONT.bold).text(" SCHEDULE", { continued: true })
    .font(FONT.reg)
    .text(" which shall be deemed to be incorporated in and form part of the Insurance and shall replace any previous Schedules.");

  const valueX = 124.7;
  field(doc, "DOCUMENT No.", policy.policyNumber, 43.2, 214.4, valueX);
  field(doc, "Premium", policy.premium, 301.9, 214.1, 396.9, -0.3);
  doc.font(FONT.reg).fontSize(6)
    .text("Inclusive of IPT and where applicable administration fee", 396.9, 223.7);

  field(doc, "PERIOD FROM", scheduleStamp(policy.startDate, policy.startTime), 43.7, 236.4, valueX);
  doc.font(FONT.reg).fontSize(8).text("to", 302.4, 236.0);
  doc.font(FONT.bold).text(scheduleStamp(policy.endDate, policy.endTime), 396.9, 236.0);

  field(doc, "THE INSURED", policy.insured.name, 43.2, 258.8, valueX);
  field(doc, "ADDRESS", policy.insured.addressLine, 43.7, 279.6, valueX);

  doc.font(FONT.reg).fontSize(8)
    .text("Carrying on or engaged in the business or profession of :-", 43.7, 302.2);
  doc.font(FONT.bold).text(policy.insured.occupation, 255.1, 302.6);

  field(doc, "VEHICLE REG. No.", policy.vehicle.registration, 43.2, 322.6, valueX);
  field(doc, "THE RISK INSURED", policy.cover.type, 43.2, 344.9, valueX);
  doc.font(FONT.reg).fontSize(8).text("MARKET VALUE   ", 300.5, 341.4);
  doc.font(FONT.bold).text(money(policy.vehicle.marketValue, { decimals: 0 }), 367.9, 341.4);

  doc.font(FONT.reg).fontSize(8)
    .text("ENDORSEMENTS ATTACHING TO AND FORMING PART OF THIS INSURANCE", 43.2, 372.3);

  // Endorsements: page 1 up to and including the configured break point.
  const codes = policy.endorsements.length ? policy.endorsements : Object.keys(ENDORSEMENT_LIBRARY);
  const breakIndex = codes.indexOf(ENDORSEMENT_PAGE_BREAK_AFTER);
  const pageOneCodes = breakIndex === -1 ? codes : codes.slice(0, breakIndex + 1);
  const pageTwoCodes = breakIndex === -1 ? [] : codes.slice(breakIndex + 1);

  drawEndorsements(doc, pageOneCodes, policy, 397.3);

  // Excess table
  doc.font(FONT.reg).fontSize(8).fillColor(COLOR.black)
    .text("EXCESS APPLYING - Refer also to Sections 2, 3 & 4 of this document", 43.2, 684.8);
  doc.text("Amount                        Applicable to", 43.2, 696.3);

  let excessY = 707.1;
  for (const row of policy.excessTable) {
    doc.font(FONT.bold).text(row.amount, 42.5, excessY);
    doc.font(FONT.bold).text(row.appliesTo, 124.7, excessY);
    excessY += 9.9;
  }

  // Issue block
  field(doc, "BROKER REF.", policy.broker.ref, 43.7, 753.2, 130.4);
  field(doc, "DATE OF ISSUE", longDate(policy.issuedAt), 358.3, 753.2, 430.9);
  field(doc, "BROKER/AGENT", policy.broker.name, 43.2, 774.5, 130.4);
  field(doc, "ACCOUNT NO.", policy.broker.accountNo, 358.3, 775.0, 430.9);
  field(doc, "REASON FOR ISSUE", policy.reasonForIssue, 43.7, 796.4, 130.4);

  drawUnderwriterFootnotes(doc, 811.5);

  // Page 2: continued endorsements
  if (pageTwoCodes.length) {
    doc.addPage({ size: "A4", margins: { top: 0, bottom: 0, left: 0, right: 0 } });
    drawRunningHead(doc, policy, { variant: "Standard", documentName });
    drawScheduleFrame(doc);
    doc.font(FONT.reg).fontSize(8).text("...Endorsements continued", 31.2, 91.5);
    drawEndorsements(doc, pageTwoCodes, policy, 106.5);
  }

  return doc;
};

const drawEndorsements = (doc, codes, policy, startY) => {
  let y = startY;
  for (const code of codes) {
    const endorsement = ENDORSEMENT_LIBRARY[code];
    if (!endorsement) continue;
    doc.font(FONT.bold).fontSize(10.4).fillColor(COLOR.black).text(endorsement.title, ENDORSEMENT_LEFT, y);
    y = doc.y + 4.3;
    for (const line of endorsement.body(policy)) {
      const width = ENDORSEMENT_RIGHT - ENDORSEMENT_LEFT;
      y = para(doc, line, ENDORSEMENT_LEFT, y, { size: 8, leading: 9, bold: true, width }).bottom + 4.5;
    }
    y += 3.5;
  }
  return y;
};

const field = (doc, label, value, x, y, valueX, offset) => {
  const shift = offset === undefined ? 0.3 : offset;
  doc.font(FONT.reg).fontSize(8).fillColor(COLOR.black).text(label, x, y);
  doc.font(FONT.bold).fontSize(8).text(value === undefined || value === null ? "" : String(value), valueX, y + shift);
};

module.exports = { buildSchedule };
