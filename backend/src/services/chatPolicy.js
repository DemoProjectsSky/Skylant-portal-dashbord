/**
 * Who may chat with whom. One table, used by REST routes AND Socket.IO so the rules can never drift apart.
 *
 *   admin, manager   -> everyone
 *   sales_executive  -> admin, manager
 *   other            -> admin, manager, other
 *
 * (The portal has no "campus admin" or "group ambassador" login roles; ambassadors are records on a Group, not users.)
 */
const CHAT_ROLES = ["admin", "manager", "sales_executive", "other"];
const ALLOWED_PEERS = {
  admin: CHAT_ROLES,
  manager: CHAT_ROLES,
  sales_executive: ["admin", "manager"],
  other: ["admin", "manager", "other"],
};

const peerRolesFor = (role) => ALLOWED_PEERS[role] || [];
const canChat = (userRole, peerRole) => peerRolesFor(userRole).includes(peerRole);
const conversationIdFor = (a, b) => [String(a), String(b)].sort().join(":");

module.exports = { CHAT_ROLES, peerRolesFor, canChat, conversationIdFor };
