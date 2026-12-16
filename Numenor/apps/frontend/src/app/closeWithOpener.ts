import { useEffect } from 'react';

/**
 * A helper window (PDF preview, chat, outline, Workspace AI) belongs to the window that opened it:
 * when that one is closed, this one closes too — in a browser as well as inside Maziar.
 * `onOrphan` runs if the browser refuses to close the window.
 */
export function useCloseWithOpener(onOrphan?: () => void) {
  useEffect(() => {
    let opener: Window | null = null;
    try { opener = window.opener; } catch { /* not ours */ }
    if (!opener) return;
    const watch = window.setInterval(() => {
      let gone = true;
      try { gone = !window.opener || window.opener.closed; } catch { gone = true; }
      if (!gone) return;
      window.clearInterval(watch);
      window.close();
      onOrphan?.();
    }, 1000);
    return () => window.clearInterval(watch);
  }, [onOrphan]);
}
