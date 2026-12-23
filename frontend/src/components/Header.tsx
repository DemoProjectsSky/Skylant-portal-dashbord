import { Bell, Menu, MessageCircle } from "lucide-react";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useNavigate } from "react-router-dom";
import type { PortalProfile } from "../lib/roleApi";
import { getNotifications, markNotificationRead, notificationTarget, type AppNotification } from "../lib/notificationsApi";
import Avatar from "./Avatar";
import { useChat } from "../context/chatStore";

<<<<<<< HEAD
const titles: Record<string, string> = { "/dashboard": "Dashboard", "/sales-dashboard": "My Dashboard", "/workspace": "Meeting", "/leads": "Lead Management", "/sales-team": "Sales Team", "/colleges": "Colleges", "/programs": "Programs", "/daily-reports": "Daily Reports", "/follow-ups": "Follow-ups", "/chat": "Chat", "/reports": "Reports", "/excel-import": "Excel Import", "/excel-export": "Excel Export", "/settings": "Settings", "/notifications": "Notifications", "/groups-campus-ambassadors": "Groups & Campus Ambassadors" };
=======
const titles: Record<string, string> = { "/dashboard": "Dashboard", "/sales-dashboard": "My Dashboard", "/workspace": "My Workspace", "/leads": "Lead Management", "/sales-team": "Sales Team", "/colleges": "Colleges", "/programs": "Programs", "/daily-reports": "Daily Reports", "/follow-ups": "Follow-ups", "/chat": "Chat", "/reports": "Reports", "/excel-import": "Excel Import", "/excel-export": "Excel Export", "/settings": "Settings", "/notifications": "Notifications", "/groups-campus-ambassadors": "Groups & Campus Ambassadors" };
>>>>>>> origin/main
const roleLabels: Record<string, string> = { sales_executive: "Sales executive", other: "Other team member", admin: "Administrator", manager: "Manager" };

export default function Header({ onMenu, profile }: { onMenu: () => void; profile: PortalProfile }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { unreadTotal } = useChat();
  const [open, setOpen] = useState(false);
  // Shared cache entry with the Notifications page: one request serves both. Socket events refresh it instantly; polling is a slow safety net.
  const { data } = useQuery({ queryKey: ["notifications"], queryFn: getNotifications, refetchInterval: 30_000 });
  const notifications = data?.notifications ?? [];
  const unreadCount = data?.unreadCount ?? 0;
  const markRead = useMutation({ mutationFn: markNotificationRead, onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["notifications"] }) });

  const title = pathname.startsWith("/leads/") ? "Lead Management" : titles[pathname] ?? "Admin Portal";
  const displayName = profile.full_name?.trim() || "Team member";
  const initials = displayName.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase();
  const scope = profile.role === "sales_executive" ? "SALES TEAM" : profile.role === "other" ? "TEAM" : "MANAGEMENT";

  const openNotification = (notification: AppNotification) => {
    if (!notification.readAt) markRead.mutate(notification.id);
    setOpen(false);
    const target = notificationTarget(notification);
    if (target) navigate(target);
  };

  return <header className="topbar">
    <button className="icon-button menu-button" onClick={onMenu} aria-label="Open navigation"><Menu size={21} /></button>
    <div className="topbar-title"><span className="eyebrow">WORKSPACE / {scope}</span><h1>{title}</h1></div>
    <div className="topbar-actions">
      <Link to="/chat" className="icon-button header-icon notification-anchor" aria-label={unreadTotal ? `Chat, ${unreadTotal} unread messages` : "Chat"}>
        <MessageCircle size={19} />{unreadTotal > 0 && <b className="notification-count">{unreadTotal > 99 ? "99+" : unreadTotal}</b>}
      </Link>
      <div className="notification-anchor">
        <button className="icon-button header-icon" aria-label={unreadCount ? `Notifications, ${unreadCount} unread` : "Notifications"} aria-expanded={open} onClick={() => setOpen((value) => !value)}>
          <Bell size={19} />{unreadCount > 0 && <b className="notification-count">{unreadCount > 99 ? "99+" : unreadCount}</b>}
        </button>
        {open && <div className="notification-dropdown">
          <div className="notification-dropdown-head"><strong>Notifications</strong><button onClick={() => { setOpen(false); navigate("/notifications"); }}>View all</button></div>
          {notifications.length ? notifications.slice(0, 6).map((item) => <button key={item.id} className={`notification-item ${item.readAt ? "read" : "unread"}`} onClick={() => openNotification(item)}>
            <span className="notification-icon">{item.type === "chat_message" ? <MessageCircle size={15} /> : <Bell size={15} />}</span>
            <span><strong>{item.title}</strong><small>{item.message}</small><em>{new Date(item.createdAt).toLocaleString()}</em></span>
          </button>) : <div className="empty-state-panel"><strong>No notifications</strong></div>}
        </div>}
      </div>
      <div className="header-user"><Avatar photoUrl={profile.photo_url} initials={initials} /><div><strong>{displayName}</strong><span>{roleLabels[profile.role] ?? "Team member"}</span></div></div>
    </div>
  </header>;
}