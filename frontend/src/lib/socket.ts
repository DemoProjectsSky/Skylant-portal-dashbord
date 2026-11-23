import { io, type Socket } from "socket.io-client";
import { apiUrl } from "./api";

/** Creates the real-time connection. Starts with WebSocket and falls back to long-polling if a proxy blocks it. */
export function createChatSocket(token: string): Socket {
  return io(apiUrl, { auth: { token }, transports: ["websocket", "polling"], reconnectionDelayMax: 10_000 });
}
