import { apiRequest } from "./api";

/** What the public invitation page shows. */
export type ReferralPublicContext = {
  referralCode: string;
  slug: string;
  referralUrl: string;
  sender: { name: string; role: string; photoUrl: string | null };
  message: string;
  imageUrl: string | null;
  group: { id?: string; groupName?: string; collegeName?: string; city?: string; state?: string; program?: string; batch?: string; mode?: string; status?: string } | null;
  progress: { registrations: number; target: number; percent: number };
};

/** An invitation link as the sender manages it. */
export type ReferralLink = {
  _id: string;
  referralCode: string;
  referralUrl: string;
  slug: string;
  status: "active" | "inactive";
  groupId: string;
  senderName: string;
  senderRole: string;
  senderPhotoUrl: string;
  senderPhotoAbsoluteUrl: string | null;
  groupName: string;
  collegeName: string;
  shareMessage: string;
  shareImageUrl: string;
  shareImageAbsoluteUrl: string | null;
  clicks: number;
  registrations?: number;
  progress?: { registrations: number; target: number; percent: number; viaThisLink: number };
};
export type ReferralEdit = Partial<Pick<ReferralLink, "senderName" | "senderRole" | "senderPhotoUrl" | "shareMessage" | "shareImageUrl" | "status">>;

const enc = encodeURIComponent;

// ---- public (no login) ----
export const getReferralContext = (slug: string) => apiRequest<ReferralPublicContext>(`/api/public/referrals/${enc(slug)}`, { skipAuthRedirect: true });
export const trackReferralView = (slug: string) => apiRequest<unknown>(`/api/public/referrals/${enc(slug)}/click`, { method: "POST", skipAuthRedirect: true, retries: 0 }).catch(() => undefined);
export const submitRegistration = (payload: Record<string, string | number | undefined>) =>
  apiRequest<{ id: string; fullName: string; groupName: string; progress: ReferralPublicContext["progress"] }>("/api/public/registrations", { method: "POST", body: JSON.stringify(payload), skipAuthRedirect: true, retries: 3 });

// ---- sender (logged in) ----
/** Returns the caller's link for this group, creating it with sensible defaults the first time. */
export const getOrCreateGroupLink = (groupId: string) => apiRequest<ReferralLink>(`/api/referrals/for-group/${enc(groupId)}`, { method: "POST", retries: 2 });
export const updateReferral = (id: string, edit: ReferralEdit) => apiRequest<ReferralLink>(`/api/referrals/${enc(id)}`, { method: "PATCH", body: JSON.stringify(edit) });
export const uploadShareImage = (file: File) => {
  const form = new FormData();
  form.append("image", file);
  return apiRequest<{ url: string; absoluteUrl: string }>("/api/referrals/images", { method: "POST", body: form, retries: 0 });
};
