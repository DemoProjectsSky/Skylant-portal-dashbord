const mongoose = require("mongoose");

const otherTeamTaskSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, trim: true, maxlength: 3000, default: "" },
  domain: { type: String, trim: true, maxlength: 100, default: "" },
  assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  dueDate: Date,
  status: { type: String, enum: ["pending", "completed"], default: "pending" },
  completedAt: Date,
}, { timestamps: true });

otherTeamTaskSchema.index({ assignedTo: 1, status: 1, dueDate: 1 });

module.exports = mongoose.model("OtherTeamTask", otherTeamTaskSchema);
