// Single place that creates / edits / deactivates employee accounts. Used by the Admin Account Management API
// (routes/adminUsers.js) and by the legacy /api/users write routes, so every path gets the same validation,
// session revocation and audit logging.
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const User = require("../models/User");
const ActivityLog = require("../models/ActivityLog");
const AttendanceSession = require("../models/AttendanceSession");
const { isEmail, cleanText, normalizeMobile, httpError } = require("../utils/helpers");

// Admin accounts are never created or edited through the API (only the protected start-up bootstrap creates one).
const MANAGED_ROLES = ["manager", "sales_executive", "other"];
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 128;
const BCRYPT_ROUNDS = 12;

const SAFE_FIELDS = "fullName email phone photoUrl role domain isActive mustChangePassword createdAt updatedAt";
/** Only an image uploaded to this portal may be an employee photo ("" removes it). */
function cleanPhotoUrl(value) {
  const url = String(value || "").trim();
  if (url && !/^\/api\/public\/share-images\/[0-9a-f]{24}$/i.test(url)) throw httpError(400, "Upload the photo again", "VALIDATION_ERROR");
  return url;
}

const serialize = (user) => ({
  id: String(user._id),
  fullName: user.fullName,
  email: user.email,
  phone: user.phone || "",
  photoUrl: user.photoUrl || "",
  role: user.role,
  domain: user.domain || "",
  isActive: user.isActive,
  mustChangePassword: Boolean(user.mustChangePassword),
  createdAt: user.createdAt,
  updatedAt: user.updatedAt,
});

/** 12-character temporary password with upper, lower, digit and symbol; no look-alike characters. Uses crypto.randomInt. */
function generateTempPassword() {
  const sets = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnpqrstuvwxyz", "23456789", "@#$%&*!?"];
  const all = sets.join("");
  const pick = (chars) => chars[crypto.randomInt(chars.length)];
  const chars = [...sets.map(pick), ...Array.from({ length: 8 }, () => pick(all))];
  for (let i = chars.length - 1; i > 0; i -= 1) { const j = crypto.randomInt(i + 1); [chars[i], chars[j]] = [chars[j], chars[i]]; }
  return chars.join("");
}

function assertPassword(password) {
  if (typeof password !== "string" || password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) throw httpError(400, `Password must be ${PASSWORD_MIN} to ${PASSWORD_MAX} characters`, "VALIDATION_ERROR");
}

function cleanName(value) {
  const name = cleanText(value, 100);
  if (name.length < 2) throw httpError(400, "Enter the employee's full name (at least 2 characters)", "VALIDATION_ERROR");
  return name;
}
function cleanEmail(value) {
  const email = String(value ?? "").trim().toLowerCase();
  if (!isEmail(email)) throw httpError(400, "Enter a valid email address", "VALIDATION_ERROR");
  return email;
}
function cleanPhone(value) {
  const phone = normalizeMobile(value);
  if (!phone) throw httpError(400, "Enter a valid 10-digit mobile number", "VALIDATION_ERROR");
  return phone;
}
function cleanRole(value) {
  if (!MANAGED_ROLES.includes(value)) throw httpError(400, "Role must be manager, sales_executive or other", "INVALID_ROLE");
  return value;
}
function cleanDomain(value, role) {
  if (role !== "other") return "";
  const domain = cleanText(value, 100);
  if (!domain) throw httpError(400, "Choose an Other Team domain", "VALIDATION_ERROR");
  return domain;
}

/** Audit trail. Stores WHAT happened and to WHOM, never a password or hash. Failures are logged but never block the action. */
async function audit(req, action, target, details = {}) {
  try {
    await ActivityLog.create({ user: req.user._id, action, module: "accounts", recordId: String(target._id), details: { targetEmail: target.email, targetRole: target.role, ...details }, ip: req.ip, userAgent: req.get("user-agent") });
  } catch (error) { console.error("Unable to write account audit log:", error.message); }
}

/** Ends every session of a user: old JWTs stop verifying, open attendance sessions are closed, live sockets are dropped. */
async function revokeSessions(req, userId) {
  await User.updateOne({ _id: userId }, { $inc: { tokenVersion: 1 } });
  await AttendanceSession.updateMany({ user: userId, logoutAt: { $exists: false } }, { $set: { logoutAt: new Date(), logoutIp: req.ip } });
  try { req.app.get("io")?.in(`user:${userId}`).disconnectSockets(true); } catch (error) { console.error("Unable to drop sockets:", error.message); }
}

function assertManageable(target) {
  if (!target) throw httpError(404, "User not found", "USER_NOT_FOUND");
  if (target.role === "admin") throw httpError(403, "Administrator accounts cannot be changed from here", "FORBIDDEN");
}

async function createAccount(req, body) {
  const fullName = cleanName(body.fullName);
  const email = cleanEmail(body.email);
  const phone = cleanPhone(body.phone);
  const role = cleanRole(body.role);
  const domain = cleanDomain(body.domain, role);
  const photoUrl = cleanPhotoUrl(body.photoUrl);
  const supplied = body.password !== undefined && body.password !== null && body.password !== "";
  if (supplied) assertPassword(body.password);
  if (await User.exists({ email })) throw httpError(409, "An account with this email already exists", "EMAIL_EXISTS");
  const temporaryPassword = supplied ? null : generateTempPassword();
  let user;
  try {
    user = await User.create({ fullName, email, phone, photoUrl, role, domain, mustChangePassword: true, passwordHash: await bcrypt.hash(supplied ? body.password : temporaryPassword, BCRYPT_ROUNDS) });
  } catch (error) {
    if (error.code === 11000) throw httpError(409, "An account with this email already exists", "EMAIL_EXISTS");
    throw error;
  }
  await audit(req, "account_created", user, { passwordMode: supplied ? "set_by_admin" : "generated" });
  return { user, temporaryPassword };
}

async function updateAccount(req, target, body) {
  assertManageable(target);
  const updates = {};
  if (body.fullName !== undefined) updates.fullName = cleanName(body.fullName);
  if (body.phone !== undefined) updates.phone = cleanPhone(body.phone);
  if (body.photoUrl !== undefined) updates.photoUrl = cleanPhotoUrl(body.photoUrl);
  if (body.email !== undefined) {
    updates.email = cleanEmail(body.email);
    if (await User.exists({ email: updates.email, _id: { $ne: target._id } })) throw httpError(409, "Email is already in use", "EMAIL_EXISTS");
  }
  if (body.role !== undefined) updates.role = cleanRole(body.role);
  if (body.domain !== undefined || updates.role !== undefined) updates.domain = cleanDomain(body.domain ?? target.domain, updates.role ?? target.role);
  if (!Object.keys(updates).length) throw httpError(400, "No valid changes were provided", "VALIDATION_ERROR");
  const before = { role: target.role };
  try { await User.updateOne({ _id: target._id }, { $set: updates }, { runValidators: true }); }
  catch (error) { if (error.code === 11000) throw httpError(409, "Email is already in use", "EMAIL_EXISTS"); throw error; }
  const fresh = await User.findById(target._id).select(SAFE_FIELDS);
  await audit(req, "account_updated", fresh, { changedFields: Object.keys(updates), ...(updates.role && updates.role !== before.role ? { previousRole: before.role } : {}) });
  return fresh;
}

async function setActive(req, target, active) {
  assertManageable(target);
  if (String(target._id) === String(req.user._id)) throw httpError(400, "You cannot change your own account status", "SELF_CHANGE");
  if (target.isActive === active) return target;
  await User.updateOne({ _id: target._id }, { $set: { isActive: active } });
  if (!active) await revokeSessions(req, target._id); // tokens issued before deactivation can never work again, even after re-activation
  const fresh = await User.findById(target._id).select(SAFE_FIELDS);
  await audit(req, active ? "account_activated" : "account_deactivated", fresh);
  return fresh;
}

async function resetPassword(req, target, body = {}) {
  assertManageable(target);
  const supplied = body.password !== undefined && body.password !== null && body.password !== "";
  if (supplied) assertPassword(body.password);
  const temporaryPassword = supplied ? null : generateTempPassword();
  await User.updateOne({ _id: target._id }, { $set: { passwordHash: await bcrypt.hash(supplied ? body.password : temporaryPassword, BCRYPT_ROUNDS), mustChangePassword: true, passwordChangedAt: new Date() } });
  await revokeSessions(req, target._id);
  const fresh = await User.findById(target._id).select(SAFE_FIELDS);
  await audit(req, "password_reset", fresh, { passwordMode: supplied ? "set_by_admin" : "generated" });
  return { user: fresh, temporaryPassword };
}

module.exports = { MANAGED_ROLES, SAFE_FIELDS, serialize, generateTempPassword, createAccount, updateAccount, setActive, resetPassword, revokeSessions, audit };