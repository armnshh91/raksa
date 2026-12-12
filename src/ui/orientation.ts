// Orientasi bingkai: rumah & menu = potret 9:16; mini-game & bandar = landskap 16:9.
// 1) Cuba kunci orientasi sebenar peranti (Android: perlu skrin penuh; pemain sudah tekan butang, jadi dibenarkan).
// 2) Jika tak boleh (iOS, desktop), CSS putar bingkai 90° bila tingkap masih potret: pemain cuma pusing telefon.

export type Orient = "portrait" | "landscape";

type LockableOrientation = ScreenOrientation & { lock?: (o: string) => Promise<void> };
let enteredFullscreen = false;

export function orientation(): Orient {
  return document.documentElement.dataset.orient === "landscape" ? "landscape" : "portrait";
}

/** True bila bingkai landskap sedang diputar 90° oleh CSS (tingkap potret). */
export function frameRotated(): boolean {
  return orientation() === "landscape" && matchMedia("(orientation: portrait)").matches;
}

export async function setOrientation(o: Orient): Promise<void> {
  const root = document.documentElement;
  if (orientation() === o && root.dataset.orient) return;
  root.dataset.orient = o;
  const so = screen.orientation as LockableOrientation | undefined;
  const touch = matchMedia("(pointer: coarse)").matches;
  if (!so?.lock || !touch) return; // desktop: bingkai CSS sahaja

  if (o === "landscape") {
    try { await so.lock("landscape"); return; } catch { /* perlu skrin penuh */ }
    try {
      if (!document.fullscreenElement && root.requestFullscreen) {
        await root.requestFullscreen({ navigationUI: "hide" });
        enteredFullscreen = true;
      }
      await so.lock("landscape");
    } catch { /* tiada sokongan: CSS putar bingkai */ }
  } else {
    try { await so.lock("portrait"); } catch { try { so.unlock(); } catch { /* abai */ } }
    if (enteredFullscreen && document.fullscreenElement) {
      enteredFullscreen = false;
      try { await document.exitFullscreen(); } catch { /* abai */ }
    }
  }
}
