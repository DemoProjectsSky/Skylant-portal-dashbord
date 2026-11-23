/**
 * Tracks which users are online (any open tab/socket). In-memory: correct for one server instance.
 * If the API is ever scaled to several instances, add the Socket.IO Redis adapter and move this to Redis.
 */
const sockets = new Map(); // userId -> Set(socketId)

function connect(userId, socketId) {
  const key = String(userId);
  const set = sockets.get(key) || new Set();
  const wasOffline = set.size === 0;
  set.add(socketId);
  sockets.set(key, set);
  return wasOffline;
}

function disconnect(userId, socketId) {
  const key = String(userId);
  const set = sockets.get(key);
  if (!set) return false;
  set.delete(socketId);
  if (set.size === 0) { sockets.delete(key); return true; }
  return false;
}

const isOnline = (userId) => sockets.has(String(userId));
const onlineIds = () => [...sockets.keys()];

module.exports = { connect, disconnect, isOnline, onlineIds };
