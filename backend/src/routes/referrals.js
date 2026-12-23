const express = require("express");
const multer = require("multer");
const Referral = require("../models/Referral");
const Group = require("../models/Group");
const Registration = require("../models/Registration");
const ShareImage = require("../models/ShareImage");
const { authenticate, authorize } = require("../middleware/auth");
const { uploadLimiter } = require("../middleware/security");
const { requireObjectIds, isObjectId, cleanText, httpError } = require("../utils/helpers");
const { referralUrlFor, absoluteAssetUrl } = require("../config/urls");
const { makeReferralCode, referralDefaults, groupProgress, slugFor, withCompanyName } = require("../services/referralService");

const router = express.Router();
router.use(authenticate, authorize("admin", "manager", "sales_executive"));

const isManagement = (user) => ["admin", "manager"].includes(user.role);

/** Sales executives only work with groups they created; admin/manager see everything. */
async function loadGroupFor(user, groupId) {
  if (!isObjectId(String(groupId))) throw httpError(400, "A valid group is required", "VALIDATION_ERROR");
  const group = await Group.findOne(isManagement(user) ? { _id: groupId } : { _id: groupId, createdBy: user._id }).lean();
  if (!group) throw httpError(404, "Group not found", "GROUP_NOT_FOUND");
  return group;
}

/** Only our own uploaded-image path, a bundled poster, or an https URL may be used as an image. */
function safeImageUrl(value) {
  const url = String(value || "").trim();
  if (!url) return "";
  if (/^\/api\/public\/share-images\/[0-9a-f]{24}$/i.test(url)) return url;
  if (/^\/posters\/[\w.-]+\.(?:jpe?g|png|webp)$/i.test(url)) return url;
  if (/^https:\/\/[^\s<>"']{4,480}$/i.test(url)) return url;
  throw httpError(400, "Image must be an uploaded image, a bundled poster or an https link", "VALIDATION_ERROR");
}

function serialize(referral, req, extras = {}) {
  return {
    _id: referral._id,
    id: referral._id,
    referralCode: referral.referralCode,
    referralUrl: referralUrlFor(referral.referralCode, referral.senderName),
    slug: slugFor(referral.senderName, referral.referralCode),
    status: referral.status,
    groupId: referral.groupId,
    senderName: referral.senderName || "",
    senderRole: referral.senderRole || "",
    senderPhotoUrl: referral.senderPhotoUrl || "",
    senderPhotoAbsoluteUrl: absoluteAssetUrl(referral.senderPhotoUrl, req),
    groupName: referral.groupName || "",
    collegeName: referral.collegeName || "",
    shareMessage: withCompanyName(referral.shareMessage),
    shareImageUrl: referral.shareImageUrl || "",
    shareImageAbsoluteUrl: absoluteAssetUrl(referral.shareImageUrl, req),
    clicks: referral.clicks || 0,
    expiresAt: referral.expiresAt || null,
    createdAt: referral.createdAt,
    ...extras,
  };
}

/** Editable fields from the share panel, validated and cleaned. */
function editableFields(body) {
  const out = {};
  if (body.senderName !== undefined) { out.senderName = cleanText(body.senderName, 80); if (!out.senderName) throw httpError(400, "Sender name is required", "VALIDATION_ERROR"); }
  if (body.senderRole !== undefined) out.senderRole = cleanText(body.senderRole, 60);
  if (body.shareMessage !== undefined) out.shareMessage = cleanText(body.shareMessage, 1500);
  if (body.senderPhotoUrl !== undefined) out.senderPhotoUrl = safeImageUrl(body.senderPhotoUrl);
  if (body.shareImageUrl !== undefined) out.shareImageUrl = safeImageUrl(body.shareImageUrl);
  if (body.status !== undefined) {
    if (!["active", "inactive"].includes(body.status)) throw httpError(400, "Status must be active or inactive", "VALIDATION_ERROR");
    out.status = body.status;
  }
  if (body.expiresAt !== undefined) {
    if (body.expiresAt === null || body.expiresAt === "") out.expiresAt = null;
    else { const date = new Date(body.expiresAt); if (Number.isNaN(date.getTime())) throw httpError(400, "Enter a valid expiry date", "VALIDATION_ERROR"); out.expiresAt = date; }
  }
  return out;
}

async function createReferral(group, user, overrides = {}) {
  const defaults = referralDefaults(group, user);
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      return await Referral.create({
        ...defaults,
        ...overrides,
        referralCode: makeReferralCode(),
        groupId: group._id,
        ambassadorId: group.ambassadorId || user._id,
        collegeId: group.collegeId || null,
        programId: group.programId || null,
        createdBy: user._id,
        status: "active",
      });
    } catch (error) {
      if (error.code !== 11000 || attempt === 7) throw error; // retry only on a code collision
    }
  }
  return null;
}

// ---- image upload (poster or sender photo) ----
const imageUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1 } });
/** Checks the real file signature, not just the name the browser claims. */
function detectImageType(buffer) {
  if (buffer.length > 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (buffer.length > 12 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return null;
}

router.post("/images", uploadLimiter, imageUpload.single("image"), async (req, res, next) => {
  try {
    if (!req.file) throw httpError(400, "Choose an image to upload (PNG, JPG or WebP, up to 2 MB)", "VALIDATION_ERROR");
    const contentType = detectImageType(req.file.buffer);
    if (!contentType) throw httpError(400, "Only PNG, JPG or WebP images are allowed", "UNSUPPORTED_FILE");
    const image = await ShareImage.create({ data: req.file.buffer, contentType, size: req.file.size, createdBy: req.user._id });
    const url = `/api/public/share-images/${image._id}`;
    res.status(201).json({ success: true, data: { url, absoluteUrl: absoluteAssetUrl(url, req) } });
  } catch (error) { next(error); }
});

// ---- list (one aggregate for counts, no N+1) ----
router.get("/", async (req, res, next) => {
  try {
    const filter = isManagement(req.user) ? {} : { createdBy: req.user._id };
    if (isObjectId(String(req.query.groupId || ""))) filter.groupId = req.query.groupId;
    const referrals = await Referral.find(filter).sort("-createdAt").limit(500).lean();
    const counts = await Registration.aggregate([
      { $match: { referralCode: { $in: referrals.map((item) => item.referralCode) } } },
      { $group: { _id: "$referralCode", count: { $sum: 1 } } },
    ]);
    const countMap = new Map(counts.map((item) => [item._id, item.count]));
    res.json({ success: true, data: referrals.map((item) => serialize(item, req, { registrations: countMap.get(item.referralCode) || 0 })) });
  } catch (error) { next(error); }
});

// ---- "give me the share link for this group": returns the caller's latest link or creates one with defaults ----
router.post("/for-group/:groupId", requireObjectIds("groupId"), async (req, res, next) => {
  try {
    const group = await loadGroupFor(req.user, req.params.groupId);
    let referral = await Referral.findOne({ groupId: group._id, createdBy: req.user._id, status: "active" }).sort("-createdAt").lean();
    const created = !referral;
    if (!referral) referral = (await createReferral(group, req.user)).toObject();
    res.status(created ? 201 : 200).json({ success: true, message: created ? "Referral link generated" : "Referral link ready", data: serialize(referral, req, { progress: await groupProgress(group, referral.referralCode) }) });
  } catch (error) { next(error); }
});

// ---- always create a brand-new link (e.g. a second sender for the same group) ----
router.post("/", async (req, res, next) => {
  try {
    const group = await loadGroupFor(req.user, req.body?.groupId);
    const referral = await createReferral(group, req.user, editableFields(req.body || {}));
    res.status(201).json({ success: true, message: "Referral link generated", data: serialize(referral.toObject(), req, { progress: await groupProgress(group, referral.referralCode) }) });
  } catch (error) { next(error); }
});

router.get("/:code/progress", async (req, res, next) => {
  try {
    const referral = await Referral.findOne({ referralCode: String(req.params.code).trim().toUpperCase() }).lean();
    if (!referral) return res.status(404).json({ success: false, message: "Referral code not found", error: "REFERRAL_NOT_FOUND" });
    const group = await loadGroupFor(req.user, referral.groupId);
    const progress = await groupProgress(group, referral.referralCode);
    res.json({ success: true, data: { referralCode: referral.referralCode, registrations: progress.registrations, target: progress.target, progress: progress.percent, viaThisLink: progress.viaThisLink, groupName: group.groupName, collegeName: group.collegeName } });
  } catch (error) { next(error); }
});

router.get("/:code", async (req, res, next) => {
  try {
    const referral = await Referral.findOne({ referralCode: String(req.params.code).trim().toUpperCase() }).lean();
    if (!referral) return res.status(404).json({ success: false, message: "Referral code not found", error: "REFERRAL_NOT_FOUND" });
    const group = await loadGroupFor(req.user, referral.groupId);
    res.json({ success: true, data: serialize(referral, req, { progress: await groupProgress(group, referral.referralCode) }) });
  } catch (error) { next(error); }
});

router.patch("/:id", requireObjectIds("id"), async (req, res, next) => {
  try {
    const existing = await Referral.findById(req.params.id).lean();
    if (!existing) throw httpError(404, "Referral not found", "REFERRAL_NOT_FOUND");
    if (!isManagement(req.user) && String(existing.createdBy) !== String(req.user._id)) throw httpError(404, "Referral not found", "REFERRAL_NOT_FOUND");
    const referral = await Referral.findByIdAndUpdate(existing._id, { $set: editableFields(req.body || {}) }, { new: true, runValidators: true }).lean();
    res.json({ success: true, message: "Referral updated", data: serialize(referral, req) });
  } catch (error) { next(error); }
});

router.delete("/:id", requireObjectIds("id"), async (req, res, next) => {
  try {
    const existing = await Referral.findById(req.params.id).lean();
    if (!existing || (!isManagement(req.user) && String(existing.createdBy) !== String(req.user._id))) throw httpError(404, "Referral not found", "REFERRAL_NOT_FOUND");
    // A link that already brought registrations is only switched off so history and counts stay correct.
    if (await Registration.exists({ referralCode: existing.referralCode })) {
      await Referral.updateOne({ _id: existing._id }, { $set: { status: "inactive" } });
      return res.json({ success: true, message: "Link deactivated (it already has registrations)" });
    }
    await Referral.deleteOne({ _id: existing._id });
    res.json({ success: true, message: "Referral link deleted" });
  } catch (error) { next(error); }
});

module.exports = router;