const express = require("express");
const mongoose = require("mongoose");
const OtherTeamTask = require("../models/OtherTeamTask");
const Notification = require("../models/Notification");
const User = require("../models/User");
const { authenticate, authorize } = require("../middleware/auth");

const router = express.Router();
router.use(authenticate, authorize("admin", "manager", "other"));

function serialize(task) {
  return {
    id: String(task._id),
    title: task.title,
    description: task.description,
    domain: task.domain || "",
    assignedTo: task.assignedTo ? { id: String(task.assignedTo._id), fullName: task.assignedTo.fullName, email: task.assignedTo.email } : null,
    assignedBy: task.assignedBy ? { id: String(task.assignedBy._id), fullName: task.assignedBy.fullName } : null,
    dueDate: task.dueDate || null,
    status: task.status,
    completedAt: task.completedAt || null,
    createdAt: task.createdAt,
  };
}

const taskQuery = () => OtherTeamTask.find()
  .populate("assignedTo", "fullName email")
  .populate("assignedBy", "fullName");

router.get("/members", authorize("admin", "manager"), async (req, res, next) => {
  try {
    const members = await User.find({ role: "other", isActive: true }).select("fullName email domain").sort("fullName").lean();
    res.json({ success: true, data: members.map((member) => ({ id: String(member._id), fullName: member.fullName, email: member.email, domain: member.domain || "" })) });
  } catch (error) { next(error); }
});

router.get("/", async (req, res, next) => {
  try {
    const tasks = await taskQuery()
      .find(req.user.role === "other" ? { assignedTo: req.user._id } : {})
      .sort({ status: 1, dueDate: 1, createdAt: -1 })
      .limit(500);
    res.json({ success: true, data: tasks.map(serialize) });
  } catch (error) { next(error); }
});

router.post("/", authorize("admin", "manager"), async (req, res, next) => {
  try {
    const title = typeof req.body.title === "string" ? req.body.title.trim() : "";
    const description = typeof req.body.description === "string" ? req.body.description.trim() : "";
    const requestedDomain = typeof req.body.domain === "string" ? req.body.domain.trim() : "";
    const assignedTo = String(req.body.assignedTo || "");
    const dueDateValue = req.body.dueDate ? String(req.body.dueDate) : "";
    if (!title || title.length > 120 || description.length > 3000 || requestedDomain.length > 100) {
      return res.status(400).json({ success: false, message: "Enter a task title and keep it within the allowed length", error: "VALIDATION_ERROR" });
    }
    if (!mongoose.isValidObjectId(assignedTo)) {
      return res.status(400).json({ success: false, message: "Choose an Other team member", error: "INVALID_ASSIGNEE" });
    }
    let dueDate;
    if (dueDateValue) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDateValue)) return res.status(400).json({ success: false, message: "Enter a valid due date", error: "VALIDATION_ERROR" });
      dueDate = new Date(`${dueDateValue}T23:59:59.999Z`);
      if (Number.isNaN(dueDate.getTime())) return res.status(400).json({ success: false, message: "Enter a valid due date", error: "VALIDATION_ERROR" });
    }
    const member = await User.findOne({ _id: assignedTo, role: "other", isActive: true }).select("_id domain");
    if (!member) return res.status(400).json({ success: false, message: "Selected account is not an active Other team member", error: "INVALID_ASSIGNEE" });
    const domain = requestedDomain || member.domain || "";
    if (!domain) return res.status(400).json({ success: false, message: "Choose or enter a task domain", error: "VALIDATION_ERROR" });
    const task = await OtherTeamTask.create({ title, description, domain, assignedTo: member._id, assignedBy: req.user._id, dueDate });
    await Notification.create({
      recipient: member._id,
      sender: req.user._id,
      type: "other_team_task",
      title: "A new task was assigned to you",
      message: title,
      entityType: "other_team_task",
      entityId: String(task._id),
      metadata: { navigationPath: "/other-team-tasks" },
    });
    await task.populate([{ path: "assignedTo", select: "fullName email" }, { path: "assignedBy", select: "fullName" }]);
    res.status(201).json({ success: true, message: "Task assigned", data: serialize(task) });
  } catch (error) { next(error); }
});

router.patch("/:id/complete", authorize("other"), async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: "Task not found", error: "TASK_NOT_FOUND" });
    const task = await OtherTeamTask.findOne({ _id: req.params.id, assignedTo: req.user._id });
    if (!task) return res.status(404).json({ success: false, message: "Task not found", error: "TASK_NOT_FOUND" });
    if (task.status !== "completed") {
      task.status = "completed";
      task.completedAt = new Date();
      await task.save();
      const managers = await User.find({ role: { $in: ["admin", "manager"] }, isActive: true }).select("_id").lean();
      if (managers.length) await Notification.insertMany(managers.map((manager) => ({
        recipient: manager._id,
        sender: req.user._id,
        type: "other_team_task_completed",
        title: "Other team task completed",
        message: `${req.user.fullName} completed: ${task.title}`,
        entityType: "other_team_task",
        entityId: String(task._id),
        metadata: { navigationPath: "/other-team-tasks" },
      })));
    }
    await task.populate([{ path: "assignedTo", select: "fullName email" }, { path: "assignedBy", select: "fullName" }]);
    res.json({ success: true, message: "Task marked complete", data: serialize(task) });
  } catch (error) { next(error); }
});

module.exports = router;
