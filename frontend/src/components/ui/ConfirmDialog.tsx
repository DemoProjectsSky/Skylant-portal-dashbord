import { useEffect, useRef } from "react";

/** Accessible confirmation for destructive actions. Esc cancels, focus starts on the safe button. */
export default function ConfirmDialog({ open, title, message, confirmLabel = "Confirm", danger = false, busy = false, onConfirm, onCancel }: {
  open: boolean; title: string; message: string; confirmLabel?: string; danger?: boolean; busy?: boolean; onConfirm: () => void; onCancel: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    cancelRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onCancel(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onCancel]);
  if (!open) return null;
  return <div className="confirm-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}>
    <div className="confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-message">
      <h3 id="confirm-title">{title}</h3>
      <p id="confirm-message">{message}</p>
      <div className="confirm-actions">
        <button type="button" ref={cancelRef} className="secondary-button" onClick={onCancel} disabled={busy}>Cancel</button>
        <button type="button" className={danger ? "danger-button" : "primary-button"} onClick={onConfirm} disabled={busy}>{busy ? "Please wait…" : confirmLabel}</button>
      </div>
    </div>
  </div>;
}
