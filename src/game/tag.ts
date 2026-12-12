// RAKSA: kejar-kejar (tag) — fungsi tulen, tiada DOM. Server jalankan ini 20 tick/s (server/pvp.mjs, mod "tag").
// - 2–4 pemain dalam arena bandar yang sama (papan 3 tingkat, fizik sama dengan arena PvP).
// - Seorang jadi "IT" (tanda atas kepala). Sentuh pemain lain = tanda berpindah; yang baru kena beku sekejap (masa lari).
// - 60 saat. Siapa pegang tanda bila masa tamat = kalah. Semua pemain dapat EXP yang sama (rules.ts → EXP_SOURCES.tag).
// - Tiada serangan: hanya lari, lompat dan turun.
import arenaData from "../data/arena.json";
import { ARENA_W, PLATS, type Plat } from "./arena";
import type { Rng } from "./battle";

export const TAG = arenaData.tag;
export const TAG_ROUND_MS = TAG.roundMs;
const C = arenaData.combat;

export interface TagInput { left: boolean; right: boolean; jump: boolean; down: boolean }
export const NO_TAG_INPUT: Readonly<TagInput> = { left: false, right: false, jump: false, down: false };
export interface TagRunner { x: number; y: number; vy: number; facing: 1 | -1; dropUntil: number; freezeMs: number; out: boolean }
export interface TagEvent { type: "tag" | "jump"; by: number; to?: number; x: number; y: number }
export interface TagState {
  ms: number;
  f: TagRunner[];
  /** Indeks pemain yang sedang "IT". */
  it: number;
  /** Berapa kali setiap pemain pernah jadi IT (statistik keputusan). */
  tagged: number[];
  over: boolean;
  /** Yang kalah (pegang tanda bila tamat), atau null. */
  loser: number | null;
  events: TagEvent[];
}

const over = (p: Plat, x: number) => x + C.bodyWidth / 2 > p.x && x - C.bodyWidth / 2 < p.x + p.w;
const platUnder = (f: { x: number; y: number }) => PLATS.find((p) => f.y === p.h && over(p, f.x)) ?? null;
export const tagGrounded = (f: TagRunner) => f.vy === 0 && (f.y === 0 || !!platUnder(f));
export const tagAlive = (s: TagState) => s.f.map((f, i) => i).filter((i) => !s.f[i].out);

/** Mula: pemain tersebar, seorang dipilih rawak jadi IT (beku sekejap supaya yang lain sempat lari). */
export function createTag(n: number, rng: Rng): TagState {
  const f = Array.from({ length: n }, (_, i): TagRunner => {
    const x = TAG.spawn[i % TAG.spawn.length];
    return { x, y: 0, vy: 0, facing: x < ARENA_W / 2 ? 1 : -1, dropUntil: 0, freezeMs: 0, out: false };
  });
  const it = Math.floor(rng() * n) % n;
  f[it].freezeMs = TAG.startFreezeMs;
  const tagged = f.map(() => 0); tagged[it] = 1;
  return { ms: 0, f, it, tagged, over: false, loser: null, events: [] };
}

export const tagTimeLeft = (s: TagState) => Math.max(0, TAG_ROUND_MS - s.ms);

/** Maju satu langkah. `inputs[i]`: left/right ditahan; jump/down = tekanan baru. */
export function stepTag(s: TagState, inputs: TagInput[], dt: number): TagState {
  if (s.over) return s;
  s.ms += dt;
  const sec = dt / 1000;
  s.f.forEach((f, i) => {
    if (f.out) return;
    const inp = inputs[i] ?? NO_TAG_INPUT;
    f.freezeMs = Math.max(0, f.freezeMs - dt);
    const onGround = tagGrounded(f);
    if (f.freezeMs <= 0) {
      if (inp.left && !inp.right) f.facing = -1;
      if (inp.right && !inp.left) f.facing = 1;
      const dir = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
      f.x += dir * C.moveSpeed * (i === s.it ? TAG.itSpeed : 1) * sec;
      if (inp.down && onGround && f.y > 0) { f.dropUntil = s.ms + arenaData.dropMs; f.y -= 0.5; f.vy = -1; }
      else if (inp.jump && onGround) { f.vy = C.jumpV; s.events.push({ type: "jump", by: i, x: f.x, y: f.y }); }
    }
    f.x = Math.min(ARENA_W - C.bodyWidth / 2, Math.max(C.bodyWidth / 2, f.x));
    // Fizik sama dengan arena: graviti, papan satu hala, turun melalui papan
    if (f.vy === 0 && f.y > 0 && !platUnder(f)) f.vy = -1;
    if (f.vy !== 0 || (f.y > 0 && !platUnder(f))) {
      const prevY = f.y;
      f.vy -= C.gravity * sec;
      f.y += f.vy * sec;
      if (f.vy < 0) {
        const land = s.ms >= f.dropUntil ? PLATS.filter((p) => prevY >= p.h && f.y <= p.h && over(p, f.x)).sort((a, b) => b.h - a.h)[0] : undefined;
        if (land) { f.y = land.h; f.vy = 0; }
      }
      if (f.y <= 0) { f.y = 0; f.vy = 0; }
    }
  });

  // Sentuhan IT → tanda berpindah kepada pemain terdekat yang disentuh
  const it = s.f[s.it];
  if (!it.out && it.freezeMs <= 0) {
    let best = -1, bd = Infinity;
    s.f.forEach((o, j) => {
      if (j === s.it || o.out) return;
      const dx = Math.abs(o.x - it.x), dy = Math.abs(o.y - it.y);
      if (dx <= TAG.reachX && dy <= TAG.reachY && dx + dy < bd) { bd = dx + dy; best = j; }
    });
    if (best >= 0) {
      s.events.push({ type: "tag", by: s.it, to: best, x: s.f[best].x, y: s.f[best].y });
      s.it = best;
      s.tagged[best]++;
      s.f[best].freezeMs = TAG.freezeMs;
    }
  }

  if (s.ms >= TAG_ROUND_MS) { s.over = true; s.loser = s.it; }
  return s;
}

/** Pemain keluar / putus. Jika dia IT, tanda pergi kepada pemain lain yang tinggal. Tinggal seorang = tamat (yang keluar kalah). */
export function tagLeave(s: TagState, i: number, rng: Rng = Math.random): TagState {
  if (s.over || s.f[i].out) return s;
  s.f[i].out = true;
  const left = tagAlive(s);
  if (left.length <= 1) { s.over = true; s.loser = i; return s; }
  if (s.it === i) {
    s.it = left[Math.floor(rng() * left.length) % left.length];
    s.tagged[s.it]++;
    s.f[s.it].freezeMs = TAG.freezeMs;
  }
  return s;
}

// ---------- CPU (latihan) ----------
const cpuMem = new WeakMap<TagRunner, { thinkMs: number; goal: number; jumpCd: number }>();
/** CPU ringkas: IT kejar pemain terdekat (naik/turun papan); yang lain lari jauh dari IT dan lompat bila dekat. */
export function tagCpuInput(s: TagState, i: number, dt: number, rng: Rng): TagInput {
  const me = s.f[i];
  const inp: TagInput = { ...NO_TAG_INPUT };
  if (me.out || me.freezeMs > 0) return inp;
  const ai = cpuMem.get(me) ?? { thinkMs: 0, goal: me.x, jumpCd: 0 };
  cpuMem.set(me, ai);
  ai.thinkMs -= dt; ai.jumpCd -= dt;
  const onGround = tagGrounded(me);
  const maxJump = (C.jumpV * C.jumpV) / (2 * C.gravity) - 2;
  if (i === s.it) {
    const prey = tagAlive(s).filter((j) => j !== i)
      .sort((a, b) => Math.hypot(s.f[a].x - me.x, (s.f[a].y - me.y) * 2) - Math.hypot(s.f[b].x - me.x, (s.f[b].y - me.y) * 2))[0];
    if (prey === undefined) return inp;
    const p = s.f[prey];
    if (ai.thinkMs <= 0) {
      ai.thinkMs = 180 + rng() * 220;
      if (p.y > me.y + TAG.reachY) {
        // Mangsa lebih tinggi: pergi bawah papan setingkat di atas yang paling dekat dengan mangsa
        const up = PLATS.filter((q) => q.h > me.y + 1 && q.h <= me.y + maxJump)
          .sort((a, b) => Math.abs(a.x + a.w / 2 - p.x) - Math.abs(b.x + b.w / 2 - p.x))[0];
        ai.goal = up ? Math.min(up.x + up.w - 6, Math.max(up.x + 6, p.x)) : p.x;
      } else ai.goal = p.x;
    }
    if (onGround && p.y > me.y + TAG.reachY && PLATS.some((q) => q.h > me.y && q.h <= me.y + maxJump && over(q, me.x)) && rng() < 0.25) inp.jump = true;
    if (onGround && p.y < me.y - TAG.reachY && me.y > 0 && rng() < 0.08) inp.down = true;
  } else {
    const it = s.f[s.it];
    const d = me.x - it.x;
    if (ai.thinkMs <= 0) {
      ai.thinkMs = 250 + rng() * 350;
      const away = d === 0 ? (rng() < 0.5 ? -1 : 1) : Math.sign(d);
      let goal = me.x + away * 120;
      if (goal < 20 || goal > ARENA_W - 20) goal = me.x - away * 140; // tersepit di tepi: patah balik
      ai.goal = Math.min(ARENA_W - 10, Math.max(10, goal));
    }
    const near = Math.abs(d) < 40 && Math.abs(me.y - it.y) <= TAG.reachY * 2;
    if (onGround && near && ai.jumpCd <= 0 && rng() < 0.12) { inp.jump = true; ai.jumpCd = 600; }
    if (onGround && me.y > 0 && near && it.y >= me.y && rng() < 0.05) inp.down = true;
  }
  const gx = ai.goal - me.x;
  if (Math.abs(gx) > 3) { if (gx > 0) inp.right = true; else inp.left = true; }
  // Kadang-kadang CPU lambat bertindak (beri peluang manusia)
  if (rng() < 0.08) { inp.left = inp.right = false; }
  return inp;
}
