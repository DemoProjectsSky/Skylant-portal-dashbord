const mongoose = require("mongoose");

/** Attachment sent in a chat. Only the two participants of the conversation may download it. */
const chatFileSchema = new mongoose.Schema({
  data: { type: Buffer, required: true },
  name: { type: String, required: true, maxlength: 200 },
  contentType: { type: String, required: true },
  size: { type: Number, required: true },
  uploader: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  receiver: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
}, { timestamps: true });

chatFileSchema.index({ uploader: 1, receiver: 1 });

module.exports = mongoose.models.ChatFile || mongoose.model("ChatFile", chatFileSchema);
