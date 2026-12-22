require("dotenv").config();
const http = require("http");
const express = require("express");
const compression = require("compression");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const connectDatabase = require("./config/db");
const User = require("./models/User");
const authRoutes = require("./routes/auth");
const leadRoutes = require("./routes/leads");
const resourceRoutes = require("./routes/resources");
const dashboardRoutes = require("./routes/dashboard");
const managerRoutes = require("./routes/manager");
const userRoutes = require("./routes/users");
const adminUserRoutes = require("./routes/adminUsers");
const activityRoutes = require("./routes/activity");
const groupRoutes = require("./routes/groups");
const referralRoutes = require("./routes/referrals");
const publicRoutes = require("./routes/public");
const dailyReportRoutes = require("./routes/dailyReports");
const chatRoutes = require("./routes/chat");
const importExportRoutes = require("./routes/importExportFiles");
const attendanceRoutes = require("./routes/attendance");
const meetingRoutes = require("./routes/meetings");
const ogRoutes = require("./routes/og");
const { attachSocket } = require("./services/socket");
const { sanitizeInput, apiLimiter } = require("./middleware/security");
const { notFound, errorHandler } = require("./middleware/errors");
const { allowedOrigins } = require("./config/urls");

const app = express();
// Render terminates TLS behind a proxy; without this, rate limiting sees every user as one IP.
app.set("trust proxy", 1);
const corsOptions = {
	origin(origin, callback) {
		if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
		return callback(Object.assign(new Error(`CORS origin not allowed: ${origin}`), { status: 403, code: "CORS_ORIGIN_NOT_ALLOWED" }));
	},
	credentials: true,
	methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
	allowedHeaders: ["Content-Type", "Authorization"],
	optionsSuccessStatus: 204,
};

app.disable("x-powered-by");
app.use(helmet());
app.use(compression());
app.use(cors(corsOptions));
app.options(/.*/, cors(corsOptions));
app.use(express.json({ limit: "1mb" }));
app.use(sanitizeInput);
app.use(morgan(process.env.NODE_ENV === "production" ? "combined" : "dev"));
// Health check is registered first so uptime monitors and the frontend "waking up" probe are never rate limited.
app.get("/api/health", (req, res) => res.json({ success: true, message: "Backend is running", database: mongoose.connection.readyState === 1 ? "connected" : "not_connected" }));
app.use("/api", apiLimiter);
// After any successful change, tell every signed-in screen to reload its data. The event itself carries no data.
app.use("/api", (req, res, next) => {
	if (req.method !== "GET" && !/^\/(auth|chat|notifications|referrals\/for-group)|\/click$/.test(req.path)) {
		res.on("finish", () => { if (res.statusCode < 400) req.app.get("io")?.emit("data:changed"); });
	}
	next();
});
app.use("/api/auth", authRoutes); // rate limits are applied per route inside (login, change-password), not on /me
app.use("/api/public", publicRoutes);
app.use("/api/leads", leadRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/manager", managerRoutes);
app.use("/api/admin/users", adminUserRoutes); // administrator-only account management
app.use("/api/users", userRoutes);
app.use("/api", activityRoutes);
app.use("/api/groups", groupRoutes);
app.use("/api/referrals", referralRoutes);
app.use("/api/daily-reports", dailyReportRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/files", importExportRoutes);
app.use("/api/attendance", attendanceRoutes);
app.use("/api/meetings", meetingRoutes);
app.use("/api", resourceRoutes);
app.use("/r", ogRoutes); // server-rendered link previews for invitation links
app.use(notFound);
app.use(errorHandler);

const port = Number(process.env.PORT || 5000);

async function ensureBootstrapAdmin() {
	const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
	const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;

	if (!email && !password && process.env.NODE_ENV !== "production") return;
	if (!email || !password) throw new Error("BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD must both be configured");
	if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("BOOTSTRAP_ADMIN_EMAIL must be a valid email address");
	if (password.length < 12) throw new Error("BOOTSTRAP_ADMIN_PASSWORD must be at least 12 characters");

	const existingUser = await User.findOne({ email });
	if (existingUser) {
		if (existingUser.role !== "admin" || !existingUser.isActive) {
			throw new Error("The bootstrap admin email already belongs to a non-admin or inactive user");
		}
		return;
	}

	await User.create({
		fullName: process.env.BOOTSTRAP_ADMIN_NAME?.trim() || "Skylant Administrator",
		email,
		passwordHash: await bcrypt.hash(password, 12),
		role: "admin",
	});
	console.log("Bootstrap administrator account is ready");
}

const server = http.createServer(app);
attachSocket(server, app);

if (!process.env.JWT_SECRET || (process.env.NODE_ENV === "production" && process.env.JWT_SECRET.length < 32)) {
	console.error("JWT_SECRET is missing (production needs at least 32 characters). Set it in the environment and restart.");
	process.exit(1);
}

connectDatabase()
	.then(ensureBootstrapAdmin)
	.then(() => server.listen(port, () => console.log(`Skylant API running on port ${port}`)))
	.catch((error) => { console.error(error); process.exit(1); });

// Render sends SIGTERM on deploy: finish in-flight requests, then close the DB cleanly.
process.on("SIGTERM", () => { server.close(() => mongoose.connection.close().finally(() => process.exit(0))); });
process.on("unhandledRejection", (reason) => console.error("Unhandled promise rejection:", reason));

module.exports = app;