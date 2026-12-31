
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
const otherTeamTaskRoutes = require("./routes/otherTeamTasks");
const meetingRoutes = require("./routes/meetings");
const ogRoutes = require("./routes/og");

const { attachSocket } = require("./services/socket");
const { sanitizeInput, apiLimiter } = require("./middleware/security");
const { notFound, errorHandler } = require("./middleware/errors");
const { allowedOrigins } = require("./config/urls");

const app = express();

app.set("trust proxy", 1);

const corsOptions = {
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }

    return callback(
      Object.assign(
        new Error(`CORS origin not allowed: ${origin}`),
        {
          status: 403,
          code: "CORS_ORIGIN_NOT_ALLOWED"
        }
      )
    );
  },

  credentials: true,

  methods: [
    "GET",
    "POST",
    "PUT",
    "PATCH",
    "DELETE",
    "OPTIONS"
  ],

  allowedHeaders: [
    "Content-Type",
    "Authorization"
  ],

  optionsSuccessStatus: 204
};

// Security and middleware
app.disable("x-powered-by");
app.use(helmet());
app.use(compression());
app.use(cors(corsOptions));
app.options(/.*/, cors(corsOptions));

app.use(express.json({ limit: "1mb" }));
app.use(sanitizeInput);

app.use(
  morgan(
    process.env.NODE_ENV === "production"
      ? "combined"
      : "dev"
  )
);

// Health check
app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    message: "Backend is running",
    database:
      mongoose.connection.readyState === 1
        ? "connected"
        : "not_connected"
  });
});

// Temporary deployment diagnostic
app.get("/api/admin-users-check", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Admin users route deployment verified",
    adminRouteMounted: true
  });
});

// API rate limiter
app.use("/api", apiLimiter);

// Notify connected clients after successful changes
app.use("/api", (req, res, next) => {
  if (
    req.method !== "GET" &&
    !/^\/(auth|chat|notifications|referrals\/for-group)|\/click$/.test(
      req.path
    )
  ) {
    res.on("finish", () => {
      if (res.statusCode < 400) {
        req.app.get("io")?.emit("data:changed");
      }
    });
  }

  next();
});

// API routes
app.use("/api/auth", authRoutes);
app.use("/api/public", publicRoutes);
app.use("/api/leads", leadRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/manager", managerRoutes);

// Admin account management
app.use("/api/admin/users", adminUserRoutes);

console.log("Admin user routes mounted at /api/admin/users");

app.use("/api/users", userRoutes);
app.use("/api", activityRoutes);
app.use("/api/groups", groupRoutes);
app.use("/api/referrals", referralRoutes);
app.use("/api/daily-reports", dailyReportRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/files", importExportRoutes);
app.use("/api/attendance", attendanceRoutes);
app.use("/api/other-team-tasks", otherTeamTaskRoutes);
app.use("/api/meetings", meetingRoutes);
app.use("/api", resourceRoutes);

// Open Graph routes
app.use("/r", ogRoutes);

// Error handling
app.use(notFound);
app.use(errorHandler);

const port = Number(process.env.PORT || 5000);

async function ensureBootstrapAdmin() {
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL
    ?.trim()
    .toLowerCase();

  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;

  if (
    !email &&
    !password &&
    process.env.NODE_ENV !== "production"
  ) {
    return;
  }

  if (!email || !password) {
    throw new Error(
      "BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD must both be configured"
    );
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error(
      "BOOTSTRAP_ADMIN_EMAIL must be a valid email address"
    );
  }

  if (password.length < 12) {
    throw new Error(
      "BOOTSTRAP_ADMIN_PASSWORD must be at least 12 characters"
    );
  }

  const existingUser = await User.findOne({ email });

  if (existingUser) {
    if (
      existingUser.role !== "admin" ||
      !existingUser.isActive
    ) {
      throw new Error(
        "The bootstrap admin email already belongs to a non-admin or inactive user"
      );
    }

    return;
  }

  await User.create({
    fullName:
      process.env.BOOTSTRAP_ADMIN_NAME?.trim() ||
      "Skylant Administrator",

    email,

    passwordHash: await bcrypt.hash(password, 12),

    role: "admin"
  });

  console.log("Bootstrap administrator account is ready");
}

// HTTP and Socket server
const server = http.createServer(app);

attachSocket(server, app);

// JWT validation
if (
  !process.env.JWT_SECRET ||
  (
    process.env.NODE_ENV === "production" &&
    process.env.JWT_SECRET.length < 32
  )
) {
  console.error(
    "JWT_SECRET is missing or too short. Production requires at least 32 characters."
  );

  process.exit(1);
}

// Start backend
connectDatabase()
  .then(ensureBootstrapAdmin)
  .then(() => {
    server.listen(port, () => {
      console.log(`Skylant API running on port ${port}`);
    });
  })
  .catch((error) => {
    console.error("Backend startup failed:", error);
    process.exit(1);
  });

// Graceful shutdown
process.on("SIGTERM", () => {
  server.close(() => {
    mongoose.connection
      .close()
      .finally(() => process.exit(0));
  });
});

process.on("unhandledRejection", (reason) => {
  console.error("Unhandled promise rejection:", reason);
});

module.exports = app;
