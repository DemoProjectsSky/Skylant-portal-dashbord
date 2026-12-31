import { apiRequest } from "./api";
export { OTHER_TEAM_DOMAINS } from "./teamDomains";

export type OtherTeamTask = {
  id: string;
  title: string;
  description: string;
  domain: string;
  assignedTo: { id: string; fullName: string; email: string } | null;
  assignedBy: { id: string; fullName: string } | null;
  dueDate: string | null;
  status: "pending" | "completed";
  completedAt: string | null;
  createdAt: string;
};

export type OtherTeamMember = { id: string; fullName: string; email: string; domain: string };

export const getOtherTeamTasks = () => apiRequest<OtherTeamTask[]>("/api/other-team-tasks");
export const getOtherTeamMembers = () => apiRequest<OtherTeamMember[]>("/api/other-team-tasks/members");
export const assignOtherTeamTask = (payload: { title: string; description: string; domain: string; assignedTo: string; dueDate?: string }) =>
  apiRequest<OtherTeamTask>("/api/other-team-tasks", { method: "POST", body: JSON.stringify(payload) });
export const completeOtherTeamTask = (id: string) =>
  apiRequest<OtherTeamTask>(`/api/other-team-tasks/${encodeURIComponent(id)}/complete`, { method: "PATCH" });
