const express = require("express");
const multer = require("multer");
const User = require("../models/User");
const Message = require("../models/Message");
const ChatFile = require("../models/ChatFile");
const Notification = require("../models/Notification");
const { authenticate, authorize } = require("../middleware/auth");
const { uploadLimiter } = require("../middleware/security");
const { requireObjectIds, httpError, cleanText } = require("../utils/helpers");
const { CHAT_ROLES, peerRolesFor, canChat, conversationIdFor } = require("../services/chatPolicy");
const presence = require("../services/presence");

const router = express.Router();
router.use(authenticate, authorize(...CHAT_ROLES));

const MAX_TEXT = 4000;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const PAGE_SIZE = 40;
const preview = (value) => (value.length > 90 ? `${value.slice(0, 87)}...` : value);
const personOf = (user) => ({ _id: user._id, id: user._id, fullName: user.fullName, email: user.email, role: user.role, domain: user.domain || "", online: presence.isOnline(user._id) });

const serializeMessage = (message) => ({
  id: message._id,
  conversationId: message.conversationId,
  senderId: message.sender?._id || message.sender,
  senderName: message.sender?.fullName,
  receiverId: message.receiver?._id || message.receiver,
  content: message.content || "",
  attachment: message.attachment ? { fileId: message.attachment.fileId, name: message.attachment.name, contentType: message.attachment.contentType, size: message.attachment.size, kind: message.attachment.kind } : null,
  clientId: message.clientId || null,
  isRead: Boolean(message.readAt),
  readAt: message.readAt || null,
  createdAt: message.createdAt,
});

/** Loads the other person and enforces the permission matrix. Throws 404 / 403. */
async function loadPeer(req) {
  const peer = await User.findOne({ _id: req.params.userId, isActive: true, role: { $in: CHAT_ROLES } }).select("fullName email role domain").lean();
  if (!peer) throw httpError(404, "Chat participant not found", "CHAT_PARTICIPANT_NOT_FOUND");
  if (String(peer._id) === String(req.user._id)) throw httpError(400, "You cannot chat with yourself", "SELF_CHAT");
  if (!canChat(req.user.role, peer.role)) throw httpError(403, "Your role is not allowed to chat with this person", "CHAT_NOT_ALLOWED");
  return peer;
}

const emitTo = (req, userId, event, payload) => req.app.get("io")?.to(`user:${userId}`).emit(event, payload);

// ---- who can I talk to ----
router.get("/people", async (req, res, next) => {
  try {
    const people = await User.find({ _id: { $ne: req.user._id }, role: { $in: peerRolesFor(req.user.role) }, isActive: true }).select("fullName email role domain").sort("fullName").limit(500).lean();
    res.json({ success: true, data: people.map(personOf) });
  } catch (error) { next(error); }
});

// ---- conversation list: ONE aggregate + ONE user lookup (no per-message populate) ----
router.get("/conversations", async (req, res, next) => {
  try {
    const me = req.user._id;
    // 1) one aggregate: newest message id + unread count per conversation (ObjectIds grow over time, so $max = newest)
    let rows;
    try {
      rows = await Message.aggregate([
        { $match: { $or: [{ sender: me }, { receiver: me }] } },
        { $group: { _id: "$conversationId", lastId: { $max: "$_id" }, unread: { $sum: { $cond: [{ $and: [{ $eq: ["$receiver", me] }, { $eq: [{ $ifNull: ["$readAt", null] }, null] }] }, 1, 0] } } } },
        { $sort: { lastId: -1 } },
        { $limit: 200 },
      ]);
    } catch (error) {
      if (error.code !== 238 && !/not implemented/i.test(error.message)) throw error;
      // MongoDB-compatible servers without $max in $group (e.g. FerretDB 1.x): compute the same result in JS from the latest 5000 messages.
      const recent = await Message.find({ $or: [{ sender: me }, { receiver: me }] }).sort({ _id: -1 }).limit(5000).select("conversationId receiver readAt").lean();
      const byConversation = new Map();
      for (const message of recent) {
        const row = byConversation.get(message.conversationId) || { _id: message.conversationId, lastId: message._id, unread: 0 };
        if (String(message.receiver) === String(me) && !message.readAt) row.unread += 1;
        byConversation.set(message.conversationId, row);
      }
      rows = [...byConversation.values()].slice(0, 200);
    }
    // 2) one query for those last messages, 3) one query for the people involved
    const lastMessages = await Message.find({ _id: { $in: rows.map((row) => row.lastId) } }).lean();
    const lastMap = new Map(lastMessages.map((message) => [String(message._id), message]));
    const otherOf = (message) => (String(message.sender) === String(me) ? message.receiver : message.sender);
    const users = await User.find({ _id: { $in: lastMessages.map(otherOf) } }).select("fullName email role domain isActive").lean();
    const userMap = new Map(users.map((user) => [String(user._id), user]));
    const data = rows.flatMap((row) => {
      const last = lastMap.get(String(row.lastId));
      const other = last && userMap.get(String(otherOf(last)));
      if (!other || !canChat(req.user.role, other.role)) return [];
      return [{ conversationId: row._id, person: personOf(other), lastMessage: serializeMessage(last), unreadCount: row.unread }];
    });
    res.json({ success: true, data });
  } catch (error) { next(error); }
});

router.get("/unread-count", async (req, res, next) => {
  try {
    res.json({ success: true, data: { count: await Message.countDocuments({ receiver: req.user._id, readAt: { $exists: false } }) } });
  } catch (error) { next(error); }
});

// ---- message history (newest page first; pass ?before=<messageId> to load older ones) ----
router.get("/conversations/:userId/messages", requireObjectIds("userId"), async (req, res, next) => {
  try {
    const person = await loadPeer(req);
    const id = conversationIdFor(req.user._id, person._id);
    const filter = { conversationId: id };
    if (req.query.before && /^[0-9a-fA-F]{24}$/.test(String(req.query.before))) filter._id = { $lt: req.query.before };
    const limit = Math.min(Number(req.query.limit) || PAGE_SIZE, 100);
    const page = await Message.find(filter).sort({ _id: -1 }).limit(limit + 1).populate("sender", "fullName").lean();
    const hasMore = page.length > limit;
    res.json({ success: true, data: { conversationId: id, person: personOf(person), messages: page.slice(0, limit).reverse().map(serializeMessage), hasMore } });
  } catch (error) { next(error); }
});

// ---- attachments ----
const BLOCKED_EXT = /\.(exe|bat|cmd|com|scr|msi|sh|js|jar|vbs|ps1|apk|dll|html?|svg)$/i;
const IMAGE_SIGNATURES = [["image/png", [0x89, 0x50, 0x4e, 0x47]], ["image/jpeg", [0xff, 0xd8, 0xff]], ["image/gif", [0x47, 0x49, 0x46, 0x38]]];
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_FILE_BYTES, files: 1 } });

function imageTypeOf(buffer) {
  for (const [type, signature] of IMAGE_SIGNATURES) if (signature.every((byte, index) => buffer[index] === byte)) return type;
  if (buffer.length > 12 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return null;
}

router.post("/conversations/:userId/attachments", uploadLimiter, requireObjectIds("userId"), upload.single("file"), async (req, res, next) => {
  try {
    const peer = await loadPeer(req);
    if (!req.file) throw httpError(400, "Choose a file to send (max 5 MB)", "VALIDATION_ERROR");
    const name = cleanText(req.file.originalname, 200).replace(/[\\/]/g, "_") || "file";
    if (BLOCKED_EXT.test(name)) throw httpError(400, "This file type is not allowed", "UNSUPPORTED_FILE");
    const imageType = imageTypeOf(req.file.buffer);
    const declaredImage = /^image\//.test(req.file.mimetype);
    if (declaredImage && !imageType) throw httpError(400, "That image is not a valid PNG, JPG, GIF or WebP file", "UNSUPPORTED_FILE");
    const file = await ChatFile.create({ data: req.file.buffer, name, contentType: imageType || "application/octet-stream", size: req.file.size, uploader: req.user._id, receiver: peer._id });
    res.status(201).json({ success: true, data: { fileId: file._id, name, contentType: file.contentType, size: file.size, kind: imageType ? "image" : "file" } });
  } catch (error) { next(error); }
});

// Authenticated download (the browser fetches it with the Bearer token and shows it as a blob).
router.get("/attachments/:fileId", requireObjectIds("fileId"), async (req, res, next) => {
  try {
    const file = await ChatFile.findById(req.params.fileId);
    const me = String(req.user._id);
    if (!file || (String(file.uploader) !== me && String(file.receiver) !== me)) throw httpError(404, "File not found", "NOT_FOUND");
    const inline = file.contentType.startsWith("image/");
    res.set({
      "Content-Type": file.contentType,
      "Content-Length": file.data.length,
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      "Cache-Control": "private, max-age=3600",
      "Cross-Origin-Resource-Policy": "cross-origin",
    });
    res.send(file.data);
  } catch (error) { next(error); }
});

// ---- send ----
router.post("/conversations/:userId/messages", requireObjectIds("userId"), async (req, res, next) => {
  try {
    const receiver = await loadPeer(req);
    const content = typeof req.body.content === "string" ? req.body.content.trim() : "";
    const clientId = typeof req.body.clientId === "string" ? req.body.clientId.slice(0, 64) : undefined;
    if (content.length > MAX_TEXT) throw httpError(400, `Message is too long (max ${MAX_TEXT} characters)`, "VALIDATION_ERROR");

    let attachment;
    if (req.body.attachment?.fileId) {
      if (!/^[0-9a-fA-F]{24}$/.test(String(req.body.attachment.fileId))) throw httpError(400, "Invalid attachment", "VALIDATION_ERROR");
      const file = await ChatFile.findOne({ _id: req.body.attachment.fileId, uploader: req.user._id, receiver: receiver._id }).select("name contentType size").lean();
      if (!file) throw httpError(400, "Attachment was not found. Please upload it again.", "VALIDATION_ERROR");
      attachment = { fileId: file._id, name: file.name, contentType: file.contentType, size: file.size, kind: file.contentType.startsWith("image/") ? "image" : "file" };
    }
    if (!content && !attachment) throw httpError(400, "Message cannot be empty", "VALIDATION_ERROR");

    // A retried send (same clientId) returns the original message instead of creating a duplicate.
    if (clientId) {
      const existing = await Message.findOne({ sender: req.user._id, clientId }).populate("sender", "fullName").lean();
      if (existing) return res.status(200).json({ success: true, data: serializeMessage(existing) });
    }

    const id = conversationIdFor(req.user._id, receiver._id);
    const message = await Message.create({ conversationId: id, sender: req.user._id, receiver: receiver._id, content, attachment, clientId });
    const summary = content ? preview(content) : `📎 ${attachment.name}`;
    await Notification.create({ recipient: receiver._id, type: "chat_message", title: "New Message", message: `${req.user.fullName || "A team member"}: ${summary}`, entityType: "chat", entityId: id, sender: req.user._id, metadata: { conversationId: id, messageId: message._id.toString(), senderId: req.user._id.toString(), receiverId: receiver._id.toString(), preview: summary } });

    const payload = serializeMessage({ ...message.toObject(), sender: { _id: req.user._id, fullName: req.user.fullName } });
    emitTo(req, receiver._id, "message:new", payload);
    emitTo(req, req.user._id, "message:new", payload); // keeps the sender's other tabs in sync
    res.status(201).json({ success: true, data: payload });
  } catch (error) { next(error); }
});

// ---- read receipts ----
router.patch("/conversations/:userId/read", requireObjectIds("userId"), async (req, res, next) => {
  try {
    const peer = await loadPeer(req);
    const id = conversationIdFor(req.user._id, peer._id);
    const now = new Date();
    const result = await Message.updateMany({ conversationId: id, receiver: req.user._id, readAt: { $exists: false } }, { $set: { readAt: now } });
    await Notification.updateMany({ recipient: req.user._id, type: "chat_message", entityType: "chat", entityId: id, readAt: { $exists: false } }, { $set: { readAt: now } });
    if (result.modifiedCount) emitTo(req, peer._id, "message:read", { conversationId: id, readerId: String(req.user._id), readAt: now });
    emitTo(req, req.user._id, "conversation:read", { conversationId: id });
    res.json({ success: true, message: "Conversation marked as read", data: { updated: result.modifiedCount } });
  } catch (error) { next(error); }
});

module.exports = router;
