#!/usr/bin/env node
/*
 * GoShorty PDF installer (Windows + Linux).
 *
 *   node install-goshorty-pdfs.js
 *
 * No arguments. It knows this zip is a snapshot of the backend project, so:
 *
 *   1. works out which folder is your backend project (the one that contains
 *      app.js / package.json) - this script's own folder, its parent, or a
 *      sibling `Backend` folder;
 *   2. copies each file to the exact path it belongs at;
 *   3. deletes the leftovers a manual drag-and-drop leaves behind
 *      (services-goShortyPolicyEmail.NEW.js, utils-sendGoShortyEmail.NEW.js,
 *      goshortyPolicies.route.patch.js, public-pdf-assets-goshorty, ...);
 *   4. reads every file back and prints OK/FAIL;
 *   5. restarts PM2 if PM2 is installed on this machine.
 *
 * Safe to run more than once.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

const HERE = __dirname;
const log = (m) => console.log(m);
const ok = (m) => console.log(`  OK    ${m}`);
const fail = (m) => console.log(`  FAIL  ${m}`);

/* ------------------------------------------------------------------ */
/* 1. find the backend project                                        */
/* ------------------------------------------------------------------ */
const looksLikeBackend = (dir) =>
  fs.existsSync(path.join(dir, "app.js")) && fs.existsSync(path.join(dir, "package.json"));

const given = process.argv[2];
let target = null;
if (given) {
  const resolved = path.resolve(given);
  if (looksLikeBackend(resolved)) target = resolved;
  else {
    console.error(`\n  ERROR: "${resolved}" is not the backend project (no app.js + package.json).\n`);
    process.exit(1);
  }
} else {
  const candidates = [
    HERE,
    path.resolve(HERE, ".."),
    path.resolve(HERE, "..", "Backend"),
    path.resolve(HERE, "Backend"),
    path.resolve(HERE, "..", "backend"),
  ];
  target = candidates.find(looksLikeBackend) || null;
}

if (!target) {
  console.error(`
  ERROR: could not find the cuvva-backend project folder.

  Put this script INSIDE your Backend folder (next to app.js) and run it again:

      cd "C:\\Users\\AT\\OneDrive\\Desktop\\cuvva\\Backend"
      node install-goshorty-pdfs.js

  Or pass the folder explicitly (note the quotes on Windows):

      node install-goshorty-pdfs.js "C:\\Users\\AT\\OneDrive\\Desktop\\cuvva\\Backend"
`);
  process.exit(1);
}

const rel = (p) => path.relative(target, p).split(path.sep).join("/");
const src = (...parts) => path.join(HERE, ...parts);
const dst = (...parts) => path.join(target, ...parts);

log(`\n  Project : ${target}`);
log(`  Files   : ${HERE}\n`);

/* ------------------------------------------------------------------ */
/* 2. copy each file to where it belongs                              */
/* ------------------------------------------------------------------ */
log("  1. Copying files");

const sameFile = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

const copyFile = (from, to) => {
  if (!fs.existsSync(from)) return fail(`missing in the zip: ${rel(from)}`);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  if (sameFile(from, to)) return ok(`${rel(to)}  (already in place)`);
  fs.copyFileSync(from, to);
  return ok(rel(to));
};

const copyDir = (from, to) => {
  if (!fs.existsSync(from)) return fail(`missing in the zip: ${rel(from)}`);
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const s = path.join(from, entry.name);
    const d = path.join(to, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
  return ok(`${rel(to)}/`);
};

const singles = [
  ["routes/goshortyPolicies.js", "routes/goshortyPolicies.js"],
  ["services/goShortyPolicyEmail.js", "services/goShortyPolicyEmail.js"],
  ["utils/sendGoShortyEmail.js", "utils/sendGoShortyEmail.js"],
  ["scripts/checkGoShortyPdfAttachments.js", "scripts/checkGoShortyPdfAttachments.js"],
  ["tests/goshortyPolicyDocuments.test.js", "tests/goshortyPolicyDocuments.test.js"],
  ["tests/goshortyEmailAttachments.integration.test.js", "tests/goshortyEmailAttachments.integration.test.js"],
];

let copied = 0;
for (const [from, to] of singles) {
  if (fs.existsSync(src(...from.split("/")))) copied += 1;
  copyFile(src(...from.split("/")), dst(...to.split("/")));
}
for (const [from, to] of [
  [["services", "pdf", "goshorty"], ["services", "pdf", "goshorty"]],
  [["public", "pdf-assets", "goshorty"], ["public", "pdf-assets", "goshorty"]],
]) {
  copied += 1;
  copyDir(src(...from), dst(...to));
}

/* ------------------------------------------------------------------ */
/* 3. remove the leftovers from a manual drag-and-drop                */
/* ------------------------------------------------------------------ */
log("\n  2. Cleaning up leftovers from manual copying");
const leftovers = [
  "services-goShortyPolicyEmail.NEW.js",
  "utils-sendGoShortyEmail.NEW.js",
  "goshortyPolicies.route.patch.js",
  "checkGoShortyPdfAttachments.js",          // wrong place: belongs in scripts/
  "goshortyPolicyDocuments.test.js",          // wrong place: belongs in tests/
  "goshortyEmailAttachments.integration.test.js",
  "package",                                  // the extracted zip folder, if copied whole
  "public-pdf-assets-goshorty",
  "services-pdf-goshorty",
];

const zipReadmeMarker = "GoShorty email + three PDFs";
let cleaned = 0;
for (const name of leftovers) {
  const p = dst(name);
  if (!fs.existsSync(p)) continue;
  const stat = fs.lstatSync(p);
  if (stat.isDirectory()) {
    if (name === "package" && !fs.existsSync(path.join(p, "backend"))) continue;
    fs.rmSync(p, { recursive: true, force: true });
    ok(`removed folder  ${name}/`);
    cleaned += 1;
    continue;
  }
  // Never delete this script or a real project README.
  if (path.resolve(p).toLowerCase() === path.resolve(__filename).toLowerCase()) continue;
  if (name === "README.md" && !fs.readFileSync(p, "utf8").includes(zipReadmeMarker)) continue;
  fs.unlinkSync(p);
  ok(`removed file    ${name}`);
  cleaned += 1;
}
if (!cleaned) log("  (nothing to clean)");

/* ------------------------------------------------------------------ */
/* 4. verify what is now on disk                                      */
/* ------------------------------------------------------------------ */
log("\n  3. Verifying the files on disk");
const read = (...parts) => {
  const p = dst(...parts);
  return fs.existsSync(p) ? fs.readFileSync(p, "utf8") : "";
};

const checks = [
  ["Document code present", ["services", "pdf", "goshorty", "index.js"], (s) => /DOCUMENT_KEYS/.test(s)],
  ["Email service attaches the PDFs", ["services", "goShortyPolicyEmail.js"], (s) => /buildPolicyDocumentAttachments/.test(s) && /generateGoShortyDocuments/.test(s)],
  ["Mailer sends PDFs over a pooled connection", ["utils", "sendGoShortyEmail.js"], (s) => /application\/pdf/.test(s) && /pool:\s*true/.test(s)],
  ["Email service logs the attached filenames", ["services", "goShortyPolicyEmail.js"], (s) => /goshorty-mail\] attachments/.test(s)],
  ["Route prints the boot-time check", ["routes", "goshortyPolicies.js"], (s) => /PDF attachments enabled/.test(s)],
  ["Attachment names are Schedule.pdf / Certificate.pdf / Proposal.pdf", ["services", "pdf", "goshorty", "index.js"], (s) => /"Schedule\.pdf"/.test(s) && /"Certificate\.pdf"/.test(s) && /"Proposal\.pdf"/.test(s)],
];

let problems = 0;
for (const [label, parts, test] of checks) {
  if (test(read(...parts))) ok(label);
  else {
    fail(`${label}  <-- old file or missing: ${parts.join("/")}`);
    problems += 1;
  }
}

log("\n  4. Fingerprints (compare with the README if you want to be certain)");
for (const parts of [["services", "goShortyPolicyEmail.js"], ["utils", "sendGoShortyEmail.js"], ["routes", "goshortyPolicies.js"]]) {
  const p = dst(...parts);
  if (!fs.existsSync(p)) continue;
  const hash = require("crypto").createHash("md5").update(fs.readFileSync(p)).digest("hex");
  log(`     ${hash}  ${parts.join("/")}`);
}

if (problems) {
  log("\n  RESULT: NOT installed. Fix the FAIL lines above and run the script again.\n");
  process.exit(1);
}

/* ------------------------------------------------------------------ */
/* 5. restart PM2 (if this machine has it)                            */
/* ------------------------------------------------------------------ */
log("\n  5. Restarting the backend");
try {
  const out = execSync("pm2 restart backend --update-env", { cwd: target, stdio: "pipe", shell: true }).toString();
  ok(out.trim().split("\n").slice(-1)[0] || "pm2 restart backend --update-env");
} catch {
  log("  NOTE  PM2 not found on this machine (or no process named 'backend').");
  log("        If the app runs some other way, restart it now, then create or update a GoShorty policy.");
}

log(`
  RESULT: installed.

  Look at the log of your running backend. On startup it must print:

      [goshorty-mail] PDF attachments enabled: Schedule, Certificate and Statement of Fact...

  and on every GoShorty create / update it must print:

      [goshorty-mail] attachments: Schedule.pdf, Certificate.pdf, Proposal.pdf | 186 KB | ... ms to Resend

  No startup line = the old process is still running (restart it).
  No "attachments:" line = the old email files are still in place (re-run this script).

  Full diagnosis at any time:

      node scripts/checkGoShortyPdfAttachments.js

  It prints "This deployment DOES attach the three PDFs." when everything is right.
`);
