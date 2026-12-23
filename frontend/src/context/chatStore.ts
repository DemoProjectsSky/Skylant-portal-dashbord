import { createContext, useContext } from "react";
import type { ChatMessage } from "../lib/chatApi";

export type Events = {
  "message:new": ChatMessage;
  "message:read": { conversationId: string; readerId: string; readAt: string };
  typing: { from: string; isTyping: boolean };
};
export type Handler<K extends keyof Events> = (payload: Events[K]) => void;

export type ChatContextValue = {
  /** Unread messages across all conversations (sidebar + header badges). */
  unreadTotal: number;
  /** True while the WebSocket is connected; otherwise the app polls. */
  connected: boolean;
  isOnline: (userId: string) => boolean;
  sendTyping: (to: string, isTyping: boolean) => void;
  subscribe: <K extends keyof Events>(event: K, handler: Handler<K>) => () => void;
};

export const ChatContext = createContext<ChatContextValue | null>(null);

export function useChat(): ChatContextValue {
  const context = useContext(ChatContext);
  if (!context) throw new Error("useChat must be used inside <ChatProvider>");
  return context;
}
