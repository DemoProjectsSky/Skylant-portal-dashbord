const mongoose = require("mongoose");

/**
 * A shareable invitation link. One group can have many links (one per sender).
 * The public URL is /r/<sender-name-slug>-<referralCode>; only the code is used for lookup,
 * so the slug can be edited or even dropped without breaking the link.
 */
const referralSchema = new mongoose.Schema({
  referralCode: { type: String, required: true, unique: true, trim: true, uppercase: true },
  referralUrl: { type: String }, // legacy field kept for old documents; the live URL is always built from code + sender name
  ambassadorId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  groupId: { type: mongoose.Schema.Types.ObjectId, ref: "Group", default: null, index: true },
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: "College", default: null },
  programId: { type: mongoose.Schema.Types.ObjectId, ref: "Program", default: null },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", index: true },

  // Sender identity shown on the public page and in WhatsApp/Telegram link previews.
  senderName: { type: String, trim: true, maxlength: 80 },
  senderRole: { type: String, trim: true, maxlength: 60 },
  senderPhotoUrl: { type: String, trim: true, maxlength: 500 },
  groupName: { type: String, trim: true, maxlength: 120 },
  collegeName: { type: String, trim: true, maxlength: 150 },
  shareMessage: { type: String, trim: true, maxlength: 1500 },
  shareImageUrl: { type: String, trim: true, maxlength: 500 },

  status: { type: String, enum: ["active", "inactive"], default: "active" },
  expiresAt: { type: Date, default: null },
  clicks: { type: Number, default: 0, min: 0 },
}, { timestamps: true });

referralSchema.index({ createdBy: 1, groupId: 1, createdAt: -1 });

module.exports = mongoose.models.Referral || mongoose.model("Referral", referralSchema);
