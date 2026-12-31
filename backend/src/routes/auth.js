const express = require("express");
const bcrypt = require("bcryptjs");
const User = require("../models/User");
const AttendanceSession = require("../models/AttendanceSession");
const { authenticate, signToken } = require("../middleware/auth");
const { loginLimiter, loginEmailLimiter, authLimiter } = require("../middleware/security");
const { isEmail, cleanText } = require("../utils/helpers");

const router = express.Router();
const publicUser = (user) => ({ id: user._id, full_name: user.fullName, email: user.email, phone: user.phone, photo_url: user.photoUrl || "", role: user.role, domain: user.domain || "", is_active: user.isActive, must_change_password: Boolean(user.mustChangePassword) });
const fail = (res, status, message, error = "VALIDATION_ERROR") => res.status(status).json({ success: false, message, error });

async function startSession(user, req) {
  const session = await AttendanceSession.create({ user: user._id, loginAt: new Date(), loginIp: req.ip, userAgent: req.get("user-agent") });
  return signToken(user, session._id.toString());
}

// There is deliberately NO public registration route. Employee accounts are created by an administrator
// (POST /api/admin/users), and the very first administrator is created by the start-up bootstrap in server.js.

// One login for everyone. The role is never taken from the request: it comes from the verified account in MongoDB.
router.post("/login", loginLimiter, loginEmailLimiter, async (req, res, next) => {
  try {
    const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const password = typeof req.body.password === "string" ? req.body.password : "";
    const user = email ? await User.findOne({ email }).select("+passwordHash") : null;
    // Always run bcrypt so response time does not reveal whether the email exists.
    const hash = user?.passwordHash || "$2b$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidinv";
    const passwordOk = await bcrypt.compare(password, hash).catch(() => false);
    if (!user || !passwordOk) return fail(res, 401, "Invalid email or password", "INVALID_CREDENTIALS");
    // Only someone who proved the password learns the account is switched off.
    if (!user.isActive) return fail(res, 403, "Your account has been deactivated. Please contact your administrator.", "ACCOUNT_DEACTIVATED");
    res.json({ success: true, message: "Login successful", data: { token: await startSession(user, req), user: publicUser(user) } });
  } catch (error) { next(error); }
});

router.get("/me", authenticate, (req, res) => res.json({ success: true, data: { user: publicUser(req.user) } }));

// A user may update only their own name, email and phone. The role can never be changed here.
router.patch("/me", authenticate, async (req, res, next) => {
  try {
    const updates = {};
    if (req.body.fullName !== undefined) {
      const fullName = cleanText(req.body.fullName, 100);
      if (!fullName) return fail(res, 400, "Full name is required");
      updates.fullName = fullName;
    }
    if (req.body.email !== undefined) {
      const email = String(req.body.email).trim().toLowerCase();
      if (!isEmail(email)) return fail(res, 400, "Enter a valid email address");
      if (await User.exists({ email, _id: { $ne: req.user._id } })) return fail(res, 409, "Email is already in use", "EMAIL_EXISTS");
      updates.email = email;
    }
    if (req.body.phone !== undefined) updates.phone = cleanText(req.body.phone, 20);
    if (!Object.keys(updates).length) return fail(res, 400, "No profile changes were provided");
    const user = await User.findByIdAndUpdate(req.user._id, { $set: updates }, { new: true, runValidators: true });
    res.json({ success: true, message: "Profile updated", data: publicUser(user) });
  } catch (error) { next(error); }
});

router.post("/logout", authenticate, async (req, res, next) => {
  try {
    if (req.sessionId) await AttendanceSession.findOneAndUpdate({ _id: req.sessionId, user: req.user._id, logoutAt: { $exists: false } }, { logoutAt: new Date(), logoutIp: req.ip });
    res.json({ success: true, message: "Logout recorded" });
  } catch (error) { next(error); }
});

router.post("/change-password", authLimiter, authenticate, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (typeof newPassword !== "string" || newPassword.length < 8 || newPassword.length > 128) return fail(res, 400, "New password must be 8 to 128 characters");
    const user = await User.findById(req.user._id).select("+passwordHash");
    if (!(await bcrypt.compare(typeof currentPassword === "string" ? currentPassword : "", user.passwordHash))) return fail(res, 401, "Current password is incorrect", "INVALID_PASSWORD");
    if (newPassword === currentPassword) return fail(res, 400, "Choose a password different from the current one", "PASSWORD_REUSED");
    const wasTemporary = Boolean(user.mustChangePassword);
    user.passwordHash = await bcrypt.hash(newPassword, 12);
    user.passwordChangedAt = new Date();
    user.mustChangePassword = false;
    // Finishing a forced change ends every other session that may have used the temporary password and hands back a fresh token for this one.
    // (A voluntary change from Settings keeps the current session as it always did.)
    if (wasTemporary) user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();
    res.json({ success: true, message: "Password changed", data: wasTemporary ? { token: signToken(user, req.sessionId), user: publicUser(user) } : undefined });
  } catch (error) { next(error); }
});

module.exports = router;