const express = require("express");
const { rateLimit } = require("express-rate-limit");
const Referral = require("../models/Referral");
const Registration = require("../models/Registration");
const ShareImage = require("../models/ShareImage");
const Lead = require("../models/Lead");
const User = require("../models/User");
const { College, Program } = require("../models/Catalog");
const { publicReadLimiter, publicWriteLimiter } = require("../middleware/security");
const { resolveReferral, groupProgress, referralDefaults, slugFor, defaultShareMessage, withCompanyName } = require("../services/referralService");
const { referralUrlFor, absoluteAssetUrl } = require("../config/urls");
const { requireObjectIds, isEmail, normalizeMobile, cleanText, escapeRegex } = require("../utils/helpers");

const router = express.Router();
const websiteLeadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Too many submissions. Please try again later.", error: "RATE_LIMITED" },
});

router.post("/leads", websiteLeadLimiter, async (req, res, next) => {
  try {
    const { name, phone, email, college, year, program, website, ref } = req.body || {};

    if (website) return res.status(201).json({ success: true });

    const normalizedName = String(name || "").trim();
    const normalizedPhone = String(phone || "").trim();
    const normalizedEmail = String(email || "").trim().toLowerCase();
    const collegeName = String(college || "").trim();
    const yearOfStudy = String(year || "").trim();
    const course = String(program || "").trim();
    const validStudyYears = ["1st Year", "2nd Year", "3rd Year", "4th Year", "Graduate"];

    if (!normalizedName || normalizedName.length > 100) {
      return res.status(400).json({ success: false, message: "Please enter a valid name.", error: "VALIDATION_ERROR" });
    }
    if (!/^[6-9][0-9]{9}$/.test(normalizedPhone)) {
      return res.status(400).json({ success: false, message: "Please enter a valid 10-digit mobile number.", error: "VALIDATION_ERROR" });
    }
    if (normalizedEmail.length > 254 || !/^\S+@\S+\.\S+$/.test(normalizedEmail)) {
      return res.status(400).json({ success: false, message: "Please enter a valid email address.", error: "VALIDATION_ERROR" });
    }
    if (!collegeName || collegeName.length > 150 || !validStudyYears.includes(yearOfStudy) || !course || course.length > 150) {
      return res.status(400).json({ success: false, message: "Please complete all education details.", error: "VALIDATION_ERROR" });
    }

    // An unknown or switched-off code never blocks the student: the form is then saved as a normal website lead.
    const resolved = ref ? await resolveReferral(String(ref)) : null;
    const invite = resolved?.state === "ok" && resolved.group ? resolved : null;
    const ambassadorName = invite ? invite.group.ambassador?.name || invite.referral?.senderName || "" : "";

    const duplicate = await Lead.findOne({ $or: [{ phone: normalizedPhone }, { email: normalizedEmail }] });
    const alreadyRegistered = invite ? await Registration.exists({ $or: [{ mobile: normalizedPhone }, { email: normalizedEmail }] }) : false;
    if (duplicate && (!invite || alreadyRegistered)) {
      return res.status(409).json({ success: false, message: "A lead with this mobile number or email already exists.", error: "DUPLICATE_LEAD" });
    }

    const [collegeRecord, programRecord] = await Promise.all([
      College.findOne({ collegeName: new RegExp(`^${escapeRegex(collegeName)}$`, "i") }).select("_id"),
      Program.findOne({ programName: new RegExp(`^${escapeRegex(course)}$`, "i") }).select("_id"),
    ]);

    if (invite && !alreadyRegistered) {
      const { group, referral, code } = invite;
      await Registration.create({
        fullName: normalizedName, email: normalizedEmail, mobile: normalizedPhone,
        collegeName, course, programInterested: course, city: group.city || "",
        collegeId: referral?.collegeId || group.collegeId || null,
        programId: referral?.programId || group.programId || null,
        groupId: group._id,
        ambassadorId: referral?.ambassadorId || group.ambassadorId || null,
<<<<<<< HEAD
        yearOfStudy, referralCode: code, source: "Campus Ambassador Referral", status: "New",
=======
        referralCode: code, source: "Campus Ambassador Referral", status: "New",
>>>>>>> origin/main
      });
    }
    const attribution = invite ? { referralCode: invite.code, campusAmbassador: ambassadorName } : {};
    if (duplicate) { // already in the CRM: only fill in the ambassador, never overwrite recorded details
      if (!duplicate.referralCode) await Lead.updateOne({ _id: duplicate._id }, { $set: attribution });
      return res.status(201).json({ success: true, message: "Lead submitted successfully", data: { id: duplicate._id, ambassador: ambassadorName } });
    }

<<<<<<< HEAD
    // Give an ambassador lead to the sales executive who created the group, so it shows up in their list.
    const owner = invite?.group.createdBy ? await User.findOne({ _id: invite.group.createdBy, role: "sales_executive", isActive: true }).select("_id").lean() : null;

    const lead = await Lead.create({
      ...attribution,
      ...(owner ? { assignedTo: owner._id } : {}),
=======
    const lead = await Lead.create({
      ...attribution,
>>>>>>> origin/main
      ...(invite ? { createdBy: invite.group.createdBy } : {}),
      name: normalizedName,
      phone: normalizedPhone,
      email: normalizedEmail,
      college: collegeRecord?._id || undefined,
      collegeName,
      course,
      program: programRecord?._id || undefined,
      yearOfStudy,
      source: invite ? "Campus Ambassador" : "Website",
      status: "NEW",
    });

    res.status(201).json({ success: true, message: "Lead submitted successfully", data: { id: lead._id, ambassador: ambassadorName } });
  } catch (error) {
    next(error);
  }
});

/** Builds the public payload for an invitation page (also reused by the Open Graph route). */
async function buildPublicContext(resolved, req) {
  const { referral, group, code } = resolved;
  const defaults = group ? referralDefaults(group, { fullName: "Skylant Team" }) : {};
  const senderName = referral?.senderName || defaults.senderName || "Skylant Team";
  const program = group?.course || group?.program || "Program";
  const imagePath = referral?.shareImageUrl || defaults.shareImageUrl || "/posters/poster1.jpg";
  const message = withCompanyName(referral?.shareMessage) || defaults.shareMessage || defaultShareMessage({ senderName, program });
  const progress = await groupProgress(group, null);
  return {
    referralCode: code,
    slug: slugFor(senderName, code),
    referralUrl: referralUrlFor(code, senderName),
    sender: { name: senderName, role: referral?.senderRole || defaults.senderRole || "", photoUrl: absoluteAssetUrl(referral?.senderPhotoUrl, req) },
    message,
    imageUrl: absoluteAssetUrl(imagePath, req),
    group: group ? { id: group._id, groupName: group.groupName, collegeName: group.collegeName, city: group.city, state: group.state, program, batch: group.batch, mode: group.mode, status: group.status } : null,
    progress: { registrations: progress.registrations, target: progress.target, percent: progress.percent },
    // Kept for older clients of this endpoint. Contact details of the ambassador are intentionally NOT exposed publicly.
    ambassador: { fullName: senderName },
    college: group ? { collegeName: group.collegeName, city: group.city } : null,
    program: { programName: program },
    createdAt: referral?.createdAt || group?.createdAt,
  };
}

const STATE_RESPONSES = {
  not_found: [404, "This invitation link is invalid. Please check the link or ask your sender for a new one.", "INVALID_REFERRAL"],
  inactive: [410, "This invitation is no longer active.", "REFERRAL_INACTIVE"],
  expired: [410, "This invitation link has expired.", "REFERRAL_EXPIRED"],
};

router.get("/referrals/:slug", publicReadLimiter, async (req, res, next) => {
  try {
    const resolved = await resolveReferral(req.params.slug);
    if (resolved.state !== "ok") {
      const [status, message, error] = STATE_RESPONSES[resolved.state];
      return res.status(status).json({ success: false, message, error });
    }
    res.json({ success: true, data: await buildPublicContext(resolved, req) });
  } catch (error) { next(error); }
});

// Counts a page view. Fire-and-forget from the page; never fails the visitor.
router.post("/referrals/:slug/click", publicReadLimiter, async (req, res) => {
  try {
    const resolved = await resolveReferral(req.params.slug);
    if (resolved.state === "ok" && resolved.referral) await Referral.updateOne({ _id: resolved.referral._id }, { $inc: { clicks: 1 } });
  } catch (error) { console.error("click tracking failed", error.message); }
  res.json({ success: true });
});

router.get("/share-images/:id", publicReadLimiter, requireObjectIds("id"), async (req, res, next) => {
  try {
    const image = await ShareImage.findById(req.params.id); // not lean: we need a real Buffer
    if (!image) return res.status(404).json({ success: false, message: "Image not found", error: "NOT_FOUND" });
    res.set({ "Content-Type": image.contentType, "Content-Length": image.data.length, "Cache-Control": "public, max-age=31536000, immutable", "Cross-Origin-Resource-Policy": "cross-origin" });
    res.send(image.data);
  } catch (error) { next(error); }
});

router.post("/registrations", publicWriteLimiter, async (req, res, next) => {
  try {
    const body = req.body || {};
    if (body.website) return res.status(201).json({ success: true, message: "Registration submitted successfully" }); // honeypot field: bots fill it, people never see it

    const fail = (message) => res.status(400).json({ success: false, message, error: "VALIDATION_ERROR" });
    const fullName = cleanText(body.fullName, 100);
    const email = String(body.email || "").trim().toLowerCase();
    const mobile = normalizeMobile(body.mobile);
    const whatsappNumber = body.whatsappNumber ? normalizeMobile(body.whatsappNumber) : null;
    const graduationYear = body.graduationYear ? Number(body.graduationYear) : undefined;

    if (!body.referralCode) return fail("Referral code is required");
    if (fullName.length < 2) return fail("Please enter your full name");
    if (!mobile) return fail("Please enter a valid 10-digit mobile number");
    if (!isEmail(email)) return fail("Please enter a valid email address");
    if (body.whatsappNumber && !whatsappNumber) return fail("Please enter a valid 10-digit WhatsApp number");
    if (graduationYear !== undefined && (!Number.isInteger(graduationYear) || graduationYear < 2000 || graduationYear > 2100)) return fail("Please enter a valid graduation year");

    const resolved = await resolveReferral(body.referralCode);
    if (resolved.state !== "ok") {
      const [status, message, error] = STATE_RESPONSES[resolved.state];
      return res.status(status).json({ success: false, message, error });
    }
    const { group, referral, code } = resolved;
    if (!group) return res.status(404).json({ success: false, message: "The invited group could not be found", error: "GROUP_NOT_FOUND" });

    if (await Registration.exists({ $or: [{ mobile }, { email }] })) {
      return res.status(409).json({ success: false, message: "A registration already exists for this mobile number or email.", error: "DUPLICATE_REGISTRATION" });
    }

    const program = cleanText(body.programInterested, 150) || group.course || group.program || "";
    const registration = await Registration.create({
      fullName, email, mobile, whatsappNumber: whatsappNumber || undefined,
      collegeName: cleanText(body.collegeName, 150) || group.collegeName || "",
      collegeId: referral?.collegeId || group.collegeId || null,
      course: cleanText(body.course, 150) || group.course || "",
      graduationYear,
      programInterested: program,
      programId: referral?.programId || group.programId || null,
      groupId: group._id,
      ambassadorId: referral?.ambassadorId || group.ambassadorId || null,
      referralCode: code,
      source: "Campus Ambassador Referral",
      status: "New",
      notes: cleanText(body.message, 1000),
      message: cleanText(body.message, 1000),
      city: cleanText(body.city, 80) || group.city || "",
    });

    // ---- sync to the sales CRM: never overwrite what a sales executive already recorded ----
    try {
      const owner = group.createdBy ? await User.findOne({ _id: group.createdBy, role: "sales_executive", isActive: true }).select("_id").lean() : null;
      const existingLead = await Lead.findOne({ $or: [{ email }, { phone: mobile }] });
      const leadFields = {
        name: fullName, phone: mobile, email, whatsapp: whatsappNumber || undefined,
        collegeName: registration.collegeName, course: registration.course || registration.programInterested,
        graduationYear, city: registration.city, referralCode: code,
        campusAmbassador: referral?.senderName || group.ambassador?.name || "Campus Ambassador",
      };
      if (existingLead) {
        const fill = Object.fromEntries(Object.entries(leadFields).filter(([key, value]) => value !== undefined && value !== "" && !existingLead[key]));
        if (Object.keys(fill).length) await Lead.updateOne({ _id: existingLead._id }, { $set: fill });
      } else {
        await Lead.create({ ...leadFields, source: "Campus Ambassador", status: "NEW", assignedTo: owner?._id, createdBy: group.createdBy || undefined, notes: registration.message || `Registered via ${group.groupName}` });
      }
    } catch (syncError) {
      console.error("Lead sync failed for registration", registration._id.toString(), syncError.message); // the registration itself is already saved
    }

    const progress = await groupProgress(group, null);
    res.status(201).json({ success: true, message: "Registration submitted successfully", data: { id: registration._id, fullName: registration.fullName, groupName: group.groupName, progress: { registrations: progress.registrations, target: progress.target, percent: progress.percent } } });
  } catch (error) { next(error); }
});

module.exports = router;
module.exports.buildPublicContext = buildPublicContext;