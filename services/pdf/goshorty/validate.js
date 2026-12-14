"use strict";

/**
 * Validation for the mapped document data.
 *
 * These are legal documents: a missing registration or policy number must fail
 * loudly rather than printing a blank field onto a certificate of insurance.
 */

const REQUIRED = [
  ["policyNumber", (data) => data.policyNumber],
  ["insured.name", (data) => data.insured && data.insured.name],
  ["insured.addressLine", (data) => data.insured && data.insured.addressLine],
  ["vehicle.registration", (data) => data.vehicle && data.vehicle.registration],
  ["vehicle.make", (data) => data.vehicle && data.vehicle.make],
  ["vehicle.model", (data) => data.vehicle && data.vehicle.model],
  ["cover.type", (data) => data.cover && data.cover.type],
  ["startDate", (data) => data.startDate],
  ["startTime", (data) => data.startTime],
  ["endDate", (data) => data.endDate],
  ["endTime", (data) => data.endTime],
  ["premium", (data) => data.premium],
];

const validateDocumentData = (data) => {
  const errors = [];
  const warnings = [];

  for (const [label, get] of REQUIRED) {
    const value = get(data);
    if (value === undefined || value === null || String(value).trim() === "") {
      errors.push(`missing ${label}`);
    }
  }

  if (!errors.length) {
    const start = buildInstant(data.startDate, data.startTime);
    const end = buildInstant(data.endDate, data.endTime);
    if (start && end && end <= start) errors.push("policy end must be after the start");
  }

  if (data.vehicle && data.vehicle.registration && !/^[A-Z0-9 ]{2,8}$/.test(String(data.vehicle.registration).toUpperCase())) {
    warnings.push(`vehicle registration "${data.vehicle.registration}" is not a typical UK mark`);
  }

  if (!data.endorsements || !data.endorsements.length) {
    warnings.push("no endorsements supplied — the schedule will print none");
  }

  if (data.insured && data.insured.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.insured.email)) {
    warnings.push(`customer email "${data.insured.email}" does not look valid`);
  }

  return { valid: errors.length === 0, errors, warnings };
};

const buildInstant = (dateValue, timeValue) => {
  const date = new Date(dateValue);
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(timeValue || ""));
  if (Number.isNaN(date.getTime()) || !match) return null;
  return new Date(Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate(),
    Number(match[1]),
    Number(match[2]),
  ));
};

module.exports = { validateDocumentData };
