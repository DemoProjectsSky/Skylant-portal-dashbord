import { memo, useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, Check, CheckCheck, Clock, Download, FileText, RotateCw, X } from "lucide-react";
import { fetchChatAttachment, type ChatAttachment, type ChatMessage } from "../../lib/chatApi";
import { Skeleton } from "../ui/Skeleton";

const formatSize = (bytes: number) => (bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
const formatTime = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/** Chat files need the login token, so they are fetched as a blob and shown from a temporary object URL. */
function useAttachmentUrl(attachment: ChatAttachment | null, enabled: boolean) {
  const query = useQuery({ queryKey: ["chat", "file", attachment?.fileId], queryFn: () => fetchChatAttachment(attachment!.fileId), enabled: Boolean(attachment) && enabled, staleTime: Infinity, gcTime: 10 * 60_000, retry: 1 });
  const url = useMemo(() => (query.data ? URL.createObjectURL(query.data) : null), [query.data]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  return { url, loading: query.isLoading, error: query.isError };
}

function AttachmentView({ attachment }: { attachment: ChatAttachment }) {
  const uploading = !attachment.fileId; // optimistic message: the file is still on its way to the server
  const isImage = attachment.kind === "image" && !uploading;
  const { url, loading, error } = useAttachmentUrl(attachment, isImage);
  const download = async () => {
    const blob = await fetchChatAttachment(attachment.fileId);
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = attachment.name;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  if (isImage) {
    if (loading) return <Skeleton width={220} height={150} radius={10} />;
    if (error || !url) return <div className="chat-file-chip"><AlertCircle size={16} /> Image unavailable</div>;
    return <a href={url} target="_blank" rel="noreferrer" className="chat-image-link" aria-label={`Open image ${attachment.name}`}><img src={url} alt={attachment.name} className="chat-image" loading="lazy" decoding="async" /></a>;
  }
  if (uploading) return <div className="chat-file-chip"><FileText size={18} /><span><strong>{attachment.name}</strong><small>Sending…</small></span></div>;
  return <button type="button" className="chat-file-chip" onClick={() => void download()}><FileText size={18} /><span><strong>{attachment.name}</strong><small>{formatSize(attachment.size)}</small></span><Download size={16} /></button>;
}

type Props = { message: ChatMessage; mine: boolean; onRetry: (message: ChatMessage) => void; onDiscard: (message: ChatMessage) => void };

function MessageBubbleBase({ message, mine, onRetry, onDiscard }: Props) {
  const failed = message.status === "failed";
  const sending = message.status === "sending";
  return <div className={`chat-bubble-row ${mine ? "mine" : "theirs"}`}>
    <div className={`chat-bubble ${mine ? "mine" : "theirs"} ${failed ? "failed" : ""}`}>
      {message.attachment && <AttachmentView attachment={message.attachment} />}
      {message.content && <p>{message.content}</p>}
      <span className="chat-meta">
        {formatTime(message.createdAt)}
        {mine && !failed && (sending ? <Clock size={12} aria-label="Sending" /> : message.isRead ? <CheckCheck size={14} className="read" aria-label="Read" /> : <Check size={14} aria-label="Sent" />)}
      </span>
    </div>
    {failed && <div className="chat-failed" role="alert"><AlertCircle size={14} /> Not sent
      <button type="button" onClick={() => onRetry(message)}><RotateCw size={13} /> Retry</button>
      <button type="button" onClick={() => onDiscard(message)} aria-label="Discard message"><X size={13} /></button>
    </div>}
  </div>;
}

export default memo(MessageBubbleBase);
