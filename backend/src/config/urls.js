// Central place for every URL the backend needs to know about.
// Nothing here is secret. Override via environment variables on Render.

const isProduction = process.env.NODE_ENV === "production";

const DEFAULT_PORTAL_URL = "https://skylant-portal-dashboard-1.onrender.com";
const LOCAL_ORIGINS = ["http://localhost:5173", "http://localhost:5174", "http://127.0.0.1:5173", "http://127.0.0.1:5174"];

// Turns "example.com/", "https://example.com/path" -> "https://example.com" (origin only).
function toOrigin(value) {
	const trimmed = String(value || "").trim();
	if (!trimmed) return null;
	try {
		return new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`).origin;
	} catch {
		console.warn(`Ignoring invalid URL in environment configuration: ${trimmed}`);
		return null;
	}
}

// Frontend (dashboard) base URL: used to build referral links like <portal>/r/<code>.
// Priority: PORTAL_URL -> first CLIENT_URL entry -> deployed default (production) / localhost (dev).
const portalBaseUrl =
	toOrigin(process.env.PORTAL_URL) ||
	toOrigin((process.env.CLIENT_URL || "").split(",")[0]) ||
	(isProduction ? DEFAULT_PORTAL_URL : LOCAL_ORIGINS[0]);

// Browser origins allowed by CORS.
// Production always allows the deployed frontend; localhost origins are only added outside production.
const configuredOrigins = (process.env.CLIENT_URL || "").split(",").map(toOrigin).filter(Boolean);
const allowedOrigins = [...new Set([
	...configuredOrigins,
	portalBaseUrl,
	...(isProduction ? [DEFAULT_PORTAL_URL] : LOCAL_ORIGINS),
])];

const { slugify } = require("../utils/helpers");

/**
 * Public invitation link: <portal>/r/<sender-name-slug>-<CODE>.
 * Without a sender name it falls back to the old plain /r/<CODE> form (still accepted by the API).
 */
const referralUrlFor = (code, senderName) => {
  const slug = slugify(senderName);
  return `${portalBaseUrl}/r/${slug ? `${slug}-` : ""}${code}`;
};

/** Origin of this API as seen by the client (API_URL wins; otherwise derived from the request). */
function apiBaseUrl(req) {
  const configured = toOrigin(process.env.API_URL);
  if (configured) return configured;
  return req ? `${req.protocol}://${req.get("host")}` : "";
}

/** Turns a stored image path into an absolute URL that WhatsApp/Telegram crawlers can fetch. */
function absoluteAssetUrl(value, req) {
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith("/api/")) return `${apiBaseUrl(req)}${value}`;
  if (value.startsWith("/")) return `${portalBaseUrl}${value}`;
  return null;
}

module.exports = { portalBaseUrl, allowedOrigins, referralUrlFor, apiBaseUrl, absoluteAssetUrl, toOrigin };