const Referral = require("../models/Referral");
const Group = require("../models/Group");
const Registration = require("../models/Registration");
const { slugify } = require("../utils/helpers");

const INACTIVE_GROUP_STATUSES = ["Inactive", "Paused", "Completed"];
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I so codes survive being read aloud

/** Random 6-character code such as "AB12CD". */
function makeReferralCode(length = 6) {
  const bytes = require("crypto").randomBytes(length);
  return Array.from(bytes, (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join("");
}

/**
 * Turns whatever came after /r/ into possible referral codes.
 *   "rahul-sharma-AB12CD"        -> ["RAHUL-SHARMA-AB12CD", "AB12CD"]
 *   "AB12CD"                     -> ["AB12CD"]
 *   "rahul-SKY-D797F0DA" (legacy) -> [..., "SKY-D797F0DA", "D797F0DA"]
 * Because lookup uses the code only, an edited or missing name slug never breaks a link.
 */
function codeCandidates(param) {
  const upper = String(param || "").trim().toUpperCase().slice(0, 120);
  if (!upper) return [];
  const list = [upper];
  const legacy = upper.match(/SKY-[A-Z0-9]{8}$/);
  if (legacy) list.push(legacy[0]);
  const tail = upper.split("-").pop();
  if (tail && tail !== upper) list.push(tail);
  return [...new Set(list)];
}

/**
 * Finds the invitation behind a public link.
 * Returns { state: "ok" | "not_found" | "inactive" | "expired", referral, group, code }.
 * Works for new Referral documents AND for old plain group codes (SKY-XXXXXXXX).
 */
async function resolveReferral(param) {
  const candidates = codeCandidates(param);
  if (!candidates.length) return { state: "not_found" };

  const referral = await Referral.findOne({ referralCode: { $in: candidates } }).lean();
  if (referral) {
    const group = referral.groupId ? await Group.findById(referral.groupId).lean() : null;
    if (referral.status !== "active") return { state: "inactive", referral, group, code: referral.referralCode };
    if (referral.expiresAt && new Date(referral.expiresAt) < new Date()) return { state: "expired", referral, group, code: referral.referralCode };
    if (group && INACTIVE_GROUP_STATUSES.includes(group.status)) return { state: "inactive", referral, group, code: referral.referralCode };
    return { state: "ok", referral, group, code: referral.referralCode };
  }

  const group = await Group.findOne({ referralCode: { $in: candidates } }).lean();
  if (!group) return { state: "not_found" };
  if (INACTIVE_GROUP_STATUSES.includes(group.status)) return { state: "inactive", group, code: group.referralCode };
  return { state: "ok", group, code: group.referralCode };
}

/** Ready-made invitation text, used until the sender writes their own. */
function defaultShareMessage({ senderName, groupName, collegeName, program, course, batch }) {
  const internship = /internship/i.test(program || "");
  const perks = internship
    ? ["Live industry projects", "Expert mentor guidance", "Internship certificate", "Letter of recommendation", "Placement assistance"]
    : ["Live instructor-led classes", "Hands-on projects", "Course completion certificate", "Placement assistance"];
  return [
    `Hello ${collegeName ? `${collegeName} students` : "students"}! 👋`,
    "",
    `${senderName ? `${senderName} invites` : "You are invited"} you to join the ${program || "program"}${course ? ` in ${course}` : ""} with Skylant Tech Solutions Pvt Ltd${groupName ? ` (${groupName})` : ""}.`,
    "",
    ...perks.map((perk) => `✔ ${perk}`),
    batch ? `\nBatch: ${batch}` : "",
    "\nSeats are limited — register using the link below.",
  ].filter((line, index, all) => !(line === "" && all[index - 1] === "")).join("\n").trim();
}

/** Defaults for a brand-new invitation of `group`, created by `user`. */
function referralDefaults(group, user) {
  const senderName = group.ambassador?.name || user.fullName;
  return {
    senderName,
    senderRole: group.ambassador?.name ? "Campus Ambassador" : "Skylant Team",
    groupName: group.groupName,
    collegeName: group.collegeName,
    shareMessage: defaultShareMessage({ senderName, groupName: group.groupName, collegeName: group.collegeName, program: group.program, course: group.course, batch: group.batch }),
    shareImageUrl: "/posters/poster1.jpg",
  };
}

/** Registrations and target for the progress bar (counted for the whole group, across every link). */
async function groupProgress(group, referralCode) {
  if (!group) return { registrations: 0, target: 0, percent: 0, viaThisLink: 0 };
  const [registrations, viaThisLink] = await Promise.all([
    Registration.countDocuments({ groupId: group._id }),
    referralCode ? Registration.countDocuments({ referralCode }) : 0,
  ]);
  const target = group.qualificationTarget || group.expectedStudents || 30;
  return { registrations, target, percent: Math.min(100, Math.round((registrations / target) * 100)), viaThisLink };
}

const withCompanyName = (text) => String(text || "").replace(/Skylant Tech Solutions?(?! ?Pvt| ?s)/g, "Skylant Tech Solutions Pvt Ltd");

const slugFor = (name, code) => `${slugify(name) ? `${slugify(name)}-` : ""}${code}`;

module.exports = { withCompanyName, INACTIVE_GROUP_STATUSES, makeReferralCode, codeCandidates, resolveReferral, defaultShareMessage, referralDefaults, groupProgress, slugFor };