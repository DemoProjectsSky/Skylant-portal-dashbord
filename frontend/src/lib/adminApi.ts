import { apiRequest } from "./api";

export type ManagedRole = "manager" | "sales_executive" | "other";
export type AccountRole = ManagedRole | "admin";
export type AccountRow = { id: string; fullName: string; email: string; phone: string; photoUrl?: string; role: AccountRole; domain?: string; isActive: boolean; mustChangePassword: boolean; createdAt: string };
export type AccountList = { users: AccountRow[]; total: number; page: number; pages: number };
export type AuditRow = { id: string; action: string; actor: string; target: string; targetRole: string; details: string; createdAt: string };
export type CredentialResult = { user: AccountRow; temporaryPassword: string | null };

const base = "/api/admin/users";
const json = (body: unknown) => JSON.stringify(body);

export const listAccounts = (filters: { search?: string; role?: string; status?: string; page?: number }) => {
  const query = new URLSearchParams();
  Object.entries({ ...filters, limit: 15 }).forEach(([key, value]) => { if (value !== undefined && value !== "") query.set(key, String(value)); });
  return apiRequest<AccountList>(`${base}?${query}`);
};
export const createAccount = (payload: { fullName: string; email: string; phone: string; photoUrl?: string; role: ManagedRole; domain?: string; password?: string }) => apiRequest<CredentialResult>(base, { method: "POST", body: json(payload), retries: 0 });
export const updateAccount = (id: string, payload: Partial<{ fullName: string; email: string; phone: string; photoUrl: string; role: ManagedRole; domain: string }>) => apiRequest<{ user: AccountRow }>(`${base}/${id}`, { method: "PATCH", body: json(payload), retries: 0 });
export const setAccountActive = (id: string, active: boolean) => apiRequest<{ user: AccountRow }>(`${base}/${id}/${active ? "activate" : "deactivate"}`, { method: "POST", retries: 0 });
export const resetAccountPassword = (id: string) => apiRequest<CredentialResult>(`${base}/${id}/reset-password`, { method: "POST", body: json({}), retries: 0 });
export const getAuditLog = () => apiRequest<AuditRow[]>(`${base}/audit-log?limit=15`);