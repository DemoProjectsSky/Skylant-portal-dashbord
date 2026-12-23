const { rateLimit, ipKeyGenerator } = require("express-rate-limit");

/**
 * Removes Mongo operator keys ("$where", "$ne" ...) and dotted keys from request bodies so
 * a client can never smuggle a query operator into a Mongoose call (NoSQL injection).
 */
function stripOperators(value, depth = 0) {
  if (depth > 8 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((item) => stripOperators(item, depth + 1));
  const clean = {};
  for (const [key, inner] of Object.entries(value)) {
    if (key.startsWith("$") || key.includes(".")) continue;
    clean[key] = stripOperators(inner, depth + 1);
  }
  return clean;
}

function sanitizeInput(req, res, next) {
  if (req.body && typeof req.body === "object") req.body = stripOperators(req.body);
  // Express 5 parses the query with the "simple" parser, so values are always strings; still reject operator-looking keys.
  for (const key of Object.keys(req.query || {})) {
    if (key.startsWith("$")) return res.status(400).json({ success: false, message: "Invalid query parameter", error: "INVALID_QUERY" });
  }
  next();
}

const limiter = (windowMinutes, limit, message) =>
  rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: message || "Too many requests. Please slow down and try again shortly.", error: "RATE_LIMITED" },
  });

module.exports = {
  sanitizeInput,
  stripOperators,
  apiLimiter: limiter(1, Number(process.env.API_RATE_LIMIT) || 600), // per IP per minute; several staff may share one office IP
  // Only failed logins count, so normal users are never locked out by their own successful sign-ins.
  loginLimiter: rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false, message: { success: false, message: "Too many sign-in attempts. Try again in 15 minutes.", error: "RATE_LIMITED" } }),
  // Second brake, per email + IP: guessing one account's password is capped even when the attacker rotates nothing but the password.
  loginEmailLimiter: rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => `${ipKeyGenerator(req.ip)}|${typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase().slice(0, 254) : ""}`, message: { success: false, message: "Too many sign-in attempts for this account. Try again in 15 minutes.", error: "RATE_LIMITED" } }),
  authLimiter: limiter(15, 100),
  publicReadLimiter: limiter(1, 120),
  publicWriteLimiter: limiter(15, Number(process.env.PUBLIC_WRITE_RATE_LIMIT) || 30, "Too many submissions from this network. Please try again later."),
  uploadLimiter: limiter(15, 40, "Too many uploads. Please try again later."),
};
