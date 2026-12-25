import { resetZoom } from "./noZoom";
// Orientasi bingkai: rumah & menu = potret 9:16; mini-game & bandar = landskap 16:9.
// 1) Cuba kunci orientasi sebenar peranti (Android: perlu skrin penuh; pemain sudah tekan butang, jadi dibenarkan).
// 2) Jika tak boleh (iOS, desktop), CSS putar bingkai 90° bila tingkap masih potret: pemain cuma pusing telefon.

export type Orient = "portrait" | "landscape";

/** iPhone / iPad (iPadOS menyamar sebagai Mac). Kunci orientasi tak disokong; skrin penuh iPad buat skala rosak bila dipusing. */
export function isIOS(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

type LockableOrientation = ScreenOrientation & { lock?: (o: string) => Promise<void> };
let enteredFullscreen = false;

export function orientation(): Orient {
  return document.documentElement.dataset.orient === "landscape" ? "landscape" : "portrait";
}

/** True bila bingkai landskap sedang diputar 90° oleh CSS (tingkap potret). */
export function frameRotated(): boolean {
  return orientation() === "landscape" && matchMedia("(orientation: portrait)").matches;
}

/** Skrin penuh (sembunyi bar status & navigasi) DAHULU, kemudian kunci landskap. Perlu sentuhan pemain. */
async function goFullLandscape() {
  const root = document.documentElement;
  const so = screen.orientation as LockableOrientation | undefined;
  try {
    if (!document.fullscreenElement && root.requestFullscreen) {
      await root.requestFullscreen({ navigationUI: "hide" });
      enteredFullscreen = true;
    }
  } catch { /* tiada sentuhan / tiada sokongan (iPhone) */ }
  if (orientation() !== "landscape") return; // pemain dah keluar ke rumah semasa menunggu: jangan kunci landskap
  try { await so?.lock?.("landscape"); } catch { /* CSS putar bingkai */ }
}

// Jika keluar skrin penuh (contoh: pusing phone, butang back) semasa landskap: sentuhan seterusnya masuk semula.
// Dihadkan: dulu SETIAP tekanan butang cuba masuk semula bila peranti menolak, jadi battle (banyak tekan) tersangkut-sangkut.
const RETRY_GAP_MS = 5000, MAX_RETRY = 3;
let retryAt = 0, retries = 0;
if (typeof window !== "undefined") {
  // pointerup, bukan pointerdown: browser hanya benarkan skrin penuh selepas sentuhan dilepaskan
  window.addEventListener("pointerup", () => {
    const now = performance.now();
    if (now < retryAt || retries >= MAX_RETRY) return;
    if (isIOS() || orientation() !== "landscape" || document.fullscreenElement || !matchMedia("(pointer: coarse)").matches) return;
    if (!document.documentElement.requestFullscreen) return;
    retryAt = now + RETRY_GAP_MS; retries++;
    void goFullLandscape();
  }, { capture: true, passive: true });
}

export async function setOrientation(o: Orient): Promise<void> {
  const root = document.documentElement;
  if (orientation() === o && root.dataset.orient) return;
  root.dataset.orient = o;
  retries = 0; retryAt = performance.now() + 1000;
  resetZoom();
  const so = screen.orientation as LockableOrientation | undefined;
  const touch = matchMedia("(pointer: coarse)").matches;
  if (!so?.lock || !touch || isIOS()) return; // desktop & iPhone/iPad: bingkai CSS sahaja (putar 90° bila tingkap potret)

  if (o === "landscape") {
    await goFullLandscape();
  } else {
    try { await so.lock("portrait"); } catch { try { so.unlock(); } catch { /* abai */ } }
    if (enteredFullscreen && document.fullscreenElement) {
      enteredFullscreen = false;
      try { await document.exitFullscreen(); } catch { /* abai */ }
    }
  }
}
