// Admin Account Management API. EVERY route here is admin-only (401 without a token, 403 for any other role).
const express = require("express");
const User = require("../models/User");
const ActivityLog = require("../models/ActivityLog");
const { authenticate, authorize } = require("../middleware/auth");
const { authLimiter } = require("../middleware/security");
const { requireObjectIds, escapeRegex, httpError } = require("../utils/helpers");
const accounts = require("../services/accounts");

const router = express.Router();
router.use(authenticate, authorize("admin"));

const ROLES = ["admin", ...accounts.MANAGED_ROLES];

router.get("/", async (req, res, next) => {
  try {
    const filter = {};
    const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 100) : "";
    if (search) { const rx = new RegExp(escapeRegex(search), "i"); filter.$or = [{ fullName: rx }, { email: rx }, { phone: rx }, { domain: rx }]; }
    if (typeof req.query.role === "string" && req.query.role) { if (!ROLES.includes(req.query.role)) throw httpError(400, "Unknown role filter", "VALIDATION_ERROR"); filter.role = req.query.role; }
    if (req.query.status === "active") filter.isActive = true;
    else if (req.query.status === "inactive") filter.isActive = false;
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const [rows, total] = await Promise.all([
      User.find(filter).select(accounts.SAFE_FIELDS).sort({ fullName: 1 }).skip((page - 1) * limit).limit(limit).lean(),
      User.countDocuments(filter),
    ]);
    res.json({ success: true, data: { users: rows.map(accounts.serialize), total, page, pages: Math.max(Math.ceil(total / limit), 1) } });
  } catch (error) { next(error); }
});

router.get("/audit-log", async (req, res, next) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 200);
    const rows = await ActivityLog.find({ module: "accounts" }).populate("user", "fullName email").sort({ createdAt: -1 }).limit(limit).lean();
    res.json({ success: true, data: rows.map((row) => ({ id: String(row._id), action: row.action, actor: row.user?.fullName || row.user?.email || "-", target: row.details?.targetEmail || "-", targetRole: row.details?.targetRole || "-", details: row.details?.changedFields?.join(", ") || "", createdAt: row.createdAt })) });
  } catch (error) { next(error); }
});

router.post("/", authLimiter, async (req, res, next) => {
  try {
    const { user, temporaryPassword } = await accounts.createAccount(req, req.body || {});
    res.status(201).json({ success: true, message: "Account created", data: { user: accounts.serialize(user), temporaryPassword } });
  } catch (error) { next(error); }
});

router.patch("/:id", requireObjectIds("id"), async (req, res, next) => {
  try {
    const target = await User.findById(req.params.id).select(accounts.SAFE_FIELDS);
    const user = await accounts.updateAccount(req, target, req.body || {});
    res.json({ success: true, message: "Account updated", data: { user: accounts.serialize(user) } });
  } catch (error) { next(error); }
});

router.post("/:id/deactivate", requireObjectIds("id"), async (req, res, next) => {
  try {
    const user = await accounts.setActive(req, await User.findById(req.params.id).select(accounts.SAFE_FIELDS), false);
    res.json({ success: true, message: "Account deactivated and signed out everywhere", data: { user: accounts.serialize(user) } });
  } catch (error) { next(error); }
});

router.post("/:id/activate", requireObjectIds("id"), async (req, res, next) => {
  try {
    const user = await accounts.setActive(req, await User.findById(req.params.id).select(accounts.SAFE_FIELDS), true);
    res.json({ success: true, message: "Account activated", data: { user: accounts.serialize(user) } });
  } catch (error) { next(error); }
});

router.post("/:id/reset-password", authLimiter, requireObjectIds("id"), async (req, res, next) => {
  try {
    const { user, temporaryPassword } = await accounts.resetPassword(req, await User.findById(req.params.id).select(accounts.SAFE_FIELDS), req.body || {});
    res.json({ success: true, message: "Password reset. The user must choose a new password at next sign-in.", data: { user: accounts.serialize(user), temporaryPassword } });
  } catch (error) { next(error); }
});

module.exports = router;
