import type { PortalProfile, PortalRole } from "./roleApi";
import { apiRequest, apiUrl } from "./api";

export { apiUrl };
export type AuthResponse = { token: string; user: PortalProfile };

// There is no sign-up call: employee accounts are created by an administrator (see adminApi.ts).
// The role is never sent: the server reads it from the verified account.
// Login must show "wrong password" instead of redirecting on 401, hence skipAuthRedirect.
export const signIn = (payload: { email: string; password: string }) =>
  apiRequest<AuthResponse>("/api/auth/login", { method: "POST", body: JSON.stringify(payload), skipAuthRedirect: true, retries: 3 });

/** Used for the forced "choose your own password" step after a temporary password. Returns a fresh token. */
export const changeOwnPassword = (payload: { currentPassword: string; newPassword: string }) =>
  apiRequest<Partial<AuthResponse>>("/api/auth/change-password", { method: "POST", body: JSON.stringify(payload), skipAuthRedirect: true, retries: 0 });

/** Where each role lands after signing in. The three team routes are the existing dashboards, unchanged. */
export const homeRouteFor = (role: PortalRole) => (role === "sales_executive" ? "/sales-dashboard" : role === "other" ? "/workspace" : role === "admin" ? "/admin/accounts" : "/dashboard");

export function saveSession(response: AuthResponse) {
  window.localStorage.setItem("skylant-auth-token", response.token);
  window.localStorage.setItem("skylant-user", JSON.stringify(response.user));
}

export function clearSession() {
  window.localStorage.removeItem("skylant-auth-token");
  window.localStorage.removeItem("skylant-user");
}
