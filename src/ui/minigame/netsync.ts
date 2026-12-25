// Penyegerakan rangkaian untuk PvP & kejar-kejar (server jadi pengadil, 20 keadaan sesaat):
// - SnapBuffer: pemain lain dilukis sedikit di belakang masa server, diinterpolasi antara dua keadaan (x & y) → lancar.
//   Lengah ikut mutu talian: talian stabil = lengah kecil, talian bergoyang (data phone) = lengah lebih besar.
// - Predictor: pet sendiri digerak terus di peranti (fizik sama), dibetulkan perlahan hanya bila betul-betul berbeza dari server.

/** Jarak antara keadaan server (server/pvp.mjs TICK_MS). */
const SNAP_MS = 50;
const MARGIN_MS = 10;
const MAX_JITTER_MS = 180;
/** Tempoh sampel ketibaan untuk anggar jam server & goyangan talian. */
const WINDOW_MS = 3000;

/** Langkah fizik ramalan, sama dengan server (server/pvp.mjs SUB_MS) supaya lompatan sama tinggi. */
export const PREDICT_STEP_MS = 50 / 3;

export type Pos = { x: number; y: number };

export class SnapBuffer {
  private snaps: { ms: number; p: Pos[] }[] = [];
  private arrivals: { at: number; o: number }[] = [];
  private off = 0;                    // masa tempatan − masa server (ketibaan paling cepat dalam tetingkap)
  private want = 0;                   // anjakan sasaran (off + lengah)
  private shift: number | null = null; // anjakan semasa, bergerak licin ke `want`
  private lastNow = 0;

  push(serverMs: number, p: Pos[], now: number) {
    this.arrivals.push({ at: now, o: now - serverMs });
    while (now - this.arrivals[0].at > WINDOW_MS) this.arrivals.shift();
    const sorted = this.arrivals.map((a) => a.o).sort((a, b) => a - b);
    this.off = sorted[0];
    const jitter = Math.min(MAX_JITTER_MS, sorted[Math.floor((sorted.length - 1) * 0.95)] - this.off);
    this.want = this.off + SNAP_MS + MARGIN_MS + jitter;
    if (this.shift === null || Math.abs(this.want - this.shift) > 400) { this.shift = this.want; this.lastNow = now; }
    if (this.snaps.length && serverMs <= this.snaps[this.snaps.length - 1].ms) return;
    this.snaps.push({ ms: serverMs, p });
    while (this.snaps.length > 30) this.snaps.shift();
  }

  /** Anggaran masa server bagi keadaan yang patut baru tiba sekarang (untuk peluru). */
  serverNow(now: number): number { return now - this.off; }

  /** Kedudukan petarung `i` pada masa lukis sekarang, atau null jika belum ada keadaan. */
  sample(i: number, now: number): Pos | null {
    const n = this.snaps.length;
    if (!n || this.shift === null) return null;
    if (now > this.lastNow) { // ubah lengah perlahan (maks 10% laju masa) supaya tak nampak tersentak
      const lim = (now - this.lastNow) * 0.1;
      this.shift += Math.max(-lim, Math.min(lim, this.want - this.shift));
      this.lastNow = now;
    }
    const t = now - this.shift;
    if (t <= this.snaps[0].ms) return this.snaps[0].p[i] ?? null;
    for (let k = n - 1; k > 0; k--) {
      const a = this.snaps[k - 1], b = this.snaps[k];
      if (t >= a.ms) {
        if (t > b.ms) return b.p[i] ?? null; // keadaan baru lambat: kekal pada yang terakhir
        const pa = a.p[i], pb = b.p[i];
        if (!pa || !pb) return pb ?? pa ?? null;
        // Lompatan besar (teleport/respawn): jangan licinkan
        if (Math.abs(pb.x - pa.x) > 60 || Math.abs(pb.y - pa.y) > 60) return pb;
        const u = (t - a.ms) / Math.max(1, b.ms - a.ms);
        return { x: pa.x + (pb.x - pa.x) * u, y: pa.y + (pb.y - pa.y) * u };
      }
    }
    return this.snaps[n - 1].p[i] ?? null;
  }
}

/** Beza masa yang dimaafkan bila membandingkan ramalan dengan server (goyangan talian + tick server). */
const SLACK_MS = 80;
const TOL_X = 2.5, TOL_Y = 5;

/** Sejarah kedudukan ramalan pet sendiri + pembetulan licin ikut server. */
export class Predictor {
  private hist: { t: number; x: number; y: number }[] = [];
  private pendX = 0;

  record(now: number, x: number, y: number) {
    this.hist.push({ t: now, x, y });
    while (now - this.hist[0].t > 1500) this.hist.shift();
  }

  /**
   * Keadaan server (sx, sy) untuk pet sendiri tiba; `lagMs` ≈ RTT + separuh tick. Betulkan `me` jika perlu.
   * Server dikira sepadan jika pet pernah berada di situ sekitar masa itu (±SLACK_MS). Beza masa semata-mata
   * (contoh tengah lompat) tidak dibetulkan, jadi tiada tarikan turun naik.
   */
  reconcile(now: number, lagMs: number, sx: number, sy: number, me: { x: number; y: number; vy: number }) {
    if (!this.hist.length) { me.x = sx; me.y = sy; me.vy = 0; this.pendX = 0; return; }
    const want = now - lagMs;
    let ex = 0, ey = 0, best = Infinity;
    const test = (e: Pos) => {
      const d = Math.abs(sx - e.x) + Math.abs(sy - e.y);
      if (d < best) { best = d; ex = sx - e.x; ey = sy - e.y; }
    };
    let near = this.hist[0];
    for (const e of this.hist) {
      if (Math.abs(e.t - want) < Math.abs(near.t - want)) near = e;
      if (Math.abs(e.t - want) <= SLACK_MS) test(e);
    }
    test(near);
    if (Math.abs(ex) > 48 || Math.abs(ey) > 40) { // terlalu jauh: terus ikut server
      me.x += ex; me.y = Math.max(0, me.y + ey); me.vy = 0; this.pendX = 0;
      for (const e of this.hist) { e.x += ex; e.y += ey; }
      return;
    }
    this.pendX = Math.abs(ex) <= TOL_X ? 0 : ex;
    if (Math.abs(ey) > TOL_Y) { // tingkat berbeza: betulkan terus, kekalkan vy
      me.y = Math.max(0, me.y + ey);
      for (const e of this.hist) e.y += ey;
    }
  }

  /** Bahagian pembetulan x untuk bingkai ini (dt ms). Sejarah dianjak sama supaya tak dibetulkan dua kali. */
  step(dtMs: number): number {
    const dx = this.pendX * Math.min(1, dtMs / 120);
    this.pendX -= dx;
    if (dx) for (const e of this.hist) e.x += dx;
    return dx;
  }
}
