const jwt = require("jsonwebtoken");
const User = require("../models/User");

function signToken(user, sessionId) {
  return jwt.sign({ sub: user._id.toString(), role: user.role, sessionId, tv: user.tokenVersion || 0 }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || "7d" });
}

/**
 * Verifies a JWT and loads the active user. Shared by the REST middleware and the Socket.IO handshake.
 * Throws an error with status 401 (and code TOKEN_EXPIRED / INVALID_TOKEN / INVALID_SESSION) on failure.
 * The role always comes from the database, never from the token, so a role change or deactivation applies immediately.
 */
async function verifyToken(token) {
  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch (error) {
    const expired = error.name === "TokenExpiredError";
    throw Object.assign(new Error(expired ? "Your session has expired. Please sign in again." : "Invalid token"), { status: 401, code: expired ? "TOKEN_EXPIRED" : "INVALID_TOKEN" });
  }
  const user = await User.findById(payload.sub).select("-passwordHash");
  if (!user || !user.isActive) throw Object.assign(new Error("Session is invalid"), { status: 401, code: "INVALID_SESSION" });
  // Tokens issued before tokenVersion existed carry no "tv" and count as version 0, so existing sessions keep working until a revoke.
  if ((payload.tv || 0) !== (user.tokenVersion || 0)) throw Object.assign(new Error("Your session has been ended. Please sign in again."), { status: 401, code: "SESSION_REVOKED" });
  return { user, sessionId: payload.sessionId };
}

// A user holding a temporary password may only change it (or read their profile / sign out) until they have done so.
const PASSWORD_CHANGE_ALLOWED = new Set(["/api/auth/me", "/api/auth/logout", "/api/auth/change-password"]);

async function authenticate(req, res, next) {
  try {
    const header = req.headers.authorization;
    if (!header?.startsWith("Bearer ")) return res.status(401).json({ success: false, message: "Authentication required", error: "AUTH_REQUIRED" });
    const { user, sessionId } = await verifyToken(header.slice(7));
    if (user.mustChangePassword && !PASSWORD_CHANGE_ALLOWED.has(req.originalUrl.split("?")[0].replace(/\/+$/, ""))) {
      return res.status(403).json({ success: false, message: "You must change your temporary password before continuing", error: "PASSWORD_CHANGE_REQUIRED" });
    }
    req.user = user;
    req.sessionId = sessionId;
    next();
  } catch (error) {
    next(error);
  }
}

function authorize(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required", error: "AUTH_REQUIRED" });
    if (!roles.includes(req.user.role)) return res.status(403).json({ success: false, message: "You do not have permission for this action", error: "FORBIDDEN" });
    next();
  };
}

module.exports = { authenticate, authorize, signToken, verifyToken };
