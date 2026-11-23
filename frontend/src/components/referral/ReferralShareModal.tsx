import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Download, ImagePlus, Link2, Mail, MessageCircle, MessageSquareText, Send, Share2, X } from "lucide-react";
import { getOrCreateGroupLink, updateReferral, uploadShareImage, type ReferralEdit, type ReferralLink } from "../../lib/referralApi";
import { apiUrl } from "../../lib/api";
import { useProfile } from "../../context/ProfileContext";
import { useToast } from "../ui/useToast";
import { Skeleton } from "../ui/Skeleton";
import "./referral.css";

const POSTERS = [1, 2, 3, 4].map((n) => ({ url: `/posters/poster${n}.jpg`, thumb: `/posters/poster${n}-thumb.jpg`, label: `Poster ${n}` }));
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

/** Stored paths ("/posters/…", "/api/public/share-images/…") become full URLs the browser (and WhatsApp) can load. */
const toAbsolute = (value: string) => (!value ? "" : /^https?:\/\//i.test(value) ? value : value.startsWith("/api/") ? `${apiUrl}${value}` : `${window.location.origin}${value}`);

async function imageBlob(url: string): Promise<Blob> {
  const response = await fetch(url, { mode: "cors" });
  if (!response.ok) throw new Error("Could not load the image");
  return response.blob();
}
/** The clipboard only accepts PNG, so JPEG/WebP posters are redrawn onto a canvas first. */
async function toPng(blob: Blob): Promise<Blob> {
  if (blob.type === "image/png") return blob;
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width; canvas.height = bitmap.height;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
  return new Promise((resolve, reject) => canvas.toBlob((png) => (png ? resolve(png) : reject(new Error("Could not convert the image"))), "image/png"));
}

type Draft = { senderName: string; senderRole: string; shareMessage: string; shareImageUrl: string; senderPhotoUrl: string };
const draftOf = (link: ReferralLink): Draft => ({ senderName: link.senderName, senderRole: link.senderRole, shareMessage: link.shareMessage, shareImageUrl: link.shareImageUrl, senderPhotoUrl: link.senderPhotoUrl });

type ModalProps = { groupId: string; groupLabel: string; ambassadorName: string; onClose: () => void };

/** The editor: receives an already-loaded link, so its form state starts from props (no effects needed). */
function ShareEditor({ initial, groupLabel, ambassadorName, onClose }: Omit<ModalProps, "groupId"> & { initial: ReferralLink }) {
  const toast = useToast();
  const profile = useProfile();
  const queryClient = useQueryClient();
  const [link, setLink] = useState<ReferralLink>(initial);
  const [draft, setDraft] = useState<Draft>(draftOf(initial));
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<"poster" | "photo" | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const posterInput = useRef<HTMLInputElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);

  useEffect(() => { const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); }; window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey); }, [onClose]);

  const dirty = useMemo(() => (Object.keys(draft) as Array<keyof Draft>).some((key) => draft[key] !== draftOf(link)[key]), [link, draft]);
  const set = (key: keyof Draft, value: string) => setDraft((current) => ({ ...current, [key]: value }));

  /** Saves pending edits first, so the link that gets shared always contains the sender name currently on screen. */
  const save = async (): Promise<ReferralLink | null> => {
    if (!dirty) return link;
    if (!draft.senderName.trim()) { toast.error("Enter the sender name first."); return null; }
    if (draft.shareMessage.length > 1500) { toast.error("The message is too long (max 1500 characters)."); return null; }
    setSaving(true);
    try {
      const edit: ReferralEdit = { ...draft };
      const updated = await updateReferral(link._id, edit);
      const merged = { ...link, ...updated };
      setLink(merged); setDraft(draftOf(merged));
      void queryClient.invalidateQueries({ queryKey: ["groups"] });
      return merged;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save your changes");
      return null;
    } finally { setSaving(false); }
  };

  const upload = async (event: ChangeEvent<HTMLInputElement>, kind: "poster" | "photo") => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) { toast.error("Please choose a PNG, JPG or WebP image."); return; }
    if (file.size > MAX_IMAGE_BYTES) { toast.error("The image must be 2 MB or smaller."); return; }
    setUploading(kind);
    try {
      const result = await uploadShareImage(file);
      set(kind === "poster" ? "shareImageUrl" : "senderPhotoUrl", result.url);
      toast.success(kind === "poster" ? "Poster uploaded" : "Photo uploaded");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Upload failed"); } finally { setUploading(null); }
  };

  const flash = (key: string) => { setCopied(key); window.setTimeout(() => setCopied(null), 1800); };
  const writeText = async (text: string, key: string, doneMessage: string) => {
    try { await navigator.clipboard.writeText(text); flash(key); toast.success(doneMessage); }
    catch { toast.error("Copy is blocked by your browser. Select the text and copy it manually."); }
  };

  // ---- share actions (every one saves first) ----
  const fullText = (saved: ReferralLink) => `${saved.shareMessage}\n\n👉 Register here: ${saved.referralUrl}`;
  const run = async (action: (saved: ReferralLink) => void | Promise<void>) => { const saved = await save(); if (saved) await action(saved); };
  const subject = (saved: ReferralLink) => `${saved.senderName} invited you to join ${saved.groupName}`;

  const shareNative = (saved: ReferralLink) => {
    void (async () => {
      const text = fullText(saved);
      try {
        const imageUrl = toAbsolute(saved.shareImageUrl);
        if (imageUrl && navigator.canShare) {
          const blob = await imageBlob(imageUrl).catch(() => null);
          if (blob) {
            const file = new File([blob], "invitation.jpg", { type: blob.type || "image/jpeg" });
            if (navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], text, title: subject(saved) }); return; }
          }
        }
        if (navigator.share) await navigator.share({ title: subject(saved), text, url: saved.referralUrl });
        else await writeText(text, "all", "Sharing is not supported here — message copied instead");
      } catch (error) { if ((error as Error).name !== "AbortError") toast.error("Sharing failed. Try Copy message + link."); }
    })();
  };
  const downloadImage = async (saved: ReferralLink) => {
    try {
      const blob = await imageBlob(toAbsolute(saved.shareImageUrl));
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url; anchor.download = `invitation-${saved.referralCode}.${blob.type.includes("png") ? "png" : "jpg"}`; anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { toast.error("Could not download the image."); }
  };
  const copyImage = async (saved: ReferralLink) => {
    try {
      if (!navigator.clipboard || typeof ClipboardItem === "undefined") throw new Error("unsupported");
      const png = await toPng(await imageBlob(toAbsolute(saved.shareImageUrl)));
      await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
      flash("image"); toast.success("Image copied — paste it into the chat");
    } catch { toast.error("Your browser can’t copy images. Use Download image instead."); }
  };
  const toggleActive = async () => {
    try {
      const updated = await updateReferral(link._id, { status: link.status === "active" ? "inactive" : "active" });
      setLink({ ...link, ...updated });
      toast.success(updated.status === "active" ? "Link activated" : "Link deactivated — it no longer accepts registrations");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not change the link status"); }
  };

  const useMyName = () => { set("senderName", profile.full_name ?? ""); set("senderRole", profile.role === "sales_executive" ? "Skylant Sales Team" : "Skylant Team"); };
  const useAmbassador = () => { set("senderName", ambassadorName); set("senderRole", "Campus Ambassador"); };
  const canNativeShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const previewUrl = toAbsolute(draft.shareImageUrl);
  const shownUrl = link.referralUrl;

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="group-modal share-modal" role="dialog" aria-modal="true" aria-labelledby="share-title">
      <div className="modal-head">
        <div><span className="page-kicker">INVITATION LINK</span><h3 id="share-title">Share “{groupLabel}”</h3></div>
        <button className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button>
      </div>

      <div className="share-grid">
        <div className="share-edit">
          <div className="share-linkbox">
            <Link2 size={16} /><input readOnly value={shownUrl} aria-label="Invitation link" onFocus={(event) => event.target.select()} />
            <button className="secondary-button" onClick={() => void run((saved) => writeText(saved.referralUrl, "link", "Link copied"))}>{copied === "link" ? <Check size={16} /> : <Copy size={16} />} Copy</button>
          </div>
          {link.status === "inactive" && <div className="share-warning" role="alert">This link is switched off. Registrations are refused until you activate it.</div>}

          <fieldset className="share-fieldset">
            <legend>Who is sending this?</legend>
            <div className="share-row">
              <label>Name<input value={draft.senderName} maxLength={80} onChange={(event) => set("senderName", event.target.value)} placeholder="e.g. Rahul Sharma" autoComplete="off" /></label>
              <label>Role<input value={draft.senderRole} maxLength={60} onChange={(event) => set("senderRole", event.target.value)} placeholder="e.g. Campus Ambassador" /></label>
            </div>
            <div className="share-chips">
              <button type="button" className="chip" onClick={useAmbassador}>Use ambassador name</button>
              <button type="button" className="chip" onClick={useMyName}>Use my name</button>
              <button type="button" className="chip" onClick={() => photoInput.current?.click()} disabled={uploading === "photo"}><ImagePlus size={14} /> {draft.senderPhotoUrl ? "Change photo" : "Add sender photo"}</button>
              {draft.senderPhotoUrl && <button type="button" className="chip" onClick={() => set("senderPhotoUrl", "")}>Remove photo</button>}
              <input ref={photoInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(event) => void upload(event, "photo")} />
            </div>
            <small className="share-hint">The link will read /r/{(draft.senderName || "name").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}-{link.referralCode}</small>
          </fieldset>

          <label className="share-field">Message
            <textarea value={draft.shareMessage} rows={8} maxLength={1500} onChange={(event) => set("shareMessage", event.target.value)} />
            <small className="share-hint">{draft.shareMessage.length}/1500 · the link is added automatically when you share.</small>
          </label>

          <fieldset className="share-fieldset">
            <legend>Poster image</legend>
            <div className="poster-row">
              {POSTERS.map((poster) => <button key={poster.url} type="button" className={`poster-choice ${draft.shareImageUrl === poster.url ? "selected" : ""}`} onClick={() => set("shareImageUrl", poster.url)} aria-pressed={draft.shareImageUrl === poster.url} aria-label={poster.label}>
                <img src={poster.thumb} alt={poster.label} width={72} height={72} loading="lazy" decoding="async" />
              </button>)}
              <button type="button" className={`poster-choice upload ${draft.shareImageUrl.startsWith("/api/") ? "selected" : ""}`} onClick={() => posterInput.current?.click()} disabled={uploading === "poster"} aria-label="Upload your own poster">
                {uploading === "poster" ? "…" : <><ImagePlus size={20} /><span>Upload</span></>}
              </button>
              <input ref={posterInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(event) => void upload(event, "poster")} />
            </div>
            <small className="share-hint">PNG, JPG or WebP up to 2 MB.</small>
          </fieldset>
        </div>

        <div className="share-side">
          <div className="share-preview" aria-label="Preview of the invitation">
            {previewUrl && <img src={previewUrl} alt="Invitation poster" className="share-preview-image" decoding="async" />}
            <div className="share-preview-body">
              <div className="share-sender">
                {draft.senderPhotoUrl ? <img src={toAbsolute(draft.senderPhotoUrl)} alt="" width={40} height={40} className="share-photo" /> : <span className="share-photo initials">{(draft.senderName || "?").split(/\s+/).map((p) => p[0]).join("").slice(0, 2).toUpperCase()}</span>}
                <div><strong>{draft.senderName || "Sender name"}</strong><small>{draft.senderRole || "Skylant Tech Solution"}</small></div>
              </div>
              <p>{draft.shareMessage}</p>
              <span className="share-preview-link">{shownUrl}</span>
            </div>
          </div>

          <div className="share-stats">
            <span><b>{link.progress?.viaThisLink ?? 0}</b> via this link</span>
            <span><b>{link.clicks}</b> views</span>
            <span><b>{link.progress?.registrations ?? 0}/{link.progress?.target ?? 0}</b> group goal</span>
          </div>

          <div className="share-actions">
            {canNativeShare && <button className="primary-button" disabled={saving} onClick={() => void run(shareNative)}><Share2 size={16} /> Share…</button>}
            <button className="primary-button wa" disabled={saving} onClick={() => void run((saved) => { window.open(`https://wa.me/?text=${encodeURIComponent(fullText(saved))}`, "_blank", "noopener"); })}><MessageCircle size={16} /> WhatsApp</button>
            <button className="secondary-button" disabled={saving} onClick={() => void run((saved) => { window.open(`https://t.me/share/url?url=${encodeURIComponent(saved.referralUrl)}&text=${encodeURIComponent(saved.shareMessage)}`, "_blank", "noopener"); })}><Send size={16} /> Telegram</button>
            <button className="secondary-button" disabled={saving} onClick={() => void run((saved) => { window.location.href = `mailto:?subject=${encodeURIComponent(subject(saved))}&body=${encodeURIComponent(fullText(saved))}`; })}><Mail size={16} /> Email</button>
            <button className="secondary-button" disabled={saving} onClick={() => void run((saved) => { window.location.href = `sms:?&body=${encodeURIComponent(fullText(saved))}`; })}><MessageSquareText size={16} /> SMS</button>
            <button className="secondary-button" disabled={saving} onClick={() => void run((saved) => writeText(fullText(saved), "all", "Message and link copied — ready to paste"))}>{copied === "all" ? <Check size={16} /> : <Copy size={16} />} Copy message + link</button>
            <button className="secondary-button" disabled={saving} onClick={() => void run(downloadImage)}><Download size={16} /> Download image</button>
            <button className="secondary-button" disabled={saving} onClick={() => void run(copyImage)}>{copied === "image" ? <Check size={16} /> : <Copy size={16} />} Copy image</button>
          </div>

          <div className="share-footer">
            <button className="link-button" onClick={() => void toggleActive()}>{link.status === "active" ? "Deactivate this link" : "Activate this link"}</button>
            <button className="primary-button" onClick={() => void save().then((saved) => saved && toast.success("Saved"))} disabled={!dirty || saving}>{saving ? "Saving…" : dirty ? "Save changes" : "Saved"}</button>
          </div>
          <small className="share-hint">Tip: WhatsApp and Telegram show the sender’s name, message and image automatically when the link is pasted.</small>
        </div>
      </div>
    </div>
  </div>;
}

/** Loads (or creates) the sender's link for the group, then hands it to the editor. */
export default function ReferralShareModal(props: ModalProps) {
  const query = useQuery({ queryKey: ["referral", "group", props.groupId], queryFn: () => getOrCreateGroupLink(props.groupId), staleTime: 0, gcTime: 0, retry: 1 });
  if (query.data) return <ShareEditor key={query.data._id} initial={query.data} groupLabel={props.groupLabel} ambassadorName={props.ambassadorName} onClose={props.onClose} />;
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) props.onClose(); }}>
    <div className="group-modal share-modal" role="dialog" aria-modal="true" aria-label="Preparing invitation link">
      <div className="modal-head"><div><span className="page-kicker">INVITATION LINK</span><h3>Share “{props.groupLabel}”</h3></div><button className="icon-button" onClick={props.onClose} aria-label="Close"><X size={18} /></button></div>
      {query.isError ? <div className="chat-state" role="alert"><strong>Could not prepare the link</strong><span>{query.error instanceof Error ? query.error.message : "Please try again."}</span><button className="secondary-button" onClick={() => void query.refetch()}>Try again</button></div>
        : <div className="share-grid"><Skeleton height={320} radius={14} /><Skeleton height={320} radius={14} /></div>}
    </div>
  </div>;
}
