const express = require("express");
const AttendanceSession = require("../models/AttendanceSession");
const User = require("../models/User");
const { authenticate, authorize } = require("../middleware/auth");

const router = express.Router();
router.use(authenticate, authorize("admin", "manager"));

router.get("/", async (req, res, next) => {
  try {
    const limit = Math.min(Number(req.query.limit) || 200, 500);
    const [sessions, employees] = await Promise.all([
      AttendanceSession.find()
        .populate({ path: "user", match: { role: { $in: ["sales_executive", "other"] } }, select: "fullName email role domain" })
        .sort({ loginAt: -1 })
        .limit(limit)
        .lean(),
      User.find({ role: { $in: ["sales_executive", "other"] }, isActive: true }).select("fullName email role domain").lean(),
    ]);
    const loggedInUserIds = new Set((await AttendanceSession.distinct("user", { user: { $in: employees.map((employee) => employee._id) } })).map(String));
    const employeesWithoutSessions = employees
      .filter((employee) => !loggedInUserIds.has(String(employee._id)))
      .map((employee) => ({
        id: `never-${employee._id}`,
        employeeName: employee.fullName,
        email: employee.email,
        role: employee.role,
        domain: employee.domain || "",
        loginAt: null,
        logoutAt: null,
      }));
    const sessionRows = sessions.filter((session) => session.user).map((session) => ({
      id: session._id,
      employeeName: session.user.fullName,
      email: session.user.email,
      role: session.user.role,
      domain: session.user.domain || "",
      loginAt: session.loginAt,
      logoutAt: session.logoutAt || null,
    }));
    res.json({
      success: true,
      data: [...sessionRows, ...employeesWithoutSessions],
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
