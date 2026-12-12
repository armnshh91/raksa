// Halang zoom di phone (iOS abaikan user-scalable=no): pinch & double-tap semasa main.
const FIELD = "input, textarea, select, [contenteditable]";

const VP = "width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover";

/** iOS kadang kekal zoom selepas pusing skrin (landskap → potret). Tulis semula meta viewport untuk paksa skala 1. */
export function resetZoom() {
  const m = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (!m) return;
  m.content = VP.replace("maximum-scale=1", "maximum-scale=1.01");
  requestAnimationFrame(() => { m.content = VP; window.scrollTo(0, 0); });
}

export function blockZoom() {
  let tm = 0;
  const later = () => { resetZoom(); clearTimeout(tm); tm = window.setTimeout(resetZoom, 400); };
  window.addEventListener("orientationchange", later);
  window.addEventListener("resize", later);
  screen.orientation?.addEventListener?.("change", later);
  window.visualViewport?.addEventListener("resize", () => { if ((window.visualViewport?.scale ?? 1) > 1.01) later(); });

  // iOS Safari: pinch zoom
  for (const ev of ["gesturestart", "gesturechange", "gestureend"])
    document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
  // Pinch dengan dua jari (Android & iOS)
  document.addEventListener("touchmove", (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
  // Double-tap: tap kedua dalam 350ms tak dikira zoom
  let last = 0;
  document.addEventListener("touchend", (e) => {
    const now = e.timeStamp;
    if (now - last < 350 && !(e.target as Element | null)?.closest?.(FIELD)) e.preventDefault();
    last = now;
  }, { passive: false });
  document.addEventListener("dblclick", (e) => e.preventDefault(), { passive: false });
}
