const mongoose = require("mongoose");

const activityLogSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  action: { type: String, required: true },
  module: { type: String, required: true },
  recordId: String,
  // Optional audit context for account actions (target email, role, changed field NAMES). Never passwords or hashes.
  details: mongoose.Schema.Types.Mixed,
  ip: String,
  userAgent: String,
}, { timestamps: true });

module.exports = mongoose.model("ActivityLog", activityLogSchema);
