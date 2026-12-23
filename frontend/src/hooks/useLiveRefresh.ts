import { useEffect, useRef } from "react";

export const DATA_CHANGED_EVENT = "skylant:data-changed";

/** Re-runs the page's own loader when data changes on the server (bursts are merged into one reload). */
export function useLiveRefresh(reload: () => void) {
  const latest = useRef(reload);
  useEffect(() => { latest.current = reload; });
  useEffect(() => {
    let timer = 0;
    const onChange = () => { window.clearTimeout(timer); timer = window.setTimeout(() => latest.current(), 600); };
    window.addEventListener(DATA_CHANGED_EVENT, onChange);
    return () => { window.clearTimeout(timer); window.removeEventListener(DATA_CHANGED_EVENT, onChange); };
  }, []);
}