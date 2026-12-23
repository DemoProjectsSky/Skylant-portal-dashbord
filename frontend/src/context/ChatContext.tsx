import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Socket } from "socket.io-client";
import { createChatSocket } from "../lib/socket";
import { getChatUnreadCount, type ChatMessage } from "../lib/chatApi";
import { DATA_CHANGED_EVENT } from "../hooks/useLiveRefresh";
import { getToken } from "../lib/api";

import { ChatContext, type ChatContextValue, type Events, type Handler } from "./chatStore";

/**
 * Owns the single Socket.IO connection of the dashboard. Everything that needs live chat data
 * (Chat page, sidebar badge, header badge) reads it from here, so we never open two sockets.
 */
export function ChatProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const socketRef = useRef<Socket | null>(null);
  const listeners = useRef(new Map<string, Set<(payload: never) => void>>());
  const [connected, setConnected] = useState(false);
  const [online, setOnline] = useState<Set<string>>(new Set());

  // Unread badge: pushed by the socket, with a polling safety net (fast when the socket is down).
  const unread = useQuery({ queryKey: ["chat", "unread"], queryFn: getChatUnreadCount, refetchInterval: connected ? 60_000 : 8_000, refetchIntervalInBackground: false });

  useEffect(() => {
    const token = getToken();
    if (!token) return undefined;
    const socket = createChatSocket(token);
    socketRef.current = socket;

    const refreshLists = () => {
      void queryClient.invalidateQueries({ queryKey: ["chat", "unread"] });
      void queryClient.invalidateQueries({ queryKey: ["chat", "conversations"] });
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    };
    const fanOut = (event: string, payload: unknown) => listeners.current.get(event)?.forEach((handler) => (handler as (value: unknown) => void)(payload));

    socket.on("connect", () => { setConnected(true); refreshLists(); }); // after a reconnect, catch up on anything missed
    socket.on("disconnect", () => setConnected(false));
    socket.on("connect_error", () => setConnected(false));
    socket.on("presence:list", (ids: string[]) => setOnline(new Set(ids)));
    socket.on("presence", ({ userId, online: isOnline }: { userId: string; online: boolean }) => setOnline((current) => { const next = new Set(current); if (isOnline) next.add(userId); else next.delete(userId); return next; }));
    socket.on("message:new", (message: ChatMessage) => { fanOut("message:new", message); refreshLists(); });
    socket.on("message:read", (payload) => { fanOut("message:read", payload); void queryClient.invalidateQueries({ queryKey: ["chat", "conversations"] }); });
    socket.on("conversation:read", refreshLists);
    socket.on("typing", (payload) => fanOut("typing", payload));
    socket.on("data:changed", () => {
      window.dispatchEvent(new Event(DATA_CHANGED_EVENT));
      void queryClient.invalidateQueries({ queryKey: ["profile"] });
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    });

    return () => { socket.removeAllListeners(); socket.close(); socketRef.current = null; setConnected(false); };
  }, [queryClient]);

  const subscribe = useCallback(<K extends keyof Events>(event: K, handler: Handler<K>) => {
    const set = listeners.current.get(event) ?? new Set();
    set.add(handler as (payload: never) => void);
    listeners.current.set(event, set);
    return () => { set.delete(handler as (payload: never) => void); };
  }, []);
  const sendTyping = useCallback((to: string, isTyping: boolean) => { socketRef.current?.emit("typing", { to, isTyping }); }, []);
  const isOnline = useCallback((userId: string) => online.has(userId), [online]);

  const unreadTotal = unread.data?.count ?? 0;
  const value: ChatContextValue = { unreadTotal, connected, isOnline, sendTyping, subscribe };
  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}