const mongoose = require("mongoose");

const userSchema = new mongoose.Schema({
  fullName: { type: String, required: true, trim: true, maxlength: 100 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ["admin", "manager", "sales_executive", "other"], default: "sales_executive", index: true },
  domain: { type: String, trim: true, maxlength: 100, default: "" },
  phone: { type: String, trim: true, maxlength: 20 },
  isActive: { type: Boolean, default: true },
  photoUrl: { type: String, trim: true, maxlength: 500, default: "" },
  // --- Added for admin-controlled accounts. Both default safely, so documents created before this change keep working untouched. ---
  // true after an admin creates the account or resets its password: the person must choose their own password before using the portal.
  mustChangePassword: { type: Boolean, default: false },
  // Embedded in every JWT. Bumping it signs the user out everywhere (deactivation, admin password reset).
  tokenVersion: { type: Number, default: 0 },
  passwordChangedAt: Date,
}, { timestamps: true });

userSchema.index({ role: 1, isActive: 1 });

module.exports = mongoose.model("User", userSchema);