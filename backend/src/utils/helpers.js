// Small, dependency-free helpers shared by routes. Keep this file free of side effects.

const OBJECT_ID = /^[0-9a-fA-F]{24}$/;

/** True when the value is a 24-char hex Mongo ObjectId string. */
const isObjectId = (value) => typeof value === "string" && OBJECT_ID.test(value);

/** Escapes user text so it is safe inside `new RegExp(...)` (prevents regex injection / ReDoS). */
const escapeRegex = (value) => String(value ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Returns a new object that only has the listed keys (mass-assignment protection). */
function pick(source, keys) {
  const out = {};
  for (const key of keys) if (source && Object.hasOwn(source, key) && source[key] !== undefined) out[key] = source[key];
  return out;
}

/** Lower-case, URL-safe slug: "Rahul Sharma!" -> "rahul-sharma". */
const slugify = (value, max = 40) =>
  String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max)
    .replace(/-+$/g, "");

/** Removes HTML tags and control characters from free text and trims it. */
const cleanText = (value, max = 500) =>
  String(value ?? "")
    .replace(/<[^>]*>/g, "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, max);

/** Escapes text for safe placement inside HTML (used by the Open Graph page). */
const escapeHtml = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const isEmail = (value) => typeof value === "string" && value.length <= 254 && EMAIL.test(value);

/**
 * Normalises an Indian mobile number to 10 digits (drops +91 / 91 / 0 prefixes, spaces, dashes).
 * Returns null when the result is not a valid 10-digit mobile that starts with 6-9.
 */
function normalizeMobile(value) {
  let digits = String(value ?? "").replace(/[^\d]/g, "");
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

/** Builds a standard error that the central error handler turns into a JSON response. */
const httpError = (status, message, code = "ERROR") => Object.assign(new Error(message), { status, code });

/** Express middleware factory: 400 when any named route param is not a valid ObjectId. */
const requireObjectIds = (...names) => (req, res, next) => {
  for (const name of names) {
    if (!isObjectId(String(req.params[name]))) return res.status(400).json({ success: false, message: `Invalid ${name}`, error: "INVALID_ID" });
  }
  next();
};

module.exports = { isObjectId, escapeRegex, pick, slugify, cleanText, escapeHtml, isEmail, normalizeMobile, httpError, requireObjectIds };
