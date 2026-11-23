const express = require("express");
const { College, Program, Batch, WhatsAppGroup, Campaign } = require("../models/Catalog");
const Student = require("../models/Student");
const Lead = require("../models/Lead");
const { authenticate, authorize } = require("../middleware/auth");
const { requireObjectIds } = require("../utils/helpers");

const router = express.Router();
router.use(authenticate);
const management = authorize("admin", "manager");
const staff = authorize("admin", "manager", "sales_executive");

/**
 * Generic CRUD for catalog-style resources.
 *  - readRoles   : who may list/read
 *  - writeRoles  : who may create
 *  - filterable  : the ONLY query-string fields accepted as filters (never pass req.query straight to Mongo)
 *  - writable    : the ONLY body fields accepted on create/update (blocks mass assignment of createdBy etc.)
 */
function crud(model, label, { readRoles = staff, createRoles = ["admin", "manager"], filterable = [], writable = [] } = {}) {
  const route = express.Router();
  const pickWritable = (body) => Object.fromEntries(Object.entries(body || {}).filter(([key]) => writable.includes(key)));

  route.get("/", readRoles, async (req, res, next) => {
    try {
      const filter = Object.fromEntries(filterable.filter((key) => typeof req.query[key] === "string" && req.query[key]).map((key) => [key, req.query[key]]));
      const limit = Math.min(Math.max(Number(req.query.limit) || 500, 1), 1000);
      const data = await model.find(filter).sort("-createdAt").limit(limit).lean();
      res.json({ success: true, data });
    } catch (error) { next(error); }
  });
  route.get("/:id", readRoles, requireObjectIds("id"), async (req, res, next) => {
    try {
      const data = await model.findById(req.params.id).lean();
      if (!data) return res.status(404).json({ success: false, message: `${label} not found`, error: "NOT_FOUND" });
      res.json({ success: true, data });
    } catch (error) { next(error); }
  });
  route.post("/", authorize(...createRoles), async (req, res, next) => {
    try {
      const data = await model.create({ ...pickWritable(req.body), createdBy: req.user._id });
      res.status(201).json({ success: true, message: `${label} created`, data });
    } catch (error) { next(error); }
  });
  route.patch("/:id", management, requireObjectIds("id"), async (req, res, next) => {
    try {
      const data = await model.findByIdAndUpdate(req.params.id, { $set: pickWritable(req.body) }, { new: true, runValidators: true });
      if (!data) return res.status(404).json({ success: false, message: `${label} not found`, error: "NOT_FOUND" });
      res.json({ success: true, message: `${label} updated`, data });
    } catch (error) { next(error); }
  });
  route.delete("/:id", management, requireObjectIds("id"), async (req, res, next) => {
    try {
      const data = await model.findByIdAndDelete(req.params.id);
      if (!data) return res.status(404).json({ success: false, message: `${label} not found`, error: "NOT_FOUND" });
      res.json({ success: true, message: `${label} deleted` });
    } catch (error) { next(error); }
  });
  return route;
}

// Single aggregate per collection (no per-college queries), lean read.
router.get("/colleges-overview", staff, async (req, res, next) => {
  try {
    const colleges = await College.find().sort("collegeName").lean();
    const collegeIds = colleges.map((college) => college._id);
    const [leadCounts, campaignCounts] = await Promise.all([
      Lead.aggregate([{ $match: { college: { $in: collegeIds } } }, { $group: { _id: "$college", count: { $sum: 1 } } }]),
      Campaign.aggregate([{ $match: { college: { $in: collegeIds } } }, { $group: { _id: "$college", count: { $sum: 1 } } }]),
    ]);
    const leadMap = new Map(leadCounts.map((item) => [item._id.toString(), item.count]));
    const campaignMap = new Map(campaignCounts.map((item) => [item._id.toString(), item.count]));
    res.json({ success: true, data: colleges.map((college) => ({
      id: college._id, collegeName: college.collegeName, city: college.city, status: college.status,
      totalLeads: leadMap.get(college._id.toString()) || 0, campaigns: campaignMap.get(college._id.toString()) || 0,
    })) });
  } catch (error) { next(error); }
});

const collegeFields = ["collegeName", "city", "address", "contactPerson", "contactNumber", "email", "website", "status", "notes"];
const programFields = ["programName", "description", "duration", "mode", "fees", "startDate", "endDate", "status"];
const batchFields = ["batchName", "program", "college", "startDate", "endDate", "classTiming", "mode", "trainer", "capacity", "status"];
const whatsappFields = ["groupName", "link", "college", "program", "batch", "mode", "schedule", "description", "status"];
const campaignFields = ["name", "college", "program", "batch", "posterUrl", "message", "referralCode", "whatsappGroup", "startDate", "endDate", "status"];
const studentFields = ["fullName", "email", "phone", "whatsapp", "college", "course", "branch", "passingYear", "city", "program", "batch", "group", "enrollmentId", "joiningDate", "trainingStatus", "paymentStatus", "assignedCounselor", "notes"];

router.use("/colleges", crud(College, "College", { createRoles: ["admin", "manager", "sales_executive"], filterable: ["status", "city"], writable: collegeFields }));
router.use("/programs", crud(Program, "Program", { filterable: ["status", "mode"], writable: programFields }));
router.use("/batches", crud(Batch, "Batch", { readRoles: management, filterable: ["status", "program", "college"], writable: batchFields }));
router.use("/whatsapp-groups", crud(WhatsAppGroup, "WhatsApp group", { readRoles: management, filterable: ["status", "college"], writable: whatsappFields }));
router.use("/campaigns", crud(Campaign, "Campaign", { readRoles: management, filterable: ["status", "college"], writable: campaignFields }));
router.use("/students", crud(Student, "Student", { readRoles: management, filterable: ["trainingStatus", "paymentStatus", "group"], writable: studentFields }));

module.exports = router;
