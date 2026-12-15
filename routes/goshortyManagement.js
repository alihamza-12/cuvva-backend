// Separate collection and authorization boundary: never operate on Cuvva users.
const express = require("express");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const GoShortyUser = require("../models/GoShortyUser");
const Policy = require("../models/Policy");
const GoShortyPolicy = require("../models/GoShortyPolicy");
const GoShortyPolicyHistory = require("../models/GoShortyPolicyHistory");
const Vehicle = require("../models/Vehicle");
const { getPolicyWindow } = require("../utils/goShortyPolicyStatus");
const { verifyJWT, authorizeRoles } = require("../middlewares/auth");
const router = express.Router();
router.use(verifyJWT, authorizeRoles("Super Admin"));
const fields = "fullName email role status project createdAt createdBy suspendedAt suspendedUntil suspendedBy expiresAt phone additionalPhones address lastFourDigits drivingLicenceNumber dateOfBirth gender clientReference";
const filterFor = req => ({ _id: req.params.id, project: "goshorty", createdBy: req.user._id, role: { $in: ["Customer", "Sub Admin"] } });
router.use("/:id", (req, res, next) => /^[a-f\d]{24}$/i.test(req.params.id) ? next() : res.status(400).json({ message: "Invalid account id." }));
// Merge live GoShorty policies with GoShorty retention history; never query Cuvva history.
router.get("/:id/vehicles", async (req, res, next) => {
  try {
    const customer = await GoShortyUser.findOne({ ...filterFor(req), role: "Customer" }).select("_id").lean();
    if (!customer) return res.status(404).json({ success: false, message: "Customer not found." });
    const policies = await GoShortyPolicy.find({ project: "goshorty", createdBy: req.user._id, customerId: customer._id })
      .select("vehicleId policyNumber startDate endDate startTime endTime").lean();
    const archived = await GoShortyPolicyHistory.find({ project: "goshorty", createdBy: req.user._id, customerId: customer._id }).lean();
    // An archive may exist while a deletion is retrying; never count a live policy twice.
    const liveIds = new Set(policies.map(policy => String(policy._id)));
    const all = [...policies, ...archived.filter(item => !liveIds.has(String(item._id))).map(item => ({ ...item, archived: true }))];
    const history = new Map();
    for (const policy of all) {
      if (!policy.vehicleId) continue;
      const key = String(policy.vehicleId);
      const window = policy.archived ? null : getPolicyWindow(policy);
      const used = policy.archived ? policy.lastUsedAt : window ? new Date(window.endMs) : policy.endDate || null;
      const existing = history.get(key);
      if (!existing) history.set(key, { lastUsedAt: used, policyCount: 1, lastPolicyNumber: policy.policyNumber });
      else {
        existing.policyCount++;
        if (used && (!existing.lastUsedAt || new Date(used) > new Date(existing.lastUsedAt))) {
          existing.lastUsedAt = used;
          existing.lastPolicyNumber = policy.policyNumber;
        }
      }
    }
    if (!history.size) return res.json({ success: true, vehicles: [] });
    const vehicles = await Vehicle.find({ _id: { $in: [...history.keys()] } })
      .select("registration make model colour year fuelType bodyStyle transmission engineCapacityCC vehicleIdentificationNumber lookupSource createdAt updatedAt").lean();
    const result = vehicles.map(vehicle => ({ ...vehicle, ...history.get(String(vehicle._id)) }));
    result.sort((a, b) => (b.lastUsedAt ? new Date(b.lastUsedAt).getTime() : -Infinity) - (a.lastUsedAt ? new Date(a.lastUsedAt).getTime() : -Infinity));
    return res.json({ success: true, vehicles: result });
  } catch (error) { return next(error); }
});
router.get("/:id", async (req, res, next) => {
  try {
    const user = await GoShortyUser.findOne(filterFor(req)).select(fields).populate("createdBy", "fullName email role").populate("suspendedBy", "fullName email role").lean();
    if (!user) return res.status(404).json({ message: "Account not found." });
    return res.json({ success: true, user });
  } catch (e) { next(e); }
});
router.patch("/:id/status", async (req, res, next) => {
  try {
    const body = req.body || {};
    if (Object.keys(body).some(k => !["status", "suspensionDays"].includes(k)) || !["Active", "Suspended"].includes(body.status)) return res.status(400).json({ message: "Invalid status." });
    const target = await GoShortyUser.findOne(filterFor(req)).select("role").lean();
    if (!target) return res.status(404).json({ message: "Account not found." });
    let until = null, at = null, by = null;
    if (body.status === "Suspended") {
      at = new Date(); by = req.user._id;
      if (target.role === "Customer") {
        const days = Number(body.suspensionDays);
        if (!Number.isInteger(days) || days < 1 || days > 3650) return res.status(400).json({ message: "Choose a suspension duration between 1 and 3650 days." });
        until = new Date(at.getTime() + days * 86400000);
      }
    }
    // Atomic version increment ensures an old session can never return after reactivation.
    const user = await GoShortyUser.findOneAndUpdate(filterFor(req), { $set: { status: body.status, suspendedAt: at, suspendedUntil: until, suspendedBy: by }, $inc: { authVersion: 1 } }, { new: true }).select(fields);
    if (!user) return res.status(404).json({ message: "Account not found." });
    return res.json({ success: true, user });
  } catch (e) { next(e); }
});
router.patch("/:id", async (req, res, next) => {
  try {
    const b = req.body || {};
    const allowed = ["fullName", "email", "expiresAt", "password", "phone", "additionalPhones", "address", "lastFourDigits"];
    if (!Object.keys(b).length || Object.keys(b).some(k => !allowed.includes(k))) return res.status(400).json({ message: "Invalid update fields." });
    const user = await GoShortyUser.findOne(filterFor(req));
    if (!user) return res.status(404).json({ message: "Account not found." });
    if (user.role !== "Customer" && ["phone", "additionalPhones", "address", "lastFourDigits"].some(k => k in b)) return res.status(400).json({ message: "Customer fields are not valid for Sub Admins." });
    if (b.fullName !== undefined) { if (typeof b.fullName !== "string" || !b.fullName.trim() || b.fullName.length > 200) return res.status(400).json({ message: "Invalid name." }); user.fullName = b.fullName.trim(); }
    if (b.email !== undefined) { if (typeof b.email !== "string" || b.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email.trim())) return res.status(400).json({ message: "Invalid email." }); user.email = b.email.trim().toLowerCase(); }
    if (b.expiresAt !== undefined) { const d = b.expiresAt === null ? null : new Date(b.expiresAt); if (b.expiresAt !== null && (typeof b.expiresAt !== "string" || Number.isNaN(d.getTime()))) return res.status(400).json({ message: "Invalid expiry date." }); user.expiresAt = d; }
    if (b.password !== undefined) { if (typeof b.password !== "string" || b.password.trim().length < 6 || Buffer.byteLength(b.password, "utf8") > 72 || b.password.startsWith("$2")) return res.status(400).json({ message: "Invalid password (6 characters minimum, 72 UTF-8 bytes maximum)." }); user.password = await bcrypt.hash(b.password, 10); }
    if (b.phone !== undefined) { if (typeof b.phone !== "string" || b.phone.length > 100) return res.status(400).json({ message: "Invalid phone." }); user.phone = b.phone.trim(); }
    if (b.additionalPhones !== undefined) { if (!Array.isArray(b.additionalPhones) || b.additionalPhones.length > 20 || b.additionalPhones.some(x => typeof x !== "string" || x.length > 100)) return res.status(400).json({ message: "Invalid additional phone numbers." }); user.additionalPhones = b.additionalPhones.map(x => x.trim()).filter(Boolean); }
    if (b.address !== undefined) { if (!b.address || typeof b.address !== "object" || Array.isArray(b.address) || Object.keys(b.address).some(k => !["line1", "line2", "city", "postcode"].includes(k)) || Object.values(b.address).some(x => typeof x !== "string" || x.length > 200)) return res.status(400).json({ message: "Invalid address." }); for (const key of ["line1", "line2", "city", "postcode"]) if (key in b.address) user.set(`address.${key}`, b.address[key].trim()); }
    if (b.lastFourDigits !== undefined) { if (typeof b.lastFourDigits !== "string" || !/^(\d{4})?$/.test(b.lastFourDigits)) return res.status(400).json({ message: "Card last four digits must contain exactly 4 numbers." }); user.lastFourDigits = b.lastFourDigits; }
    await user.save();
    return res.json({ success: true });
  } catch (e) {
    if (e.code === 11000) return res.status(400).json({ message: "Email or licence is already in use." });
    if (e.name === "ValidationError" || e.name === "CastError") return res.status(400).json({ message: "Invalid account details." });
    next(e);
  }
});
router.delete("/:id", async (req, res, next) => {
  try {
    const user = await GoShortyUser.findOne(filterFor(req)).select("role");
    if (!user) return res.status(404).json({ message: "Account not found." });
    if (user.role !== "Customer") return res.status(400).json({ message: "Only customer accounts can be deleted here." });
    if (await GoShortyPolicy.exists({ customerId: user._id, project: "goshorty" })) return res.status(409).json({ message: "Delete this customer’s GoShorty policies first." });
    // Never cascade into Cuvva policy records. Never cascade into the Cuvva policy collection.
    // A matching legacy reference is an ambiguity: stop instead of destroying data.
    if (await Policy.exists({ customerId: user._id })) return res.status(409).json({ message: "Related policy records need review before deletion." });
    const result = await GoShortyUser.deleteOne({ ...filterFor(req), role: "Customer" });
    if (!result.deletedCount) return res.status(404).json({ message: "Account not found." });
    // Deleted accounts cannot validate sessions even if cleanup fails.
    try { await mongoose.connection.db.collection("goshorty_sessions").deleteMany({ userId: user._id }); }
    catch { console.error("[goshorty-management] session cleanup failed after account deletion"); }
    return res.json({ success: true });
  } catch (e) { next(e); }
});
module.exports = router;
