import { isIOS } from "./orientation";
// Halang zoom di phone (iOS abaikan user-scalable=no): pinch & double-tap semasa main.
const FIELD = "input, textarea, select, [contenteditable]";

const VP = "width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover";

const zoomed = () => (window.visualViewport?.scale ?? 1) > 1.01;
let retry = 0;

/** iOS (iPhone & iPad) kadang kekal zoom selepas pusing skrin. Tulis semula meta viewport untuk paksa skala 1,
 *  dan cuba semula beberapa kali (iPad lambat siap pusing) selagi skala belum kembali 1. */
export function resetZoom() {
  if (!isIOS() && !zoomed()) return; // Android patuh user-scalable=no; tulis semula viewport hanya memaksa susun atur semula
  const m = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (!m) return;
  const once = () => {
    m.content = VP.replace("maximum-scale=1", "maximum-scale=1.01");
    requestAnimationFrame(() => { m.content = VP; window.scrollTo(0, 0); });
  };
  once();
  clearTimeout(retry);
  let n = 0;
  const check = () => { if (zoomed() && n++ < 6) { once(); retry = window.setTimeout(check, 250); } };
  retry = window.setTimeout(check, 250);
}

export function blockZoom() {
  let tm = 0;
  const later = () => { resetZoom(); clearTimeout(tm); tm = window.setTimeout(resetZoom, 400); };
  window.addEventListener("orientationchange", later);
  // Hanya bila saiz betul-betul berubah (menulis viewport boleh cetuskan resize lagi → gelung)
  let size = "";
  window.addEventListener("resize", () => {
    const s = `${window.innerWidth}x${window.innerHeight}`;
    if (s !== size) { size = s; later(); }
  });
  screen.orientation?.addEventListener?.("change", later);
  window.visualViewport?.addEventListener("resize", () => { if (zoomed()) later(); });
  // Kembali ke app (contoh: tukar tab / buka semula PWA) selepas pusing di luar app
  document.addEventListener("visibilitychange", () => { if (!document.hidden) later(); });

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
