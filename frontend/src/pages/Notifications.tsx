import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCheck, MessageCircle, RefreshCw } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { getNotifications, markAllNotificationsRead, markNotificationRead, notificationTarget, type AppNotification } from "../lib/notificationsApi";
import { formatDateTime } from "../lib/dateFormat";
import { SkeletonList } from "../components/ui/Skeleton";
import { useToast } from "../components/ui/useToast";
import "./notifications.css";

const FILTERS = [["all", "All"], ["unread", "Unread"], ["chat", "Chat"]] as const;

export default function Notifications() {
  const navigate = useNavigate();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>("all");
  const query = useQuery({ queryKey: ["notifications"], queryFn: getNotifications, refetchInterval: 30_000 });
  const items = useMemo(() => query.data?.notifications ?? [], [query.data]);
  const unreadCount = query.data?.unreadCount ?? 0;
  const visible = useMemo(() => items.filter((item) => filter === "all" || (filter === "unread" && !item.readAt) || (filter === "chat" && item.type === "chat_message")), [items, filter]);

  const markOne = useMutation({ mutationFn: markNotificationRead, onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["notifications"] }) });
  const markAll = useMutation({
    mutationFn: markAllNotificationsRead,
    onSuccess: () => { toast.success("All notifications marked as read"); void queryClient.invalidateQueries({ queryKey: ["notifications"] }); },
    onError: () => toast.error("Could not mark notifications as read"),
  });

  const open = (item: AppNotification) => {
    if (!item.readAt) markOne.mutate(item.id);
    const target = notificationTarget(item);
    if (target) navigate(target);
  };

  return <div className="module-page notifications-page">
    <div className="page-heading-row">
      <div><span className="page-kicker">SYSTEM</span><h2>Notifications</h2><p>Updates and messages for your workspace.</p></div>
      <div className="heading-actions">
        <button className="secondary-button" onClick={() => markAll.mutate()} disabled={!unreadCount || markAll.isPending}><CheckCheck size={16} /> Mark all read</button>
        <button className="secondary-button" onClick={() => void query.refetch()} disabled={query.isFetching}><RefreshCw size={16} className={query.isFetching ? "spin" : ""} /> Refresh</button>
      </div>
    </div>
    {query.isError && <div className="daily-report-error" role="alert">Unable to load notifications.<button onClick={() => void query.refetch()}>Retry</button></div>}
    <div className="notification-tabs" role="tablist">{FILTERS.map(([value, label]) => <button role="tab" aria-selected={filter === value} className={filter === value ? "active" : ""} key={value} onClick={() => setFilter(value)}>{label}{value === "unread" && unreadCount ? ` (${unreadCount})` : ""}</button>)}</div>
    <section className="panel notification-list-page">
      {query.isLoading ? <SkeletonList rows={6} /> : visible.length ? visible.map((item) => <button className={`notification-page-item ${item.readAt ? "read" : "unread"}`} key={item.id} onClick={() => open(item)}>
        <span className="notification-icon">{item.type === "chat_message" ? <MessageCircle size={17} /> : <Bell size={17} />}</span>
        <span><strong>{item.title}</strong><small>{item.message}</small><em>{formatDateTime(item.createdAt)}</em></span>
      </button>) : <div className="empty-state-panel"><Bell size={25} /><strong>{filter === "all" ? "You are all caught up" : "Nothing here"}</strong><span>New messages and workspace updates will appear here.</span></div>}
    </section>
  </div>;
}
