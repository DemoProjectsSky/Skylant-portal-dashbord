// Integration tests for login, admin-controlled accounts and backend authorization.
// Needs a reachable MongoDB:   TEST_MONGODB_URI=mongodb://127.0.0.1:27017   npm run test:auth
// A throw-away database is created for each run; nothing in your real database is touched.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const path = require("node:path");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");

const PORT = 5600 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}`;
const DB_NAME = `skylant_authtest_${Date.now()}`;
const MONGO = (process.env.TEST_MONGODB_URI || "mongodb://127.0.0.1:27017").replace(/\/+$/, "");
const JWT_SECRET = "test-secret-test-secret-test-secret-123456";
const ADMIN = { email: "admin@skylant.test", password: "Bootstrap-Admin-Pass-1" };
let server; let serverLog = "";

async function call(method, url, { token, body, headers } = {}) {
  const response = await fetch(`${BASE}${url}`, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await response.text();
  let json; try { json = JSON.parse(text); } catch { json = {}; }
  // Rule 14: no response, anywhere, may contain a password hash or the field name.
  assert.ok(!/passwordHash|\$2[aby]\$\d\d\$/.test(text), `${method} ${url} leaked a password hash`);
  return { status: response.status, body: json };
}
const login = (email, password, extra = {}) => call("POST", "/api/auth/login", { body: { email, password, ...extra } });
const tokenOf = async (email, password) => { const r = await login(email, password); assert.equal(r.status, 200, `login ${email}: ${JSON.stringify(r.body)}`); return r.body.data.token; };

before(async () => {
  server = spawn(process.execPath, [path.join(__dirname, "..", "src", "server.js")], { env: { ...process.env, PORT: String(PORT), NODE_ENV: "test", MONGODB_URI: `${MONGO}/${DB_NAME}`, JWT_SECRET, CLIENT_URL: "http://localhost:5173", BOOTSTRAP_ADMIN_EMAIL: ADMIN.email, BOOTSTRAP_ADMIN_PASSWORD: ADMIN.password, BOOTSTRAP_ADMIN_NAME: "Test Admin" } });
  server.stdout.on("data", (d) => { serverLog += d; }); server.stderr.on("data", (d) => { serverLog += d; });
  for (let i = 0; i < 80; i += 1) {
    try { const r = await fetch(`${BASE}/api/health`); if ((await r.json()).database === "connected") return; } catch { /* still booting */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`server did not start\n${serverLog}`);
});

after(async () => {
  server?.kill();
  try { await mongoose.connect(`${MONGO}/${DB_NAME}`); await mongoose.connection.dropDatabase(); } catch { /* best effort */ }
  await mongoose.disconnect().catch(() => undefined);
});

const accountsByRole = {};
let adminToken;

test("bootstrap admin can sign in; role comes from the account, never from the request", async () => {
  adminToken = await tokenOf(ADMIN.email, ADMIN.password);
  const spoof = await login(ADMIN.email, ADMIN.password, { role: "other" });
  assert.equal(spoof.status, 200);
  assert.equal(spoof.body.data.user.role, "admin");
});

test("1-3. admin creates Manager, Sales Executive and Other Team accounts (generated temporary passwords)", async () => {
  for (const [role, email, phone] of [["manager", "mgr@skylant.test", "9876543210"], ["sales_executive", "sales@skylant.test", "9876543211"], ["other", "other@skylant.test", "+91 98765 43212"]]) {
    const r = await call("POST", "/api/admin/users", { token: adminToken, body: { fullName: `Test ${role}`, email, phone, role } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.data.user.role, role);
    assert.equal(r.body.data.user.mustChangePassword, true);
    assert.ok(r.body.data.temporaryPassword.length >= 12);
    assert.equal(r.body.data.user.phone, phone.replace(/\D/g, "").slice(-10));
    accountsByRole[role] = { id: r.body.data.user.id, email, temp: r.body.data.temporaryPassword };
  }
});

test("admin can also set the temporary password themselves; admin role can never be created through the API", async () => {
  const ok = await call("POST", "/api/admin/users", { token: adminToken, body: { fullName: "Set By Admin", email: "setpw@skylant.test", phone: "9123456780", role: "sales_executive", password: "Chosen-Pass-1" } });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.data.temporaryPassword, null);
  assert.equal((await login("setpw@skylant.test", "Chosen-Pass-1")).status, 200);
  const admin = await call("POST", "/api/admin/users", { token: adminToken, body: { fullName: "Evil Admin", email: "evil@skylant.test", phone: "9123456781", role: "admin" } });
  assert.equal(admin.status, 400);
});

test("temporary-password users must change it before using anything else (backend enforced)", async () => {
  for (const role of ["manager", "sales_executive", "other"]) {
    const a = accountsByRole[role];
    const r = await login(a.email, a.temp);
    assert.equal(r.status, 200);
    assert.equal(r.body.data.user.must_change_password, true);
    const blocked = await call("GET", "/api/leads/assigned/me", { token: r.body.data.token });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body.error, "PASSWORD_CHANGE_REQUIRED");
    assert.equal((await call("GET", "/api/auth/me", { token: r.body.data.token })).status, 200);
    const same = await call("POST", "/api/auth/change-password", { token: r.body.data.token, body: { currentPassword: a.temp, newPassword: a.temp } });
    assert.equal(same.status, 400);
    const weak = await call("POST", "/api/auth/change-password", { token: r.body.data.token, body: { currentPassword: a.temp, newPassword: "short7!" } });
    assert.equal(weak.status, 400); // rule 7: invalid passwords rejected
    const changed = await call("POST", "/api/auth/change-password", { token: r.body.data.token, body: { currentPassword: a.temp, newPassword: `New-Pass-${role}-1` } });
    assert.equal(changed.status, 200);
    assert.equal(changed.body.data.user.must_change_password, false);
    assert.equal((await call("GET", "/api/auth/me", { token: r.body.data.token })).status, 401, "old token must be revoked after the forced change");
    a.password = `New-Pass-${role}-1`;
    assert.equal((await login(a.email, a.temp)).status, 401, "temporary password must stop working");
  }
});

test("10-12. each role signs in and the account role is returned for the existing dashboard redirects", async () => {
  const expected = { manager: "manager", sales_executive: "sales_executive", other: "other" };
  for (const role of Object.keys(expected)) {
    const r = await login(accountsByRole[role].email, accountsByRole[role].password, { role: "manager" }); // a spoofed tab value is ignored
    assert.equal(r.status, 200);
    assert.equal(r.body.data.user.role, expected[role]);
    accountsByRole[role].token = r.body.data.token;
    assert.equal((await call("GET", "/api/auth/me", { token: r.body.data.token })).body.data.user.role, expected[role]);
  }
});

test("4 & 13. only an admin reaches account-management APIs; role-specific APIs are enforced on the server", async () => {
  assert.equal((await call("GET", "/api/admin/users")).status, 401);
  for (const role of ["manager", "sales_executive", "other"]) {
    const token = accountsByRole[role].token;
    for (const [method, url, body] of [["GET", "/api/admin/users"], ["POST", "/api/admin/users", { fullName: "X Y", email: "x@y.test", phone: "9999999999", role: "other" }], ["PATCH", `/api/admin/users/${accountsByRole.sales_executive.id}`, { role: "manager" }], ["POST", `/api/admin/users/${accountsByRole.sales_executive.id}/reset-password`, {}], ["POST", `/api/admin/users/${accountsByRole.sales_executive.id}/deactivate`, {}], ["GET", "/api/admin/users/audit-log"]]) {
      assert.equal((await call(method, url, { token, body })).status, 403, `${role} ${method} ${url}`);
    }
  }
  // legacy write routes are now admin-only as well; managers keep read access for their dashboards
  assert.equal((await call("POST", "/api/users", { token: accountsByRole.manager.token, body: { fullName: "Nope Nope", email: "nope@y.test", password: "Password-123", role: "sales_executive" } })).status, 403);
  assert.equal((await call("GET", "/api/users", { token: accountsByRole.manager.token })).status, 200);
  assert.equal((await call("GET", "/api/users", { token: accountsByRole.sales_executive.token })).status, 403);
  // sales / other cannot reach manager-only or management APIs by typing the URL
  for (const url of ["/api/manager/overview", "/api/attendance", "/api/activity-logs", "/api/users"]) {
    assert.equal((await call("GET", url, { token: accountsByRole.sales_executive.token })).status, 403, `sales ${url}`);
    assert.equal((await call("GET", url, { token: accountsByRole.other.token })).status, 403, `other ${url}`);
  }
  assert.equal((await call("GET", "/api/files", { token: accountsByRole.other.token })).status, 403);
  assert.equal((await call("GET", "/api/activity-logs", { token: accountsByRole.manager.token })).status, 200);
  assert.equal((await call("GET", "/api/activity-logs")).status, 401);
});

test("users cannot change their own role through any profile endpoint", async () => {
  const token = accountsByRole.sales_executive.token;
  const r = await call("PATCH", "/api/auth/me", { token, body: { role: "admin", isActive: true, tokenVersion: 99 } });
  assert.equal(r.status, 400, "role / status fields are not accepted on the profile endpoint");
  assert.equal((await call("GET", "/api/auth/me", { token })).body.data.user.role, "sales_executive");
  const viaUsers = await call("PATCH", `/api/users/${accountsByRole.sales_executive.id}`, { token, body: { role: "admin" } });
  assert.equal(viaUsers.status, 403);
  assert.equal((await call("PATCH", `/api/admin/users/${accountsByRole.sales_executive.id}`, { token, body: { role: "admin" } })).status, 403);
});

test("5. public signup is disabled", async () => {
  for (const url of ["/api/auth/register", "/api/auth/signup", "/api/register"]) {
    const r = await call("POST", url, { body: { name: "Hacker", email: "hacker@x.test", password: "Password-123", role: "admin" } });
    assert.ok([404, 401].includes(r.status), `${url} -> ${r.status}`);
  }
  assert.equal((await login("hacker@x.test", "Password-123")).status, 401);
});

test("6. duplicate emails are rejected (case-insensitive) on create and edit", async () => {
  const dup = await call("POST", "/api/admin/users", { token: adminToken, body: { fullName: "Dup Licate", email: "SALES@Skylant.test", phone: "9000000001", role: "other" } });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.error, "EMAIL_EXISTS");
  const edit = await call("PATCH", `/api/admin/users/${accountsByRole.other.id}`, { token: adminToken, body: { email: "mgr@skylant.test" } });
  assert.equal(edit.status, 409);
});

test("7. invalid input is rejected", async () => {
  const base = { fullName: "Valid Name", email: "valid@skylant.test", phone: "9000000002", role: "other" };
  for (const [label, patch, status] of [["short password", { password: "short" }, 400], ["bad email", { email: "not-an-email" }, 400], ["bad phone", { phone: "123" }, 400], ["bad role", { role: "superuser" }, 400], ["no name", { fullName: " " }, 400], ["password object", { password: { $gt: "" } }, 400]]) {
    const r = await call("POST", "/api/admin/users", { token: adminToken, body: { ...base, ...patch } });
    assert.equal(r.status, status, label);
  }
  assert.equal((await call("POST", "/api/auth/login", { body: { email: { $ne: "" }, password: { $ne: "" } } })).status, 401);
});

test("admin can edit, search and filter accounts; admin accounts are protected", async () => {
  const edit = await call("PATCH", `/api/admin/users/${accountsByRole.other.id}`, { token: adminToken, body: { fullName: "Renamed Other", phone: "9000011111" } });
  assert.equal(edit.status, 200);
  assert.equal(edit.body.data.user.fullName, "Renamed Other");
  const byName = await call("GET", "/api/admin/users?search=renamed", { token: adminToken });
  assert.equal(byName.body.data.users.length, 1);
  const byRole = await call("GET", "/api/admin/users?role=manager&status=active", { token: adminToken });
  assert.ok(byRole.body.data.users.every((u) => u.role === "manager" && u.isActive));
  const regexAttack = await call("GET", "/api/admin/users?search=.*", { token: adminToken });
  assert.equal(regexAttack.status, 200);
  assert.equal(regexAttack.body.data.total, 0, "search text must be escaped, not treated as a regex");
  const me = (await call("GET", "/api/auth/me", { token: adminToken })).body.data.user;
  assert.equal((await call("PATCH", `/api/admin/users/${me.id}`, { token: adminToken, body: { fullName: "Changed Admin" } })).status, 403);
  assert.equal((await call("POST", `/api/admin/users/${me.id}/deactivate`, { token: adminToken })).status, 403);
  assert.equal((await call("POST", `/api/admin/users/${me.id}/reset-password`, { token: adminToken, body: {} })).status, 403);
});

test("8 & 9. deactivation blocks login and kills existing sessions, even after re-activation", async () => {
  const sales = accountsByRole.sales_executive;
  assert.equal((await call("GET", "/api/auth/me", { token: sales.token })).status, 200);
  const off = await call("POST", `/api/admin/users/${sales.id}/deactivate`, { token: adminToken });
  assert.equal(off.status, 200);
  assert.equal(off.body.data.user.isActive, false);
  assert.equal((await call("GET", "/api/auth/me", { token: sales.token })).status, 401);
  assert.equal((await call("GET", "/api/leads/assigned/me", { token: sales.token })).status, 401);
  const blocked = await login(sales.email, sales.password);
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.error, "ACCOUNT_DEACTIVATED");
  assert.equal((await login(sales.email, "wrong-password-1")).status, 401, "a wrong password must not reveal account status");
  assert.equal((await call("POST", `/api/admin/users/${sales.id}/activate`, { token: adminToken })).status, 200);
  assert.equal((await call("GET", "/api/auth/me", { token: sales.token })).status, 401, "token from before deactivation stays dead");
  sales.token = await tokenOf(sales.email, sales.password);
  assert.equal((await call("GET", "/api/auth/me", { token: sales.token })).status, 200);
});

test("15. admin password reset: old password and sessions die, new temporary password forces a change", async () => {
  const mgr = accountsByRole.manager;
  const oldToken = await tokenOf(mgr.email, mgr.password);
  const reset = await call("POST", `/api/admin/users/${mgr.id}/reset-password`, { token: adminToken, body: {} });
  assert.equal(reset.status, 200);
  const temp = reset.body.data.temporaryPassword;
  assert.ok(temp && temp !== mgr.password);
  assert.ok(!JSON.stringify(reset.body).includes(mgr.password), "previous password is never shown");
  assert.equal((await call("GET", "/api/auth/me", { token: oldToken })).status, 401);
  assert.equal((await login(mgr.email, mgr.password)).status, 401);
  const fresh = await login(mgr.email, temp);
  assert.equal(fresh.status, 200);
  assert.equal(fresh.body.data.user.must_change_password, true);
  assert.equal((await call("GET", "/api/activity-logs", { token: fresh.body.data.token })).status, 403);
  const change = await call("POST", "/api/auth/change-password", { token: fresh.body.data.token, body: { currentPassword: temp, newPassword: "Manager-Final-Pass-9" } });
  assert.equal(change.status, 200);
  mgr.password = "Manager-Final-Pass-9";
  mgr.token = change.body.data.token;
  assert.equal((await call("GET", "/api/activity-logs", { token: mgr.token })).status, 200, "forced change returns a working token");
  const wrongCurrent = await call("POST", "/api/auth/change-password", { token: mgr.token, body: { currentPassword: "not-it", newPassword: "Another-Pass-77" } });
  assert.equal(wrongCurrent.status, 401);
  // an admin-supplied password is validated too
  assert.equal((await call("POST", `/api/admin/users/${mgr.id}/reset-password`, { token: adminToken, body: { password: "short" } })).status, 400);
});

test("legacy /api/users admin writes (existing Sales Team page) still work and are audited; managers are refused", async () => {
  const created = await call("POST", "/api/users", { token: adminToken, body: { fullName: "Legacy Sales", email: "legacy@skylant.test", phone: "9000022222", password: "Legacy-Pass-123", role: "sales_executive" } });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = created.body.data.id;
  assert.equal((await call("PATCH", `/api/users/${id}`, { token: adminToken, body: { fullName: "Legacy Sales Edited", email: "legacy@skylant.test", phone: "9000033333" } })).status, 200);
  assert.equal((await call("DELETE", `/api/users/${id}`, { token: adminToken })).status, 200);
  assert.equal((await login("legacy@skylant.test", "Legacy-Pass-123")).status, 403);
  assert.equal((await call("DELETE", `/api/users/${id}`, { token: accountsByRole.manager.token })).status, 403);
});

test("accounts created before this change (no new fields) still sign in and old-style tokens still verify", async () => {
  await mongoose.connect(`${MONGO}/${DB_NAME}`);
  const bcrypt = require("bcryptjs");
  const { insertedId } = await mongoose.connection.collection("users").insertOne({ fullName: "Old Manager", email: "old@skylant.test", passwordHash: await bcrypt.hash("Old-Account-Pass-1", 10), role: "manager", isActive: true, createdAt: new Date(), updatedAt: new Date() });
  const r = await login("old@skylant.test", "Old-Account-Pass-1");
  assert.equal(r.status, 200);
  assert.equal(r.body.data.user.must_change_password, false);
  assert.equal((await call("GET", "/api/activity-logs", { token: r.body.data.token })).status, 200);
  const legacyToken = jwt.sign({ sub: String(insertedId), role: "manager", sessionId: "000000000000000000000000" }, JWT_SECRET, { expiresIn: "1h" });
  assert.equal((await call("GET", "/api/auth/me", { token: legacyToken })).status, 200);
  await mongoose.disconnect();
});

test("audit log records account actions without any password", async () => {
  const r = await call("GET", "/api/admin/users/audit-log?limit=200", { token: adminToken });
  assert.equal(r.status, 200);
  const actions = new Set(r.body.data.map((row) => row.action));
  for (const action of ["account_created", "account_updated", "account_deactivated", "account_activated", "password_reset"]) assert.ok(actions.has(action), `missing audit action ${action}`);
  const text = JSON.stringify(r.body);
  for (const secret of ["Chosen-Pass-1", "Legacy-Pass-123", "Manager-Final-Pass-9", "New-Pass-"]) assert.ok(!text.includes(secret), "audit log must not contain passwords");
  assert.ok(!/Chosen-Pass|Legacy-Pass|temporaryPassword/.test(serverLog), "server logs must not contain passwords");
});

test("login rate limiting returns 429 after repeated failures for one account", async () => {
  let last;
  for (let i = 0; i < 10; i += 1) last = await login("ratelimit@skylant.test", `wrong-password-${i}`);
  assert.equal(last.status, 429);
});
