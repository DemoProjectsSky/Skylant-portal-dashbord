const express = require("express");
const crypto = require("crypto");
const Group = require("../models/Group");
const Registration = require("../models/Registration");
const Referral = require("../models/Referral");
const User = require("../models/User");
const { authenticate, authorize } = require("../middleware/auth");
const { referralUrlFor } = require("../config/urls");
const { escapeRegex, requireObjectIds, isObjectId, cleanText, normalizeMobile, isEmail, httpError } = require("../utils/helpers");

const router = express.Router();
router.use(authenticate, authorize("admin", "manager", "sales_executive"));

const PROGRAMS = ["Training", "Internship", "Training + Internship"];
const MODES = ["Online", "Offline", "Hybrid"];
const STATUSES = ["Active", "Paused", "Completed", "Inactive"];
const isManagement = (user) => ["admin", "manager"].includes(user.role);
/** Sales executives only ever touch their own groups. */
const ownerScope = (user, extra = {}) => (isManagement(user) ? extra : { ...extra, createdBy: user._id });

const toGroupResponse = (group, registrations, students = []) => {
  const plain = group.toObject ? group.toObject() : group;
  return { ...plain, registrations, students, progress: plain.expectedStudents ? Math.min(Math.round((registrations / plain.expectedStudents) * 100), 100) : 0, referralLink: referralUrlFor(plain.referralCode, plain.ambassador?.name) };
};

/** Validates and cleans the writable group fields. `partial` allows PATCH with only some fields. */
function parseGroupBody(body, partial) {
  const out = {};
  const text = (key, max, required) => {
    if (body[key] === undefined) { if (required && !partial) throw httpError(400, `${key} is required`, "VALIDATION_ERROR"); return; }
    const value = cleanText(body[key], max);
    if (!value && required) throw httpError(400, `${key} cannot be empty`, "VALIDATION_ERROR");
    out[key] = value;
  };
  text("groupName", 120, true); text("collegeName", 150, true); text("course", 120, true); text("batch", 60, true);
  text("collegeLocation", 150); text("city", 80); text("state", 80); text("description", 1000); text("collegeCode", 30);
  if (body.program !== undefined || !partial) { if (!PROGRAMS.includes(body.program)) throw httpError(400, "Choose a valid program", "VALIDATION_ERROR"); out.program = body.program; }
  if (body.mode !== undefined || !partial) { if (!MODES.includes(body.mode)) throw httpError(400, "Choose Online, Offline or Hybrid", "VALIDATION_ERROR"); out.mode = body.mode; }
  if (body.status !== undefined) { if (!STATUSES.includes(body.status)) throw httpError(400, "Choose a valid status", "VALIDATION_ERROR"); out.status = body.status; }
  if (body.expectedStudents !== undefined || !partial) {
    const n = Number(body.expectedStudents);
    if (!Number.isInteger(n) || n < 1 || n > 100000) throw httpError(400, "Expected students must be a whole number of at least 1", "VALIDATION_ERROR");
    out.expectedStudents = n;
  }
  if (body.qualificationTarget !== undefined) {
    const n = Number(body.qualificationTarget);
    if (!Number.isInteger(n) || n < 1) throw httpError(400, "Qualification target must be at least 1", "VALIDATION_ERROR");
    out.qualificationTarget = n;
  }
  if (body.ambassador !== undefined || !partial) {
    const a = body.ambassador || {};
    const name = cleanText(a.name, 100);
    const mobile = normalizeMobile(a.mobile);
    const email = a.email ? String(a.email).trim().toLowerCase() : "";
    if (!name) throw httpError(400, "Ambassador name is required", "VALIDATION_ERROR");
    if (!mobile) throw httpError(400, "Enter a valid 10-digit ambassador mobile number", "VALIDATION_ERROR");
    if (email && !isEmail(email)) throw httpError(400, "Enter a valid ambassador email address", "VALIDATION_ERROR");
    out.ambassador = { name, mobile, email };
  }
  if (body.whatsappGroupLink !== undefined) {
    const link = String(body.whatsappGroupLink || "").trim();
    if (link && !/^https:\/\/[^\s]{4,300}$/i.test(link)) throw httpError(400, "WhatsApp group link must start with https://", "VALIDATION_ERROR");
    out.whatsappGroupLink = link;
  }
  for (const key of ["campaignStartDate", "campaignEndDate"]) {
    if (body[key] === undefined) continue;
    if (!body[key]) { out[key] = undefined; continue; }
    const date = new Date(body[key]);
    if (Number.isNaN(date.getTime())) throw httpError(400, "Enter valid campaign dates", "VALIDATION_ERROR");
    out[key] = date;
  }
  if (out.campaignStartDate && out.campaignEndDate && out.campaignEndDate < out.campaignStartDate) throw httpError(400, "Campaign end date cannot be before the start date", "VALIDATION_ERROR");
  return out;
}

const newGroupCode = () => `SKY-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;

router.get("/", async (req, res, next) => {
  try {
    const { search, salesMember, program, course, status, date } = req.query;
    const filter = ownerScope(req.user);
    if (salesMember && isManagement(req.user) && isObjectId(String(salesMember))) filter.createdBy = salesMember;
    if (program && program !== "All") filter.program = String(program);
    if (course && course !== "All") filter.course = String(course);
    if (status && status !== "All") filter.status = String(status);
    if (search) { const rx = new RegExp(escapeRegex(String(search).slice(0, 80)), "i"); filter.$or = [{ groupName: rx }, { collegeName: rx }, { "ambassador.name": rx }]; }
    const start = new Date(); start.setHours(0, 0, 0, 0);
    if (date === "This Week") start.setDate(start.getDate() - start.getDay());
    if (date === "This Month") start.setDate(1);
    if (["Today", "This Week", "This Month"].includes(date)) filter.createdAt = { $gte: start };
    const groups = await Group.find(filter).populate("createdBy", "fullName email").sort("-createdAt").limit(1000).lean();
<<<<<<< HEAD
    const counts = await Registration.aggregate([{ $match: { groupId: { $in: groups.map((group) => group._id) } } }, { $sort: { createdAt: -1 } }, { $group: { _id: "$groupId", count: { $sum: 1 }, students: { $push: { id: "$_id", name: "$fullName", email: "$email", mobile: "$mobile", collegeName: "$collegeName", program: { $ifNull: ["$programInterested", "$course"] }, yearOfStudy: "$yearOfStudy", graduationYear: "$graduationYear" } } } }]);
=======
    const counts = await Registration.aggregate([{ $match: { groupId: { $in: groups.map((group) => group._id) } } }, { $sort: { createdAt: -1 } }, { $group: { _id: "$groupId", count: { $sum: 1 }, students: { $push: "$fullName" } } }]);
>>>>>>> origin/main
    const countMap = new Map(counts.map((item) => [item._id.toString(), item.count]));
    const studentMap = new Map(counts.map((item) => [item._id.toString(), item.students.slice(0, 200)]));
    res.json({ success: true, data: groups.map((group) => toGroupResponse(group, countMap.get(group._id.toString()) || 0, studentMap.get(group._id.toString()))) });
  } catch (error) { next(error); }
});

router.get("/team-members", async (req, res, next) => {
  try {
    const filter = isManagement(req.user) ? { role: "sales_executive", isActive: true } : { _id: req.user._id };
    res.json({ success: true, data: await User.find(filter).select("_id fullName email").sort("fullName").lean() });
  } catch (error) { next(error); }
});

router.post("/", async (req, res, next) => {
  try {
    const data = parseGroupBody(req.body || {}, false);
    const group = await Group.create({
      ...data,
      createdBy: req.user._id,
      ambassadorId: req.user._id,
      referralCode: newGroupCode(),
      qualificationTarget: data.qualificationTarget || data.expectedStudents || 30,
    });
    const populated = await group.populate("createdBy", "fullName email");
    res.status(201).json({ success: true, message: "Group created successfully", data: toGroupResponse(populated, 0) });
  } catch (error) { next(error); }
});

router.patch("/:id", requireObjectIds("id"), async (req, res, next) => {
  try {
    const update = parseGroupBody(req.body || {}, true);
    if (!Object.keys(update).length) throw httpError(400, "No valid changes were provided", "VALIDATION_ERROR");
    const group = await Group.findOneAndUpdate(ownerScope(req.user, { _id: req.params.id }), { $set: update }, { new: true, runValidators: true }).populate("createdBy", "fullName email");
    if (!group) return res.status(404).json({ success: false, message: "Group not found", error: "GROUP_NOT_FOUND" });
    // Keep every invitation link's cached names in step with the group (they are shown on the public page).
    if (update.groupName || update.collegeName) await Referral.updateMany({ groupId: group._id }, { $set: { groupName: group.groupName, collegeName: group.collegeName } });
    const registrations = await Registration.countDocuments({ groupId: group._id });
    res.json({ success: true, message: "Group updated successfully", data: toGroupResponse(group, registrations) });
  } catch (error) { next(error); }
});

router.post("/:id/regenerate-link", requireObjectIds("id"), async (req, res, next) => {
  try {
    const group = await Group.findOneAndUpdate(ownerScope(req.user, { _id: req.params.id }), { referralCode: newGroupCode() }, { new: true }).populate("createdBy", "fullName email");
    if (!group) return res.status(404).json({ success: false, message: "Group not found", error: "GROUP_NOT_FOUND" });
    const registrations = await Registration.countDocuments({ groupId: group._id });
    res.json({ success: true, message: "Referral link regenerated", data: toGroupResponse(group, registrations) });
  } catch (error) { next(error); }
});

router.delete("/:id", requireObjectIds("id"), async (req, res, next) => {
  try {
    const group = await Group.findOneAndDelete(ownerScope(req.user, { _id: req.params.id }));
    if (!group) return res.status(404).json({ success: false, message: "Group not found", error: "GROUP_NOT_FOUND" });
    await Referral.updateMany({ groupId: group._id }, { $set: { status: "inactive" } }); // links of a deleted group stop accepting registrations
    res.json({ success: true, message: "Group deleted successfully" });
  } catch (error) { next(error); }
});

router.get("/:id/registrations", requireObjectIds("id"), async (req, res, next) => {
  try {
    if (!(await Group.exists(ownerScope(req.user, { _id: req.params.id })))) return res.status(404).json({ success: false, message: "Group not found", error: "GROUP_NOT_FOUND" });
    const data = await Registration.find({ groupId: req.params.id }).populate("ambassadorId", "fullName email").sort("-createdAt").limit(2000).lean();
    res.json({ success: true, data: data.map((item) => ({
      _id: item._id, fullName: item.fullName, name: item.fullName, email: item.email, phone: item.mobile, mobile: item.mobile,
      collegeName: item.collegeName, program: item.programInterested || item.course, ambassadorName: item.ambassadorId?.fullName || "",
<<<<<<< HEAD
      yearOfStudy: item.yearOfStudy, graduationYear: item.graduationYear, city: item.city, whatsapp: item.whatsappNumber, message: item.message,
=======
>>>>>>> origin/main
      referralCode: item.referralCode, status: item.status, createdAt: item.createdAt,
    })) });
  } catch (error) { next(error); }
});

module.exports = router;