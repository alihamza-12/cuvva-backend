"use strict";

/**
 * Maps a GoShortyPolicy + GoShortyUser + Vehicle into the shape the three
 * document templates expect. This is the only file that knows about database
 * field names, so schema changes never leak into the PDF layouts.
 */

const {
  DEFAULT_ENDORSEMENTS,
  ENDORSEMENT_LIBRARY,
} = require("./lib/content");

const OPERATOR = process.env.GOSHORTY_PDF_OPERATOR || "afl_webint";
const BROKERS_ID = process.env.GOSHORTY_PDF_BROKERS_ID || "1150";
const CDL_VERSION = process.env.GOSHORTY_PDF_CDL_VERSION || "1.19";
const CLIENT_CODE = process.env.GOSHORTY_PDF_CLIENT_CODE || "BM";

const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const asDate = (value) => {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const pad = (value) => String(value).padStart(2, "0");

/** DD/MM/YYYY from a Date (UTC-safe, matches the rest of the project). */
const slashDate = (value) => {
  const date = asDate(value);
  if (!date) return "";
  return `${pad(date.getUTCDate())}/${pad(date.getUTCMonth() + 1)}/${date.getUTCFullYear()}`;
};

/** DD/MM/YY, used in the running-head "Printed:" stamp. */
const slashDateShort = (value) => {
  const date = asDate(value);
  if (!date) return "";
  return `${pad(date.getUTCDate())}/${pad(date.getUTCMonth() + 1)}/${String(date.getUTCFullYear()).slice(-2)}`;
};

/** "1 Hour", "7 Days" — or derived from the term when not supplied. */
const durationLabel = (policy) => {
  if (policy.durationLabel) return String(policy.durationLabel);
  const start = combine(policy.startDate, policy.startTime);
  const end = combine(policy.endDate, policy.endTime);
  if (!start || !end || end <= start) return "";
  let minutes = Math.round((end - start) / 60000);
  const days = Math.floor(minutes / 1440);
  minutes %= 1440;
  const hours = Math.floor(minutes / 60);
  minutes %= 60;
  return [[days, "Day"], [hours, "Hour"], [minutes, "Minute"]]
    .filter(([count]) => count)
    .map(([count, unit]) => `${count} ${unit}${count === 1 ? "" : "s"}`)
    .join(" ");
};

const combine = (dateValue, timeValue) => {
  const date = asDate(dateValue);
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(timeValue || ""));
  if (!date || !match) return null;
  return new Date(Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate(),
    Number(match[1]),
    Number(match[2]),
    0,
    0,
  ));
};

/** Full postal address, comma separated, as printed on the schedule. */
const formatAddress = (customer) => {
  const address = customer && customer.address ? customer.address : {};
  const parts = [
    address.line1,
    address.line2,
    address.city,
    address.county,
    address.postcode,
  ].filter(Boolean);
  if (parts.length) return parts.join(", ");
  // Customers created through the admin form may only have the required parts.
  if (customer && customer.addressLine) return String(customer.addressLine);
  if (customer && customer.fullName && parts.length === 0 && address.postcode) return String(address.postcode);
  return "";
};

/** Title-cases a name for display without touching the stored value. */
const displayName = (customer) => {
  if (!customer) return "";
  if (customer.fullName) return String(customer.fullName).trim();
  const combinedName = [customer.firstName, customer.lastName].filter(Boolean).join(" ").trim();
  return combinedName;
};

/**
 * Occupation for the Schedule.
 *
 * GoShortyUser has no occupation field today, so this falls back to the policy
 * type — the trade or activity being insured — rather than printing a blank.
 * Set GOSHORTY_PDF_OCCUPATION or add `customer.occupation` to override.
 */
const occupationLabel = (policy, customer) => {
  if (customer && customer.occupation) return String(customer.occupation);
  const fromEnv = (process.env.GOSHORTY_PDF_OCCUPATION || "").trim();
  if (fromEnv) return fromEnv;
  return policy.policyType ? `${policy.policyType} - Private Car` : "Private Car";
};

/**
 * @param {object} policy   GoShortyPolicy document (or plain object)
 * @param {object} customer GoShortyUser document
 * @param {object} vehicle  Vehicle document
 * @param {object} [options]
 * @returns {object} data consumed by templates/*.js
 */
const mapPolicyToDocumentData = (policy, customer, vehicle, options = {}) => {
  const excessAmount = Number(policy && policy.excess !== undefined ? policy.excess : 500);
  const excessValue = Number.isFinite(excessAmount) ? excessAmount : 500;
  const excessMoney = `£${excessValue.toFixed(0)}`;

  // Printed underwriter. Defaults to the policy record; set
  // GOSHORTY_PDF_UNDERWRITER_LABEL to print a fixed brand (e.g. "KGM") instead.
  const underwriter = (process.env.GOSHORTY_PDF_UNDERWRITER_LABEL || "").trim()
    || (policy && policy.underwriter)
    || "KGM";
  const registration = (vehicle && vehicle.registration) || "";
  const make = (vehicle && vehicle.make) || "";
  const model = (vehicle && vehicle.model) || "";
  const variant = (vehicle && vehicle.variant) || "";
  const modelName = [model, variant].filter(Boolean).join(" ") || model;

  // Endorsements: caller may override (e.g. remove XSH for self-drive hire).
  const requested = Array.isArray(options.endorsements) && options.endorsements.length
    ? options.endorsements
    : (Array.isArray(policy && policy.endorsementCodes) && policy.endorsementCodes.length
      ? policy.endorsementCodes
      : DEFAULT_ENDORSEMENTS);
  const endorsements = requested.filter((code) => ENDORSEMENT_LIBRARY[code]);

  const mandatoryExcess = options.excess || excessMoney;
  const nonTraceableExcess = options.nonTraceableExcess || excessMoney;

  const data = {
    policyNumber: (policy && policy.policyNumber) || "",
    quoteReference: (policy && policy.quoteReference) || "",
    underwriter,

    // Dates/times the templates print
    startDate: policy && policy.startDate,
    endDate: policy && policy.endDate,
    startTime: policy && policy.startTime,
    endTime: policy && policy.endTime,
    issuedAt: (policy && policy.createdAt) || new Date(),
    printedShortDate: slashDateShort((policy && policy.createdAt) || new Date()),
    startSlashDate: slashDate(policy && policy.startDate),
    issuedLongDate: null, // filled by templates from issuedAt

    // Running head
    operator: OPERATOR,
    brokersId: BROKERS_ID,
    cdlVersion: CDL_VERSION,
    clientCode: CLIENT_CODE,
    clientRef: (customer && customer.clientReference) || "",

    // Money
    premiumAmount: policy ? policy.premiumAmount : undefined,
    premium: policy && policy.premiumAmount !== undefined
      ? `£${Number(policy.premiumAmount).toFixed(2)}`
      : "",

    cover: {
      type: (policy && policy.coverageType) || "",
      reason: (policy && policy.coverReason) || (policy && policy.policyType) || "",
      duration: durationLabel(policy || {}),
    },

    insured: {
      name: displayName(customer),
      email: (customer && customer.email) || "",
      phone: (customer && customer.phone) || "",
      addressLine: formatAddress(customer),
      addressLine1: (customer && customer.address && customer.address.line1) || "",
      addressLine2: [
        (customer && customer.address && customer.address.line2) || "",
        (customer && customer.address && customer.address.city) || "",
        (customer && customer.address && customer.address.county) || "",
        (customer && customer.address && customer.address.postcode) || "",
      ].filter(Boolean).join(", "),
      occupation: occupationLabel(policy || {}, customer),
      dob: customer && customer.dateOfBirth ? slashDate(customer.dateOfBirth) : "",
      licenceType: (customer && customer.licenceType) || defaultLicenceType(customer),
      licenceCountry: (customer && customer.licenceCountry) || "UK",
      licenceLength: (customer && customer.licenceLength) || licenceLengthLabel(customer),
    },

    vehicle: {
      registration,
      make: make ? String(make).toUpperCase() : "",
      model: modelName ? String(modelName).toUpperCase() : "",
      marketValue: vehicle && (vehicle.marketValue !== undefined ? vehicle.marketValue : vehicle.indicativeValue),
      colour: (vehicle && vehicle.colour) || "",
      year: (vehicle && vehicle.year) || "",
      vin: (vehicle && vehicle.vehicleIdentificationNumber) || "",
    },

    broker: {
      name: process.env.GOSHORTY_PDF_BROKER_NAME || "GoShorty",
      ref: (customer && customer.clientReference) || "",
      accountNo: process.env.GOSHORTY_PDF_ACCOUNT_NO || "DA534",
    },

    reasonForIssue: options.reasonForIssue || "New Business",
    excessCode: `WS XS £${excessValue}`,

    excess: {
      amount: excessValue,
      mandatory: mandatoryExcess,
      nonTraceable: nonTraceableExcess,
    },
    excessTable: [
      { amount: mandatoryExcess, appliesTo: "Fire and Theft" },
      { amount: mandatoryExcess, appliesTo: "Damage" },
    ],

    endorsements,

    // Extra named drivers for certificate section 5 (main driver is insured.name)
    drivers: Array.isArray(options.drivers) ? options.drivers : [],

    // Section 6 wording: "business" only when the customer bought it
    permittedUse: options.permittedUse || "business",

    // Not printed on these three documents, kept for callers/logging
    policyType: (policy && policy.policyType) || "",
    status: (policy && policy.status) || "",
  };

  return data;
};

const defaultLicenceType = (customer) => {
  if (!customer) return "";
  const country = String(customer.licenceCountry || "UK").toUpperCase();
  if (!country || country === "UK" || country === "GB" || country === "UNITED KINGDOM") {
    return customer.licenceNumber || customer.drivingLicenceNumber ? "Full UK" : "Full UK";
  }
  return "Full EU";
};

/** Years since the licence was issued, when the record carries a date. */
const licenceLengthLabel = (customer) => {
  const issued = customer && (customer.licenceIssuedDate || customer.drivingLicenceIssueDate);
  const date = asDate(issued);
  if (!date) return "";
  const years = Math.floor((Date.now() - date.getTime()) / (365.25 * 24 * 3600 * 1000));
  if (!Number.isFinite(years) || years < 0) return "";
  return `${years} Year${years === 1 ? "" : "s"}`;
};

module.exports = {
  mapPolicyToDocumentData,
  formatAddress,
  durationLabel,
  slashDate,
  slashDateShort,
  occupationLabel,
  MONTHS_LONG,
};
