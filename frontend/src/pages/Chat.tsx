import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, MessageSquare, Search, Wifi, WifiOff } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { useChat } from "../context/chatStore";
import { useProfile } from "../context/ProfileContext";
import {
  getChatConversations, getChatMessages, getChatPeople, markChatRead, sendChatMessage, uploadChatAttachment,
  type ChatConversation, type ChatMessage, type ChatPerson, type MessagePage,
} from "../lib/chatApi";
import { SkeletonList, SkeletonMessages } from "../components/ui/Skeleton";
import { useToast } from "../components/ui/useToast";
import MessageBubble from "../components/chat/MessageBubble";
import Composer from "../components/chat/Composer";
import "./chat.css";

const ROLE_LABEL: Record<string, string> = { admin: "Admin", manager: "Manager", sales_executive: "Sales executive", other: "Team member" };
const personLabel = (person: ChatPerson) => person.role === "other" ? person.domain?.trim() || ROLE_LABEL.other : ROLE_LABEL[person.role] ?? person.role;
const initials = (name: string) => name.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase();
const newClientId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

function dayLabel(iso: string) {
  const date = new Date(iso);
  const today = new Date();
  const yesterday = new Date(); yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return "Today";
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return date.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short", year: date.getFullYear() === today.getFullYear() ? undefined : "numeric" });
}
function listTime(iso: string) {
  const date = new Date(iso);
  return date.toDateString() === new Date().toDateString() ? date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : date.toLocaleDateString([], { day: "numeric", month: "short" });
}

function Avatar({ name, online }: { name: string; online?: boolean }) {
  return <span className="chat-avatar" aria-hidden="true">{initials(name)}{online !== undefined && <i className={online ? "dot online" : "dot"} />}</span>;
}

export default function Chat() {
  const profile = useProfile();
  const me = profile.id;
  const toast = useToast();
  const queryClient = useQueryClient();
  const chat = useChat();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState("");
  const [pending, setPending] = useState<ChatMessage[]>([]); // optimistic / failed messages that are not on the server yet
  const [older, setOlder] = useState<ChatMessage[]>([]);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [typingFrom, setTypingFrom] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const typingExpiry = useRef<number | undefined>(undefined);
  const retryFiles = useRef(new Map<string, File | null>()); // files of unsent messages, kept so Retry can upload them again

  // ---- who is open: ?user=<id> (new) or ?conversation=<a:b> (old notification links) ----
  const isDesktop = useSyncExternalStore((notify) => { const query = window.matchMedia("(min-width: 861px)"); query.addEventListener("change", notify); return () => query.removeEventListener("change", notify); }, () => window.matchMedia("(min-width: 861px)").matches, () => true);
  const requestedId = useMemo(() => {
    const direct = params.get("user");
    if (direct) return direct;
    const legacy = params.get("conversation");
    return legacy ? legacy.split(":").find((part) => part && part !== me) ?? null : null;
  }, [params, me]);
  const select = useCallback((id: string | null) => {
    setParams(id ? { user: id } : {}, { replace: true });
    setPending([]); setOlder([]); setTypingFrom(null); stickToBottom.current = true;
  }, [setParams]);

  // ---- data ----
  const people = useQuery({ queryKey: ["chat", "people"], queryFn: getChatPeople, staleTime: 60_000 });
  const conversations = useQuery({ queryKey: ["chat", "conversations"], queryFn: getChatConversations, refetchInterval: chat.connected ? 60_000 : 5_000 });

  // Desktop convenience: with nothing chosen, show the most recent conversation. Phones start on the list.
  const activeId = requestedId ?? (isDesktop ? conversations.data?.[0]?.person._id ?? null : null);
  const thread = useQuery({ queryKey: ["chat", "thread", activeId], queryFn: () => getChatMessages(activeId!), enabled: Boolean(activeId), refetchInterval: chat.connected ? false : 4_000 });

  const conversationByPerson = useMemo(() => new Map((conversations.data ?? []).map((item) => [item.person._id, item])), [conversations.data]);
  const rows = useMemo(() => {
    const known = new Map<string, ChatPerson>((people.data ?? []).map((person) => [person._id, person]));
    (conversations.data ?? []).forEach((item) => known.set(item.person._id, item.person)); // keeps old chats visible even if the person is no longer listed
    const term = search.trim().toLowerCase();
    return [...known.values()]
      .filter((person) => !term || person.fullName.toLowerCase().includes(term) || personLabel(person).toLowerCase().includes(term))
      .map((person) => ({ person, conversation: conversationByPerson.get(person._id) as ChatConversation | undefined }))
      .sort((a, b) => (b.conversation ? new Date(b.conversation.lastMessage.createdAt).getTime() : 0) - (a.conversation ? new Date(a.conversation.lastMessage.createdAt).getTime() : 0) || a.person.fullName.localeCompare(b.person.fullName));
  }, [people.data, conversations.data, conversationByPerson, search]);

  const activePerson = thread.data?.person ?? rows.find((row) => row.person._id === activeId)?.person ?? null;

  // ---- merge server + older + pending into one ordered list ----
  const messages = useMemo(() => {
    const server = thread.data?.messages ?? [];
    const seen = new Set<string>();
    const all: ChatMessage[] = [];
    for (const message of [...older, ...server]) {
      if (seen.has(message.id)) continue;
      seen.add(message.id);
      all.push(message);
    }
    const clientIds = new Set(all.map((message) => message.clientId).filter(Boolean));
    for (const message of pending) if (!message.clientId || !clientIds.has(message.clientId)) all.push(message);
    return all.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  }, [thread.data, older, pending]);

  // ---- live events ----
  useEffect(() => chat.subscribe("message:new", (message) => {
    const peerId = message.senderId === me ? message.receiverId : message.senderId;
    queryClient.setQueryData<MessagePage>(["chat", "thread", peerId], (page) => page && !page.messages.some((item) => item.id === message.id) ? { ...page, messages: [...page.messages, message] } : page);
    if (message.senderId !== me && message.senderId === activeId) setTypingFrom(null);
  }), [chat, queryClient, me, activeId]);
  useEffect(() => chat.subscribe("message:read", ({ conversationId, readerId, readAt }) => {
    queryClient.setQueryData<MessagePage>(["chat", "thread", readerId], (page) => page ? { ...page, messages: page.messages.map((item) => item.conversationId === conversationId && item.senderId === me && !item.isRead ? { ...item, isRead: true, readAt } : item) } : page);
  }), [chat, queryClient, me]);
  useEffect(() => chat.subscribe("typing", ({ from, isTyping }) => {
    if (from !== activeId) return;
    window.clearTimeout(typingExpiry.current);
    setTypingFrom(isTyping ? from : null);
    if (isTyping) typingExpiry.current = window.setTimeout(() => setTypingFrom(null), 4000);
  }), [chat, activeId]);

  // ---- read receipts: mark as read while the conversation is open and the tab is visible ----
  const unreadIncoming = messages.some((message) => message.senderId === activeId && !message.isRead);
  useEffect(() => {
    if (!activeId || !unreadIncoming || document.hidden) return;
    const timer = window.setTimeout(() => {
      void markChatRead(activeId).then(() => {
        queryClient.setQueryData<MessagePage>(["chat", "thread", activeId], (page) => page ? { ...page, messages: page.messages.map((item) => item.senderId === activeId ? { ...item, isRead: true } : item) } : page);
        void queryClient.invalidateQueries({ queryKey: ["chat", "conversations"] });
        void queryClient.invalidateQueries({ queryKey: ["chat", "unread"] });
        void queryClient.invalidateQueries({ queryKey: ["notifications"] });
      }).catch(() => undefined);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [activeId, unreadIncoming, queryClient]);

  // ---- auto-scroll: follow new messages unless the person scrolled up to read history ----
  useEffect(() => {
    const box = scroller.current;
    if (box && stickToBottom.current) box.scrollTop = box.scrollHeight;
  }, [messages.length, typingFrom, activeId, thread.isSuccess]);
  const onScroll = () => {
    const box = scroller.current;
    if (box) stickToBottom.current = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  };

  // ---- keep the layout above the on-screen keyboard (phones) ----
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return undefined;
    const apply = () => document.documentElement.style.setProperty("--chat-vh", `${viewport.height}px`);
    apply();
    viewport.addEventListener("resize", apply);
    return () => { viewport.removeEventListener("resize", apply); document.documentElement.style.removeProperty("--chat-vh"); };
  }, []);

  // ---- sending (optimistic, idempotent retry) ----
  const deliver = useCallback(async (draft: ChatMessage, file: File | null) => {
    if (!activeId) return;
    try {
      let attachment: { fileId: string } | undefined;
      let attachmentMeta = draft.attachment;
      if (file) {
        const uploaded = await uploadChatAttachment(activeId, file);
        attachment = { fileId: uploaded.fileId };
        attachmentMeta = uploaded;
      }
      const sent = await sendChatMessage(activeId, { content: draft.content, clientId: draft.clientId!, attachment });
      queryClient.setQueryData<MessagePage>(["chat", "thread", activeId], (page) => page && !page.messages.some((item) => item.id === sent.id) ? { ...page, messages: [...page.messages, { ...sent, attachment: sent.attachment ?? attachmentMeta }] } : page);
      setPending((current) => current.filter((item) => item.clientId !== draft.clientId));
      void queryClient.invalidateQueries({ queryKey: ["chat", "conversations"] });
    } catch (error) {
      setPending((current) => current.map((item) => item.clientId === draft.clientId ? { ...item, status: "failed" } : item));
      toast.error(error instanceof Error ? error.message : "Message could not be sent");
    }
  }, [activeId, queryClient, toast]);

  const send = (content: string, file: File | null) => {
    if (!activeId) return;
    const draft: ChatMessage = {
      id: `pending-${newClientId()}`, clientId: newClientId(), conversationId: "", senderId: me, receiverId: activeId, content,
      attachment: file ? { fileId: "", name: file.name, contentType: file.type || "application/octet-stream", size: file.size, kind: "file" } : null,
      isRead: false, readAt: null, createdAt: new Date().toISOString(), status: "sending",
    };
    stickToBottom.current = true;
    // Pending image previews cannot load from the server yet, so show them as a plain file chip until delivered.
    setPending((current) => [...current, draft]);
    retryFiles.current.set(draft.clientId!, file);
    void deliver(draft, file);
  };
  const retry = (message: ChatMessage) => {
    setPending((current) => current.map((item) => item.clientId === message.clientId ? { ...item, status: "sending" } : item));
    void deliver(message, retryFiles.current.get(message.clientId!) ?? null);
  };
  const discard = (message: ChatMessage) => setPending((current) => current.filter((item) => item.clientId !== message.clientId));

  const loadOlder = async () => {
    if (!activeId || !messages.length) return;
    setLoadingOlder(true);
    try {
      const firstServerId = messages.find((message) => !message.status)?.id;
      if (!firstServerId) return;
      const page = await getChatMessages(activeId, firstServerId);
      const box = scroller.current;
      const previousHeight = box?.scrollHeight ?? 0;
      stickToBottom.current = false;
      setOlder((current) => [...page.messages, ...current]);
      queryClient.setQueryData<MessagePage>(["chat", "thread", activeId], (data) => data ? { ...data, hasMore: page.hasMore } : data);
      window.requestAnimationFrame(() => { if (box) box.scrollTop = box.scrollHeight - previousHeight; }); // keep the reading position
    } catch { toast.error("Could not load earlier messages"); } finally { setLoadingOlder(false); }
  };

  // ---- render ----
  const showEmptyPeople = people.isSuccess && !rows.length && !search;
  const dated = useMemo(() => messages.map((message, index) => { const label = dayLabel(message.createdAt); return { message, label, first: index === 0 || dayLabel(messages[index - 1].createdAt) !== label }; }), [messages]);

  return <div className={`chat2 ${activeId ? "has-active" : ""}`}>
    <aside className="chat2-list" aria-label="Conversations">
      <div className="chat2-list-head">
        <h2>Messages</h2>
        <span className={`chat-live ${chat.connected ? "on" : ""}`} title={chat.connected ? "Live updates on" : "Reconnecting — checking for new messages every few seconds"}>{chat.connected ? <Wifi size={14} /> : <WifiOff size={14} />}{chat.connected ? "Live" : "Reconnecting"}</span>
      </div>
      <label className="chat2-search"><Search size={16} /><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search people" aria-label="Search people" /></label>
      <div className="chat2-people">
        {people.isLoading && !rows.length ? <SkeletonList rows={7} /> : null}
        {people.isError && !rows.length ? <div className="chat-state" role="alert"><strong>Couldn’t load your contacts</strong><span>Please check your connection.</span><button className="secondary-button" onClick={() => void people.refetch()}>Try again</button></div> : null}
        {showEmptyPeople && <div className="chat-state"><MessageSquare size={26} /><strong>No one to chat with yet</strong><span>People you are allowed to message will appear here.</span></div>}
        {!people.isLoading && !showEmptyPeople && !rows.length && <div className="chat-state"><strong>No matches</strong><span>Try a different name.</span></div>}
        {rows.map(({ person, conversation }) => {
          const last = conversation?.lastMessage;
          const preview = person.role === "other" ? personLabel(person) : last ? `${last.senderId === me ? "You: " : ""}${last.content || (last.attachment ? `📎 ${last.attachment.name}` : "")}` : personLabel(person);
          return <button key={person._id} className={`chat2-person ${person._id === activeId ? "active" : ""}`} onClick={() => select(person._id)} aria-current={person._id === activeId}>
            <Avatar name={person.fullName} online={chat.isOnline(person._id)} />
            <span className="chat2-person-text"><strong>{person.fullName}</strong><small>{preview}</small></span>
            <span className="chat2-person-meta">{last && <em>{listTime(last.createdAt)}</em>}{conversation && conversation.unreadCount > 0 && <b>{conversation.unreadCount > 99 ? "99+" : conversation.unreadCount}</b>}</span>
          </button>;
        })}
      </div>
    </aside>

    <section className="chat2-window" aria-label="Conversation">
      {!activeId || !activePerson ? <div className="chat-state chat-state-big">
        {activeId && thread.isLoading ? <SkeletonMessages /> : <><MessageSquare size={34} /><strong>Select a conversation</strong><span>Choose someone from the list to start chatting.</span></>}
      </div> : <>
        <header className="chat2-header">
          <button className="icon-button chat-back" onClick={() => select(null)} aria-label="Back to conversations"><ArrowLeft size={20} /></button>
          <Avatar name={activePerson.fullName} online={chat.isOnline(activePerson._id)} />
          <div><strong>{activePerson.fullName}</strong><small>{typingFrom ? <span className="typing-text">typing…</span> : chat.isOnline(activePerson._id) && activePerson.role !== "other" ? "Online" : personLabel(activePerson)}</small></div>
        </header>

        <div className="chat2-messages" ref={scroller} onScroll={onScroll} aria-live="polite">
          {thread.isLoading && <SkeletonMessages />}
          {thread.isError && !messages.length && <div className="chat-state" role="alert"><strong>Couldn’t load this conversation</strong><span>{thread.error instanceof Error ? thread.error.message : "Please try again."}</span><button className="secondary-button" onClick={() => void thread.refetch()}>Try again</button></div>}
          {thread.isSuccess && thread.data.hasMore && <button className="chat-load-older" onClick={() => void loadOlder()} disabled={loadingOlder}>{loadingOlder ? "Loading…" : "Load earlier messages"}</button>}
          {thread.isSuccess && !messages.length && <div className="chat-state"><span className="chat-wave">👋</span><strong>No messages yet</strong><span>Say hello to {activePerson.fullName.split(" ")[0]}.</span></div>}
          {dated.map(({ message, label, first }) => <div key={message.clientId ?? message.id} className="chat-message-block">
            {first && <div className="chat-day"><span>{label}</span></div>}
            <MessageBubble message={message} mine={message.senderId === me} onRetry={retry} onDiscard={discard} />
          </div>)}
          {typingFrom && <div className="chat-typing" aria-label={`${activePerson.fullName} is typing`}><i /><i /><i /></div>}
        </div>

        <Composer key={activePerson._id} onSend={send} onTyping={(isTyping) => chat.sendTyping(activePerson._id, isTyping)} disabled={thread.isLoading} />
      </>}
    </section>
  </div>;
}
