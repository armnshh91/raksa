// Halang zoom di phone (iOS abaikan user-scalable=no): pinch & double-tap semasa main.
const FIELD = "input, textarea, select, [contenteditable]";

export function blockZoom() {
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
