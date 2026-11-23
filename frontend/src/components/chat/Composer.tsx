import { useEffect, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import { Paperclip, Send, Smile, X } from "lucide-react";
import { MAX_ATTACHMENT_BYTES, MAX_MESSAGE_LENGTH } from "../../lib/chatApi";
import { useToast } from "../ui/useToast";

const EMOJIS = ["😀", "😁", "😂", "🙂", "😉", "😍", "🤝", "👍", "🙏", "👏", "🎉", "🔥", "✅", "❌", "⏰", "📞", "📅", "📎", "💡", "❤️", "😊", "😅", "🤔", "😢", "👌", "🙌", "💪", "🚀", "⭐", "📌", "📝", "📈"];
const BLOCKED = /\.(exe|bat|cmd|com|scr|msi|sh|js|jar|vbs|ps1|apk|dll|html?|svg)$/i;

type Props = { disabled?: boolean; onSend: (content: string, file: File | null) => void; onTyping: (isTyping: boolean) => void };

/** Message box: auto-growing text, emoji picker, attachment with validation, Enter to send, typing signals. */
export default function Composer({ disabled, onSend, onTyping }: Props) {
  const toast = useToast();
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const typingTimer = useRef<number | undefined>(undefined);
  const lastTypingSent = useRef(0);

  useEffect(() => () => window.clearTimeout(typingTimer.current), []);
  const preview = useMemo(() => (file && file.type.startsWith("image/") ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  useEffect(() => { // grow with the text, up to ~5 lines
    const box = textRef.current;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${Math.min(box.scrollHeight, 120)}px`;
  }, [text]);

  const tooLong = text.length > MAX_MESSAGE_LENGTH;
  const canSend = !disabled && !tooLong && (text.trim().length > 0 || Boolean(file));

  const signalTyping = () => {
    const now = Date.now();
    if (now - lastTypingSent.current > 2000) { lastTypingSent.current = now; onTyping(true); }
    window.clearTimeout(typingTimer.current);
    typingTimer.current = window.setTimeout(() => { lastTypingSent.current = 0; onTyping(false); }, 2500);
  };

  const submit = () => {
    if (!canSend) return;
    onSend(text.trim(), file);
    setText(""); setFile(null); setEmojiOpen(false);
    window.clearTimeout(typingTimer.current); lastTypingSent.current = 0; onTyping(false);
    textRef.current?.focus();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); submit(); }
  };
  const pickFile = (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = event.target.files?.[0];
    event.target.value = "";
    if (!chosen) return;
    if (chosen.size > MAX_ATTACHMENT_BYTES) { toast.error(`"${chosen.name}" is larger than 5 MB.`); return; }
    if (BLOCKED.test(chosen.name)) { toast.error("This file type is not allowed."); return; }
    setFile(chosen);
  };
  const addEmoji = (emoji: string) => {
    const box = textRef.current;
    const start = box?.selectionStart ?? text.length;
    const end = box?.selectionEnd ?? text.length;
    setText((current) => `${current.slice(0, start)}${emoji}${current.slice(end)}`);
    window.requestAnimationFrame(() => { box?.focus(); box?.setSelectionRange(start + emoji.length, start + emoji.length); });
  };

  return <div className="chat-composer">
    {file && <div className="chat-pending-file">
      {preview ? <img src={preview} alt="" width={44} height={44} /> : <Paperclip size={18} />}
      <span><strong>{file.name}</strong><small>{(file.size / 1024).toFixed(0)} KB</small></span>
      <button type="button" onClick={() => setFile(null)} aria-label="Remove attachment"><X size={16} /></button>
    </div>}
    {emojiOpen && <div className="emoji-panel" role="listbox" aria-label="Emoji">{EMOJIS.map((emoji) => <button type="button" key={emoji} onClick={() => addEmoji(emoji)} aria-label={`Insert ${emoji}`}>{emoji}</button>)}</div>}
    <div className="chat-composer-row">
      <button type="button" className="chat-tool" onClick={() => setEmojiOpen((open) => !open)} aria-label="Emoji" aria-expanded={emojiOpen}><Smile size={20} /></button>
      <button type="button" className="chat-tool" onClick={() => fileRef.current?.click()} aria-label="Attach a file"><Paperclip size={20} /></button>
      <input ref={fileRef} type="file" hidden onChange={pickFile} />
      <textarea ref={textRef} value={text} rows={1} placeholder="Type a message" aria-label="Message" enterKeyHint="send" disabled={disabled}
        onChange={(event) => { setText(event.target.value); signalTyping(); }} onKeyDown={onKeyDown}
        onFocus={() => window.setTimeout(() => textRef.current?.scrollIntoView({ block: "nearest" }), 300)} />
      <button type="button" className="chat-send" onClick={submit} disabled={!canSend} aria-label="Send message"><Send size={19} /></button>
    </div>
    {(tooLong || text.length > MAX_MESSAGE_LENGTH - 500) && <div className={`chat-counter ${tooLong ? "over" : ""}`} role={tooLong ? "alert" : undefined}>{text.length}/{MAX_MESSAGE_LENGTH}{tooLong ? " — message is too long" : ""}</div>}
  </div>;
}
