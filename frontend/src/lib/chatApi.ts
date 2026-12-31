import { apiFetchBlob, apiRequest } from "./api";

export type ChatPerson = { _id: string; id: string; fullName: string; email?: string; role: string; domain?: string; online?: boolean };
export type ChatAttachment = { fileId: string; name: string; contentType: string; size: number; kind: "image" | "file" };
export type ChatMessage = {
  id: string; conversationId: string; senderId: string; senderName?: string; receiverId: string; content: string;
  attachment: ChatAttachment | null; clientId: string | null; isRead: boolean; readAt: string | null; createdAt: string;
  /** Browser-only state for optimistic sends. */
  status?: "sending" | "failed";
};
export type ChatConversation = { conversationId: string; person: ChatPerson; lastMessage: ChatMessage; unreadCount: number };
export type MessagePage = { conversationId: string; person: ChatPerson; messages: ChatMessage[]; hasMore: boolean };

export const MAX_MESSAGE_LENGTH = 4000;
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

const enc = encodeURIComponent;
export const getChatPeople = () => apiRequest<ChatPerson[]>("/api/chat/people");
export const getChatConversations = () => apiRequest<ChatConversation[]>("/api/chat/conversations");
export const getChatUnreadCount = () => apiRequest<{ count: number }>("/api/chat/unread-count");
export const getChatMessages = (userId: string, before?: string) => apiRequest<MessagePage>(`/api/chat/conversations/${enc(userId)}/messages${before ? `?before=${enc(before)}` : ""}`);
export const markChatRead = (userId: string) => apiRequest<{ updated: number }>(`/api/chat/conversations/${enc(userId)}/read`, { method: "PATCH" });
export const sendChatMessage = (userId: string, payload: { content: string; clientId: string; attachment?: { fileId: string } }) =>
  apiRequest<ChatMessage>(`/api/chat/conversations/${enc(userId)}/messages`, { method: "POST", body: JSON.stringify(payload), retries: 2 });
export const uploadChatAttachment = (userId: string, file: File) => {
  const form = new FormData();
  form.append("file", file);
  return apiRequest<ChatAttachment>(`/api/chat/conversations/${enc(userId)}/attachments`, { method: "POST", body: form, retries: 0 });
};
export const fetchChatAttachment = (fileId: string) => apiFetchBlob(`/api/chat/attachments/${enc(fileId)}`);
