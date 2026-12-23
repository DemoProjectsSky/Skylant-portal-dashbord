const { Server } = require("socket.io");
const User = require("../models/User");
const { verifyToken } = require("../middleware/auth");
const { canChat } = require("./chatPolicy");
const presence = require("./presence");
const { allowedOrigins } = require("../config/urls");

const roleCache = new Map(); // userId -> { role, at }  (so typing events do not hit the database every keystroke)
async function roleOf(userId) {
  const cached = roleCache.get(userId);
  if (cached && Date.now() - cached.at < 60_000) return cached.role;
  const user = await User.findOne({ _id: userId, isActive: true }).select("role").lean();
  const role = user?.role || null;
  roleCache.set(userId, { role, at: Date.now() });
  return role;
}

/**
 * Real-time layer. Rooms: one per user ("user:<id>"), so every open tab of a person receives their events.
 * Events out : message:new, message:read, conversation:read, typing, presence, presence:list
 * Events in  : typing {to, isTyping}
 * The browser falls back to polling when the socket is not connected (e.g. a proxy blocks WebSockets).
 */
function attachSocket(httpServer, app) {
  const io = new Server(httpServer, {
    cors: { origin: allowedOrigins, credentials: true },
    pingInterval: 25_000,
    pingTimeout: 20_000,
    maxHttpBufferSize: 1e5, // sockets only carry tiny events; files go through REST
  });
  app.set("io", io);

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (typeof token !== "string" || !token) return next(new Error("AUTH_REQUIRED"));
      const { user } = await verifyToken(token);
      if (user.mustChangePassword) return next(new Error("PASSWORD_CHANGE_REQUIRED"));
      socket.data.user = { id: String(user._id), role: user.role, name: user.fullName };
      next();
    } catch (error) {
      next(new Error(error.code || "AUTH_FAILED"));
    }
  });

  io.on("connection", (socket) => {
    const { id, role } = socket.data.user;
    socket.join(`user:${id}`);
    if (presence.connect(id, socket.id)) io.emit("presence", { userId: id, online: true });
    socket.emit("presence:list", presence.onlineIds());

    socket.on("typing", async (payload) => {
      try {
        const to = String(payload?.to || "");
        if (!/^[0-9a-fA-F]{24}$/.test(to) || to === id) return;
        const peerRole = await roleOf(to);
        if (!peerRole || !canChat(role, peerRole)) return;
        io.to(`user:${to}`).emit("typing", { from: id, isTyping: Boolean(payload?.isTyping) });
      } catch (error) { console.error("typing relay failed", error.message); }
    });

    socket.on("disconnect", () => {
      if (presence.disconnect(id, socket.id)) io.emit("presence", { userId: id, online: false });
    });
  });

  return io;
}

module.exports = { attachSocket };
