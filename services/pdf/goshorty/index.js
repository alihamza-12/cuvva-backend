"use strict";

/**
 * GoShorty policy documents.
 *
 *   const { generateGoShortyDocuments } = require('./services/pdf/goshorty');
 *   const docs = await generateGoShortyDocuments(policy, customer, vehicle);
 *   docs.schedule.buffer / docs.schedule.filename / docs.certificate...
 *
 * Every document is returned as a Buffer, so it can be attached to the
 * confirmation email, streamed from a route, or written to disk.
 */

const { buildSchedule } = require("./templates/schedule");
const { buildCertificate } = require("./templates/certificate");
const { buildProposal } = require("./templates/proposal");
const { mapPolicyToDocumentData } = require("./mapPolicy");
const { toBuffer } = require("./lib/layout");
const { validateDocumentData } = require("./validate");

const DOCUMENT_KEYS = ["schedule", "certificate", "proposal"];

const BUILDERS = {
  schedule: buildSchedule,
  certificate: buildCertificate,
  proposal: buildProposal,
};

/*
 * Attachment filenames are exactly the three names the customer expects:
 *   Schedule.pdf, Certificate.pdf, Proposal.pdf
 * No policy number, no suffix - the policy number is printed inside each document.
 */
const FILENAME = {
  schedule: "Schedule.pdf",
  certificate: "Certificate.pdf",
  proposal: "Proposal.pdf",
};

/**
 * @param {object} policy   GoShortyPolicy document / lean object
 * @param {object} customer GoShortyUser document / lean object
 * @param {object} vehicle  Vehicle document / lean object
 * @param {object} [options]
 * @param {string[]} [options.documents] subset of ['schedule','certificate','proposal']
 * @param {boolean} [options.validate=true] throw when required data is missing
 * @param {string[]} [options.endorsements] override endorsement codes
 * @param {string} [options.permittedUse] 'business' (default) or 'pleasure'
 * @param {string[]} [options.drivers] additional named drivers
 * @returns {Promise<Record<string, {buffer: Buffer, filename: string, contentType: string}>>}
 */
const generateGoShortyDocuments = async (policy, customer, vehicle, options = {}) => {
  const data = mapPolicyToDocumentData(policy, customer, vehicle, options);
  return renderDocuments(data, options);
};

/** Same as above, but takes already-mapped document data. */
const renderDocuments = async (data, options = {}) => {
  if (!data) throw new Error("GoShorty document data is missing.");

  if (options.validate !== false) {
    const { valid, errors, warnings } = validateDocumentData(data);
    if (!valid) {
      const error = new Error(`GoShorty policy data incomplete: ${errors.join("; ")}`);
      error.code = "INVALID_POLICY_DOCUMENT_DATA";
      error.errors = errors;
      throw error;
    }
    if (warnings.length) {
      warnings.forEach((warning) => console.warn(`[goshorty-pdf] ${warning}`));
    }
  }

  const wanted = Array.isArray(options.documents) && options.documents.length
    ? options.documents
    : DOCUMENT_KEYS;

  const output = {};
  for (const key of wanted) {
    const build = BUILDERS[key];
    if (!build) throw new Error(`Unknown GoShorty document type: ${key}`);
    output[key] = {
      buffer: await toBuffer(build(data, options)),
      filename: FILENAME[key],
      contentType: "application/pdf",
    };
  }
  return output;
};

/** Convenience: only the buffers, keyed by document name. */
const generateGoShortyPdfBuffers = async (policy, customer, vehicle, options = {}) => {
  const documents = await generateGoShortyDocuments(policy, customer, vehicle, options);
  return Object.fromEntries(Object.entries(documents).map(([key, value]) => [key, value.buffer]));
};

module.exports = {
  generateGoShortyDocuments,
  generateGoShortyPdfBuffers,
  renderDocuments,
  mapPolicyToDocumentData,
  DOCUMENT_KEYS,
};
