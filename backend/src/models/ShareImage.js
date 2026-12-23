const mongoose = require("mongoose");

/** Image uploaded for an invitation (poster or sender photo). Stored in Mongo so it survives Render's ephemeral disk. */
const shareImageSchema = new mongoose.Schema({
  data: { type: Buffer, required: true },
  contentType: { type: String, required: true, enum: ["image/png", "image/jpeg", "image/webp"] },
  size: { type: Number, required: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
}, { timestamps: true });

module.exports = mongoose.models.ShareImage || mongoose.model("ShareImage", shareImageSchema);
