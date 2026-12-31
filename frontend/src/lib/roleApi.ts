import type { ManagerLead } from "./managerApi";
import { apiRequest } from "./api";
import { queryClient } from "./queryClient";

export type PortalRole = "admin" | "manager" | "sales_executive" | "other";

export type PortalProfile = {
  id: string;
  full_name?: string | null;
  email?: string | null;
  phone?: string | null;
  photo_url?: string;
  role: PortalRole;
  domain?: string;
  is_active?: boolean;
  must_change_password?: boolean;
};

export type SalesOverview = {
  summary: { totalLeads: number; statusCounts: Record<string, number> };
  leads: ManagerLead[];
};

/** Loads the signed-in user from the API. Returns null when there is no valid session. */
export async function fetchCurrentProfile(): Promise<PortalProfile | null> {
  if (!window.localStorage.getItem("skylant-auth-token")) return null;
  try {
    const data = await apiRequest<{ user: PortalProfile }>("/api/auth/me", { skipAuthRedirect: true, retries: 5 });
    return data.user ?? null;
  } catch (error) {
    // Only a real "not signed in" answer ends the session; a network blip must not log the person out.
    if (error instanceof Error && "status" in error && (error as { status: number }).status === 401) return null;
    throw error;
  }
}

/** The query key is tied to the token, so a new login never sees the previous person's cached profile. */
export const profileQueryKey = () => ["profile", window.localStorage.getItem("skylant-auth-token")] as const;
/** Cached for 5 minutes and de-duplicated: many components can call this at once and only one request is made. */
export const getCurrentProfile = () => queryClient.fetchQuery({ queryKey: profileQueryKey(), queryFn: fetchCurrentProfile, staleTime: 5 * 60_000 });

export const getSalesOverview = async () => {
  const leads = await apiRequest<ManagerLead[]>("/api/leads/assigned/me");
  return { summary: { totalLeads: leads.length, statusCounts: leads.reduce<Record<string, number>>((counts, lead) => { const status = lead.status ?? "UNKNOWN"; counts[status] = (counts[status] ?? 0) + 1; return counts; }, {}) }, leads };
};

export const updateSalesLead = (id: string, updates: Pick<ManagerLead, "status" | "next_follow_up" | "last_contact">) =>
  apiRequest<ManagerLead>(`/api/leads/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(updates) });