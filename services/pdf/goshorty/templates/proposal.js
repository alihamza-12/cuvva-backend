"use strict";

/**
 * PROPOSAL / STATEMENT OF FACT — A4, GoShorty branded, 2 pages.
 *
 * Left column: intro, driver details, vehicle details, declaration preamble.
 * Right column: the numbered declaration, flowing with measured heights so long
 * names/addresses push the list down instead of overlapping it.
 */

const PDFDocument = require("pdfkit");
const {
  FONT, COLOR, asset, clockTime, drawRunningHead, drawProposalFootnotes,
  para, measureBlock, registerFonts,
} = require("../lib/layout");
const { PROPOSAL_INTRO, PROPOSAL_DECLARATION } = require("../lib/content");

const GRID = {
  size: 8,
  leading: 10,
  leftX: 56.7,
  leftW: 226.8,
  labelX: 56.7,
  valueX: 136.1,
  rightNumX: 311.8,
  rightX: 340.2,
  rightW: 255,
  letterIndent: 28.3,
  footerY: 776,
};

const COLUMN_BOTTOM = 772;

const buildProposal = (policy, options = {}) => {
  const documentName = options.documentName || "A_KGPCXPRO";
  const doc = registerFonts(new PDFDocument({
    size: "A4",
    margins: { top: 0, bottom: 0, left: 0, right: 0 },
    info: {
      Title: `Statement of Fact - ${policy.policyNumber}`,
      Author: "GoShorty",
      Subject: "KGM Private Car - Statement of Fact",
      Creator: "cuvva-backend/goshorty-pdf",
    },
    autoFirstPage: false,
  }));

  doc.addPage({ size: "A4", margins: { top: 0, bottom: 0, left: 0, right: 0 } });
  drawPageFurniture(doc, policy, documentName);
  drawLeftColumn(doc, policy);

  // Right column flows independently and pages when it runs out of room.
  const state = { y: 64.6 };
  for (const item of PROPOSAL_DECLARATION) {
    const text = typeof item.text === "function" ? item.text(policy) : item.text;
    state.y = drawNumbered(doc, item.n, text, state, policy, documentName);

    for (const [letter, body] of item.items || []) {
      const width = GRID.rightW - GRID.letterIndent - 28.3;
      const height = measureBlock(doc, stripMarks(body), width, { size: GRID.size, leading: GRID.leading });
      state.y = ensureRoom(doc, state, height + 4, policy, documentName);
      doc.font(FONT.reg).fontSize(GRID.size).fillColor(COLOR.black).text(letter, GRID.rightNumX, state.y);
      const bottom = drawRich(doc, body, GRID.rightX + GRID.letterIndent, state.y, width);
      state.y = bottom + 3.8;
    }
    state.y += 1.4;
  }

  return doc;
};

const drawPageFurniture = (doc, policy, documentName, continued) => {
  drawRunningHead(doc, policy, { variant: "Short Period", documentName });
  doc.image(asset("goshorty-logo.png"), 56.7, 29.6, { width: 130.3 });

  if (continued) {
    doc.font(FONT.bold).fontSize(GRID.size).fillColor(COLOR.black)
      .text("Statement of fact - KGM Private Car (continued)", GRID.leftX, 68);
  }

  doc.font(FONT.reg).fontSize(8).fillColor("#3B6FE0").text("GoShorty.co.uk", 56.7, GRID.footerY);
  drawProposalFootnotes(doc, 800);
  doc.image(asset("be-on-your-way.png"), 425.2, 813.4, { width: 113.4 });
};

const drawLeftColumn = (doc, policy) => {
  block(doc, PROPOSAL_INTRO.title, GRID.leftX, 68.9, { bold: true });
  block(doc, PROPOSAL_INTRO.subtitle, GRID.leftX, 86.0, { bold: true });

  const intro = para(doc, PROPOSAL_INTRO.body, GRID.leftX, 100.2, {
    size: GRID.size, leading: GRID.leading, width: GRID.leftW,
  });

  // Driver details
  let blockY = Math.max(203.0, intro.bottom + 5);
  block(doc, "Driver details -  Main driver:", GRID.leftX, blockY, { bold: true });

  const driver = policy.insured;
  const driverRows = [
    ["Name:", driver.name],
    ["Email Address:", driver.email],
    ["Phone:", driver.phone],
    ["Address 1:", driver.addressLine1],
    ["Address 2:", driver.addressLine2],
    ["DOB:", driver.dob],
    ["Occupation:", driver.occupation],
    ["Licence Type:", driver.licenceType],
    ["Country of Issue:", driver.licenceCountry],
    ["Length of Licence:", driver.licenceLength],
  ];
  let rowY = blockY + 14.3;
  for (const [label, value] of driverRows) rowY = keyValue(doc, label, value, rowY);

  // Vehicle details
  blockY = rowY + 10.5;
  block(doc, "Vehicle details:", GRID.leftX, blockY, { bold: true });

  const vehicleRows = [
    ["Registration:", policy.vehicle.registration],
    ["Make:", policy.vehicle.make],
    ["Model:", policy.vehicle.model],
    ["Cover:", policy.cover.type],
    ["Reason for Cover:", policy.cover.reason],
    ["Duration:", policy.cover.duration],
    ["Start Date:", policy.startSlashDate],
    ["Start Time:", clockTime(policy.startTime)],
  ];
  rowY = blockY + 14.2;
  for (const [label, value] of vehicleRows) rowY = keyValue(doc, label, value, rowY, 11.4);

  // Divider + declaration preamble
  const dividerY = rowY + 2;
  doc.lineWidth(0.4).strokeColor(COLOR.black)
    .moveTo(GRID.leftX, dividerY).lineTo(GRID.leftX + GRID.leftW, dividerY).stroke();

  blockY = dividerY + 9.3;
  block(doc, PROPOSAL_INTRO.declarationTitle, GRID.leftX, blockY, { bold: true });
  para(doc, PROPOSAL_INTRO.declarationBody, GRID.leftX, blockY + 12.8, {
    size: GRID.size, leading: GRID.leading, width: GRID.leftW,
  });
};

const block = (doc, text, x, y, options) => {
  const opts = options || {};
  para(doc, text, x, y, {
    size: GRID.size, leading: GRID.leading, width: opts.width || GRID.leftW, bold: opts.bold === true,
  });
};

/** Label + value; value wraps under the label when long. */
const keyValue = (doc, label, value, y, leading) => {
  const step = leading === undefined ? 11.3 : leading;
  block(doc, label, GRID.labelX, y, { bold: true });
  const width = GRID.leftW - (GRID.valueX - GRID.leftX);
  const lines = para(doc, value === undefined || value === null ? "" : String(value), GRID.valueX, y, {
    size: GRID.size, leading: GRID.leading, width,
  }).lines;
  return y + Math.max(step, lines.length * GRID.leading + 1.3);
};

const drawNumbered = (doc, n, text, state, policy, documentName) => {
  const width = GRID.rightW - (GRID.rightX - GRID.rightNumX);
  const height = measureBlock(doc, text, width, { size: GRID.size, leading: GRID.leading });
  state.y = ensureRoom(doc, state, height, policy, documentName);
  doc.font(FONT.reg).fontSize(GRID.size).fillColor(COLOR.black).text(n, GRID.rightNumX, state.y);
  const bottom = para(doc, text, GRID.rightX, state.y, {
    size: GRID.size, leading: GRID.leading, width,
  }).bottom;
  return bottom + 3;
};

/** Renders `**bold**` runs on a fixed baseline grid. */
const drawRich = (doc, text, x, y, width) => {
  const tokens = splitRuns(text);
  const plain = tokens.map((token) => token.text).join("");
  const lines = wrapLines(doc, plain, width);
  const styled = applyRuns(tokens, lines);

  let cursor = y;
  for (const line of styled) {
    let cursorX = x;
    for (const run of line) {
      doc.font(run.bold ? FONT.bold : FONT.reg).fontSize(GRID.size).fillColor(COLOR.black);
      doc.text(run.text, cursorX, cursor, { lineBreak: false });
      cursorX += doc.widthOfString(run.text);
    }
    cursor += GRID.leading;
  }
  return cursor;
};

const wrapLines = (doc, text, width) => {
  doc.font(FONT.reg).fontSize(GRID.size);
  const words = text.split(/\s+/).filter(Boolean);
  const lines = [];
  let current = words[0] || "";
  for (const word of words.slice(1)) {
    const candidate = `${current} ${word}`;
    if (doc.widthOfString(candidate) <= width) current = candidate;
    else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
};

const splitRuns = (text) => String(text)
  .split(/(\*\*[^*]+\*\*)/g)
  .filter(Boolean)
  .map((part) => ({ text: part.replace(/\*\*/g, ""), bold: part.startsWith("**") }));

/** Maps wrapped plain-text lines back onto styled runs. */
const applyRuns = (tokens, lines) => {
  const full = tokens.map((token) => token.text).join("");
  const boldAt = new Array(full.length).fill(false);
  let index = 0;
  for (const token of tokens) {
    for (let i = 0; i < token.text.length; i += 1) boldAt[index + i] = token.bold;
    index += token.text.length;
  }

  let cursor = 0;
  return lines.map((line) => {
    const found = full.indexOf(line, cursor);
    const start = found === -1 ? cursor : found;
    cursor = start + line.length;
    const runs = [];
    for (let i = 0; i < line.length; i += 1) {
      const bold = boldAt[start + i];
      const character = line[i];
      if (runs.length && runs[runs.length - 1].bold === bold) runs[runs.length - 1].text += character;
      else runs.push({ text: character, bold });
    }
    return runs;
  });
};

const ensureRoom = (doc, state, height, policy, documentName) => {
  if (state.y + height > COLUMN_BOTTOM) {
    doc.addPage({ size: "A4", margins: { top: 0, bottom: 0, left: 0, right: 0 } });
    drawPageFurniture(doc, policy, documentName, true);
    state.y = 92;
  }
  return state.y;
};

const stripMarks = (text) => String(text).replace(/\*\*/g, "");

module.exports = { buildProposal, GRID };
