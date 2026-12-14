"use strict";

/**
 * GoShorty policy documents — shared drawing primitives.
 *
 * Reproduces the CDL/KGM layouts supplied by GoShorty (A4, Helvetica, fixed
 * coordinates) using the pdfkit version already in this project. Text is wrapped
 * and drawn line by line at a fixed leading, so long values cannot shift blocks
 * and pages stay on the original 10pt baseline grid.
 */

const path = require("path");

const PAGE = {
  width: 595.28,
  height: 841.89,
  contentRight: 552.1,
};

const FONT = {
  reg: "Helvetica",
  bold: "Helvetica-Bold",
  oblique: "Helvetica-Oblique",
  boldOblique: "Helvetica-BoldOblique",
};

const COLOR = {
  black: "#000000",
  panel: "#EBEBEB",
  watermark: "#D8D8D8",
};

const ASSET_DIR = path.join(__dirname, "..", "..", "..", "..", "public", "pdf-assets", "goshorty");

const asset = (name) => path.join(ASSET_DIR, name);

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const ordinal = (day) => {
  const remainder100 = day % 100;
  if (remainder100 >= 11 && remainder100 <= 13) return `${day}th`;
  return `${day}${{ 1: "st", 2: "nd", 3: "rd" }[day % 10] || "th"}`;
};

const toDate = (value) => {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

/** 2030-01-01 -> "1st January 2030" */
const longDate = (value) => {
  const date = toDate(value);
  if (!date) return "";
  return `${ordinal(date.getUTCDate())} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
};

/** "10:52" on 2030-01-01 -> "10:52 hrs on 01Jan2030" */
const scheduleStamp = (dateValue, timeValue) => {
  const date = toDate(dateValue);
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(timeValue || ""));
  if (!date) return "";
  const time = match ? `${match[1].padStart(2, "0")}:${match[2]}` : "00:00";
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${time} hrs on ${day}${MONTHS[date.getUTCMonth()].slice(0, 3)}${date.getUTCFullYear()}`;
};

/** "10:52" -> "10:52" (defensive: pads and drops seconds) */
const clockTime = (timeValue) => {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(timeValue || ""));
  if (!match) return "";
  return `${match[1].padStart(2, "0")}:${match[2]}`;
};

/** 1999.5 -> "£1,999.50"; 2000 -> "£2,000" when decimals is 0 */
const money = (value, options = {}) => {
  const decimals = options.decimals === undefined ? 2 : options.decimals;
  if (value === null || value === undefined || value === "") return "";
  if (typeof value === "string" && value.trim().startsWith("£")) return value.trim();
  const numeric = Number(String(value).replace(/[^0-9.-]/g, ""));
  if (!Number.isFinite(numeric)) return String(value);
  const [whole, fraction = ""] = numeric.toFixed(decimals).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return fraction ? `£${grouped}.${fraction}` : `£${grouped}`;
};

/** Greedy word wrap; returns an array of lines. */
const wrapText = (doc, text, width, options = {}) => {
  const size = options.size || 8;
  const bold = options.bold === true;
  doc.font(bold ? FONT.bold : FONT.reg).fontSize(size);
  const lines = [];
  for (const paragraph of String(text === null || text === undefined ? "" : text).split("\n")) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (!words.length) {
      lines.push("");
      continue;
    }
    let current = words[0];
    for (const word of words.slice(1)) {
      const candidate = `${current} ${word}`;
      if (doc.widthOfString(candidate) <= width) current = candidate;
      else {
        lines.push(current);
        current = word;
      }
    }
    lines.push(current);
  }
  return lines;
};

const measureBlock = (doc, text, width, options = {}) => {
  const leading = options.leading || 10;
  return wrapText(doc, text, width, options).length * leading;
};

/** Draws pre-wrapped lines at a fixed leading; returns the y below the block. */
const drawLines = (doc, lines, x, y, options = {}) => {
  const size = options.size || 8;
  const leading = options.leading || 10;
  doc.font(options.bold ? FONT.bold : FONT.reg).fontSize(size).fillColor(options.color || COLOR.black);
  let cursor = y;
  for (const line of lines) {
    doc.text(line, x, cursor, { lineBreak: false });
    cursor += leading;
  }
  return cursor;
};

/** Wrap + draw in one call. */
const para = (doc, text, x, y, options = {}) => {
  const width = options.width || PAGE.contentRight - x;
  const lines = wrapText(doc, text, width, options);
  const bottom = drawLines(doc, lines, x, y, options);
  return { bottom, height: lines.length * (options.leading || 10), lines };
};

/** Draws one line, shrinking the font until it fits (legal one-liners). */
const fitLine = (doc, text, x, y, options = {}) => {
  const width = options.width;
  const minSize = options.minSize || 6.2;
  let size = options.size || 8;
  doc.font(options.bold ? FONT.bold : FONT.reg);
  while (size > minSize && doc.fontSize(size).widthOfString(text) > width) size -= 0.1;
  doc.font(options.bold ? FONT.bold : FONT.reg).fontSize(size).fillColor(options.color || COLOR.black);
  doc.text(text, x, y, { lineBreak: false });
  return size;
};

/**
 * Running head reproduced from the CDL print stream.
 * `variant` is "Short Period" on the schedule/certificate page 1 and "Standard"
 * on continuation pages — exactly as in the source documents.
 */
const drawRunningHead = (doc, policy, options = {}) => {
  const variant = options.variant || "Short Period";
  const documentName = options.documentName || "A_KGPCXSCH";
  const left = 396.9;
  const valueX = 453.5;
  const rows = [11.2, 17.2, 23.2, 29.5, 36.0, 42.5, 49.0, 55.5];

  doc.font(FONT.reg).fontSize(6).fillColor(COLOR.black);
  doc.text("Policy Underwritten By:", left, rows[0]);
  doc.font(FONT.bold).text(policy.underwriter, left, rows[1]);
  doc.font(FONT.bold).text(variant, left, rows[2]);

  doc.font(FONT.reg).text("Policy Number:", left, rows[3]);
  doc.text(policy.policyNumber, valueX, rows[3]);

  doc.text("Operator:", left, rows[4]);
  doc.text(policy.operator, valueX, rows[4]);
  doc.text("Brokers ID:", 481.9, rows[4]);
  doc.text(String(policy.brokersId), 524.4, rows[4]);

  doc.text("CDL Version:", left, rows[5]);
  doc.font(FONT.bold).text(policy.cdlVersion, valueX, rows[5]);
  doc.font(FONT.reg).text("Client:", 481.9, rows[5]);
  doc.font(FONT.bold).text(policy.clientCode, 524.4, rows[5]);
  doc.font(FONT.reg).text(policy.clientRef, 533.7, rows[5]);

  doc.text("Printed:", left, rows[6]);
  doc.text(`${policy.printedShortDate} @ ${clockTime(policy.startTime)} ${documentName}`, valueX, rows[6]);
  doc.font(FONT.boldOblique).text("© Copyright 2017 Cheshire Datasystems Limited", left, rows[7]);
};

/** Schedule page frame (x 21.1 -> 576.3, y 78.9 -> 826.6). */
const drawScheduleFrame = (doc) => {
  doc.lineWidth(0.5).strokeColor(COLOR.black).rect(21.1, 78.9, 555.2, 747.7).stroke();
};

/** KGM / DUAL regulatory footnote on the Schedule and Certificate. */
const drawUnderwriterFootnotes = (doc, y) => {
  const top = y === undefined ? 811.5 : y;
  doc.font(FONT.bold).fontSize(5.5).fillColor(COLOR.black);
  doc.text(
    "KGM is a trading name of DUAL Corporate Risks Limited. DUAL Corporate Risks Limited is authorised and regulated by the Financial Conduct Authority under firm reference",
    71.7, top, { width: 460, align: "left" },
  );
  doc.text(
    "number 312593, registered in England and Wales, Companies House Registration Number 4160680, with its registered office at: One Creechurch Place, London, EC3A 5AF",
    75.9, top + 6.6, { width: 460, align: "left" },
  );
};

/** GoShorty legal footnote used at the foot of the Proposal pages. */
const drawProposalFootnotes = (doc, y) => {
  const top = y === undefined ? 800 : y;
  doc.font(FONT.reg).fontSize(8).fillColor(COLOR.black);
  const lines = [
    "GoShorty is a trading style of Complex to Clear Group Limited registered in England and Wales.",
    "Company Registration Number 05044963. Data Protection Registration ZA456686.",
    "Authorised and regulated by the Financial Conduct Authority under reference 751221.",
  ];
  lines.forEach((line, index) => doc.text(line, 56.7, top + index * 10));
};

/** Two-line GoShorty footer block (used instead when the source has 3 lines). */
const drawProposalFooters = drawProposalFootnotes;

/** Grey panel with the repeated certificate watermark and a hairline border. */
const watermarkPanel = (doc, x, y, w, h, tileText) => {
  doc.save();
  doc.rect(x, y, w, h).fill(COLOR.panel);
  if (tileText) {
    doc.font(FONT.reg).fontSize(7).fillColor(COLOR.watermark);
    const tileWidth = doc.widthOfString(tileText);
    const step = tileWidth + 4;
    for (let ty = y + 7; ty < y + h - 1; ty += 11) {
      // Only tiles that fit entirely inside the panel, so nothing bleeds out.
      for (let tx = x + 4; tx + tileWidth <= x + w - 2; tx += step) {
        doc.text(tileText, tx, ty, { lineBreak: false });
      }
    }
  }
  doc.lineWidth(0.5).strokeColor(COLOR.black).rect(x, y, w, h).stroke();
  doc.restore();
};

/** Buffers a pdfkit document into a Buffer. */
const toBuffer = (doc) => new Promise((resolve, reject) => {
  const chunks = [];
  doc.on("data", (chunk) => chunks.push(chunk));
  doc.on("end", () => resolve(Buffer.concat(chunks)));
  doc.on("error", reject);
  // pdfkit only emits data once the document is finalised.
  doc.end();
});

/** Registers the standard font aliases so callers can use FONT.* keys. */
const registerFonts = (doc) => {
  doc.registerFont(FONT.reg, "Helvetica");
  doc.registerFont(FONT.bold, "Helvetica-Bold");
  doc.registerFont(FONT.oblique, "Helvetica-Oblique");
  doc.registerFont(FONT.boldOblique, "Helvetica-BoldOblique");
  return doc;
};

module.exports = {
  PAGE,
  FONT,
  COLOR,
  ASSET_DIR,
  asset,
  ordinal,
  longDate,
  scheduleStamp,
  clockTime,
  money,
  wrapText,
  measureBlock,
  drawLines,
  para,
  fitLine,
  drawRunningHead,
  drawScheduleFrame,
  drawUnderwriters: drawUnderwriterFootnotes,
  drawUnderwriterFootnotes,
  drawProposalFootnotes,
  drawProposalFooters,
  watermarkPanel,
  toBuffer,
  registerFonts,
};
