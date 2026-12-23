/** 404 for unknown routes. */
function notFound(req, res) {
  res.status(404).json({ success: false, message: "Route not found", error: "NOT_FOUND" });
}

/**
 * One place that turns every thrown error into the same JSON shape:
 * { success:false, message, error }. Never leaks stack traces or DB internals.
 */
function errorHandler(error, req, res, next) { // eslint-disable-line no-unused-vars
  if (res.headersSent) return next(error);
  let status = error.status || error.statusCode || 500;
  let message = error.message;
  let code = typeof error.code === "string" ? error.code : "SERVER_ERROR";

  if (error.name === "CastError") { status = 400; message = "Invalid identifier or value supplied"; code = "INVALID_ID"; }
  else if (error.name === "ValidationError") { status = 400; message = Object.values(error.errors || {}).map((item) => item.message).join(", ") || "Validation failed"; code = "VALIDATION_ERROR"; }
  else if (error.code === 11000) { status = 409; message = "A record with this value already exists"; code = "DUPLICATE"; }
  else if (error.type === "entity.parse.failed") { status = 400; message = "Request body is not valid JSON"; code = "BAD_JSON"; }
  else if (error.type === "entity.too.large") { status = 413; message = "Request is too large"; code = "PAYLOAD_TOO_LARGE"; }
  else if (error.name === "MulterError") { status = error.code === "LIMIT_FILE_SIZE" ? 413 : 400; message = error.code === "LIMIT_FILE_SIZE" ? "File is too large" : error.message; code = "UPLOAD_ERROR"; }

  if (status >= 500) { console.error(error); message = "Internal server error"; code = "SERVER_ERROR"; }
  else if (process.env.NODE_ENV !== "production" && status === 400 && error.name === "CastError") console.warn(`[400] ${req.method} ${req.originalUrl}: ${error.message}`);

  res.status(status).json({ success: false, message, error: code });
}

module.exports = { notFound, errorHandler };
