import { useEffect, useState } from "react";
import { SERVER_WAKING_EVENT } from "../lib/api";

/** Render's free tier sleeps after inactivity; the first request can take ~30 s. Say so instead of looking broken. */
export default function ServerWakeBanner() {
  const [waking, setWaking] = useState(false);
  useEffect(() => {
    const handler = (event: Event) => setWaking(Boolean((event as CustomEvent<boolean>).detail));
    window.addEventListener(SERVER_WAKING_EVENT, handler);
    return () => window.removeEventListener(SERVER_WAKING_EVENT, handler);
  }, []);
  if (!waking) return null;
  return <div className="wake-banner" role="status"><span className="wake-spinner" aria-hidden="true" />Waking up the server… this can take up to 30 seconds the first time. Retrying automatically.</div>;
}
