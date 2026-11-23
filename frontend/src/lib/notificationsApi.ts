import { apiRequest } from "./api";

export type AppNotification = { id: string; type: string; title: string; message?: string; entityType?: string; entityId?: string; sender?: { _id: string; fullName?: string }; readAt?: string | null; createdAt: string; metadata?: { conversationId?: string; messageId?: string; senderId?: string; navigationPath?: string; fileName?: string; action?: string } };
export type NotificationsResponse = { notifications: AppNotification[]; unreadCount: number };

export const getNotifications = () => apiRequest<NotificationsResponse>("/api/notifications");
export const markNotificationRead = (id: string) => apiRequest<AppNotification>(`/api/notifications/${encodeURIComponent(id)}/read`, { method: "PATCH" });
export const markAllNotificationsRead = () => apiRequest<{ updated: number }>("/api/notifications/read-all", { method: "PATCH" });

/** Where clicking a notification should take the person. Chat notifications open the sender's conversation. */
export function notificationTarget(item: AppNotification): string | null {
  if (item.type === "chat_message") {
    const senderId = item.metadata?.senderId || item.sender?._id;
    return senderId ? `/chat?user=${encodeURIComponent(senderId)}` : "/chat";
  }
  return item.metadata?.navigationPath ?? null;
}
