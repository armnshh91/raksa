// Penyegerakan rangkaian untuk PvP & kejar-kejar (server jadi pengadil, 20 keadaan sesaat):
// - SnapBuffer: pemain lain dilukis sedikit di belakang masa server, diinterpolasi antara dua keadaan (x & y) → lancar.
// - Predictor: pet sendiri digerak terus di peranti (fizik sama), kemudian dibetulkan perlahan ikut server.
//   Bandingan dibuat dengan kedudukan ramalan pada masa yang sepadan (sekarang − RTT), jadi tiada tarikan ke belakang.

/** Lukis pemain lain sebanyak ini di belakang keadaan server terkini (≈1.5 tick) supaya sentiasa ada dua keadaan untuk interpolasi. */
const INTERP_MS = 80;

type Pos = { x: number; y: number };

export class SnapBuffer {
  private snaps: { ms: number; p: Pos[] }[] = [];
  private off: number | null = null; // masa tempatan − masa server (anggaran, ikut ketibaan paling cepat)

  push(serverMs: number, p: Pos[], now: number) {
    const o = now - serverMs;
    // Ambil ketibaan paling cepat (lengah paling kecil); naik perlahan jika jam/laluan berubah
    this.off = this.off === null || o < this.off ? o : this.off + (o - this.off) * 0.02;
    if (this.snaps.length && serverMs <= this.snaps[this.snaps.length - 1].ms) return;
    this.snaps.push({ ms: serverMs, p });
    while (this.snaps.length > 30) this.snaps.shift();
  }

  /** Kedudukan petarung `i` pada masa lukis sekarang, atau null jika belum ada keadaan. */
  sample(i: number, now: number): Pos | null {
    const n = this.snaps.length;
    if (!n || this.off === null) return null;
    const t = now - this.off - INTERP_MS;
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

/** Sejarah kedudukan ramalan pet sendiri + pembetulan licin ikut server. */
export class Predictor {
  private hist: { t: number; x: number; y: number }[] = [];
  private pendX = 0;

  record(now: number, x: number, y: number) {
    this.hist.push({ t: now, x, y });
    while (this.hist.length && now - this.hist[0].t > 1500) this.hist.shift();
  }

  /**
   * Keadaan server untuk pet sendiri tiba. `lagMs` ≈ RTT + separuh tick (input → server → keadaan balik).
   * Return true jika ralat terlalu besar (contoh kena tolak jauh / beku): pemanggil patut terus guna kedudukan server.
   */
  reconcile(now: number, lagMs: number, sx: number, sy: number): { hard: boolean; dy: number } {
    if (!this.hist.length) return { hard: true, dy: 0 };
    const want = now - lagMs;
    let h = this.hist[0];
    for (const e of this.hist) { if (e.t <= want) h = e; else break; }
    const ex = sx - h.x, ey = sy - h.y;
    if (Math.abs(ex) > 48 || Math.abs(ey) > 40) { this.pendX = 0; this.hist.length = 0; return { hard: true, dy: 0 }; }
    // x: ralat kecil (bunyi, beza jam) diabaikan; selebihnya dibetulkan perlahan.
    this.pendX = Math.abs(ex) < 1.5 ? 0 : ex;
    // y: dibetulkan terus (supaya kaki tepat atas papan / tanah, bukan terapung separuh jalan)
    const dy = Math.abs(ey) < 2 ? 0 : ey;
    if (dy) for (const e of this.hist) e.y += dy;
    return { hard: false, dy };
  }

  /** Bahagian pembetulan x untuk bingkai ini (dt ms). Sejarah dianjak sama supaya tak dibetulkan dua kali. */
  step(dtMs: number): number {
    const k = Math.min(1, dtMs / 90);
    const dx = this.pendX * k;
    this.pendX -= dx;
    if (dx) for (const e of this.hist) e.x += dx;
    return dx;
  }

  clear() { this.hist.length = 0; this.pendX = 0; }
}
