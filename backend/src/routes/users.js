const express = require("express");
const User = require("../models/User");
const { authenticate, authorize } = require("../middleware/auth");
const { requireObjectIds } = require("../utils/helpers");
const accounts = require("../services/accounts");

const router = express.Router();
router.use(authenticate, authorize("admin", "manager"));

const FIELDS = "fullName email phone role isActive createdAt";
const adminOnly = authorize("admin");

// Read access is unchanged: dashboards need the team list (lead assignment, Sales Team table, workspace).
router.get("/", async (req, res, next) => {
  try { res.json({ success: true, data: await User.find().select(FIELDS).sort("fullName").lean() }); } catch (error) { next(error); }
});

// Writes are administrator-only. Only an admin may create or change login accounts (see also /api/admin/users).
router.post("/", adminOnly, async (req, res, next) => {
  try {
    const { user, temporaryPassword } = await accounts.createAccount(req, req.body || {});
    res.status(201).json({ success: true, data: { id: user._id, fullName: user.fullName, email: user.email, role: user.role, isActive: user.isActive, ...(temporaryPassword ? { temporaryPassword } : {}) } });
  } catch (error) { next(error); }
});

router.patch("/:id", adminOnly, requireObjectIds("id"), async (req, res, next) => {
  try {
    const target = await User.findById(req.params.id).select(accounts.SAFE_FIELDS);
    const body = req.body || {};
    const profileKeys = ["fullName", "email", "phone", "role"].filter((key) => body[key] !== undefined);
    if (profileKeys.length) await accounts.updateAccount(req, target, body);
    if (typeof body.isActive === "boolean") await accounts.setActive(req, target, body.isActive);
    if (body.password !== undefined) await accounts.resetPassword(req, target, { password: body.password });
    if (!profileKeys.length && typeof body.isActive !== "boolean" && body.password === undefined) return res.status(400).json({ success: false, message: "No valid changes were provided", error: "VALIDATION_ERROR" });
    res.json({ success: true, data: await User.findById(target._id).select(FIELDS).lean() });
  } catch (error) { next(error); }
});

router.delete("/:id", adminOnly, requireObjectIds("id"), async (req, res, next) => {
  try {
    await accounts.setActive(req, await User.findById(req.params.id).select(accounts.SAFE_FIELDS), false);
    res.json({ success: true, message: "User deactivated" });
  } catch (error) { next(error); }
});

module.exports = router;
