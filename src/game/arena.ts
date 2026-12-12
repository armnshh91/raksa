// RAKSA: arena PvP (1v1 & 2v2) — fungsi tulen, tiada DOM. Server jalankan ini 20 tick/s (server/pvp.mjs).
// - Pasukan 0 (kiri) lawan pasukan 1 (kanan). Arena lebar 3 tingkat: papan satu hala (lompat naik dari bawah, ↓ untuk turun).
// - Formula damage, Super, status, combo, Tahan: SAMA dengan battle.ts (angka dari battle.json/supers.json).
//   Hanya jarak & fizik ikut skala arena (arena.json → combat), sebab pet dilukis saiz asal.
// - Pukulan kena musuh terdekat di depan pada tingkat yang sama. Tiada friendly fire.
// - Pasukan menang bila semua musuh K.O. Masa tamat: purata HP% pasukan lebih tinggi menang.
import arenaData from "../data/arena.json";
import battleCfg from "../data/battle.json";
import supersData from "../data/supers.json";
import { makeFighter, NO_INPUT, type BattleEventType, type BattleInput, type Fighter, type FighterSpec, type Rng, type SuperName } from "./battle";
import { damage } from "./rules";

export type Team = 0 | 1;
export type Mode = "1v1" | "2v2";
export interface ArenaInput extends BattleInput { down: boolean }
export const NO_ARENA_INPUT: Readonly<ArenaInput> = { ...NO_INPUT, down: false };

export interface ArenaFighter extends Fighter { team: Team; dropUntil: number; out: boolean }
export interface ArenaShot { id: number; from: number; x: number; y: number; base: number; dir: 1 | -1; travelled: number }
export interface ArenaEvent { type: BattleEventType; by: number; to?: number; x: number; y: number; dmg?: number }
export interface ArenaState {
  ms: number;
  f: ArenaFighter[];
  shots: ArenaShot[];
  nextShotId: number;
  over: boolean;
  winner: Team | "draw" | null;
  koBy: "ko" | "time" | null;
  events: ArenaEvent[];
}
export interface Plat { x: number; w: number; h: number }

export const ARENA = arenaData;
export const ARENA_W = arenaData.width;
export const ARENA_ROUND_MS = arenaData.roundMs;
export const PLATS: Plat[] = arenaData.platforms;
const cfg = { ...battleCfg, ...arenaData.combat };
const SUPER_MAX = supersData.meter.max;
const SHOT_H = cfg.shotHeight;

type StatusKind = Fighter["statuses"][number]["kind"];

/** Kedudukan mula: pasukan 0 di kiri, pasukan 1 dicermin di kanan. */
export function spawnX(team: Team, slot: number, mode: Mode): number {
  const xs = arenaData.spawn[mode];
  const x = xs[Math.min(slot, xs.length - 1)];
  return team === 0 ? x : ARENA_W - x;
}

export function createArena(specs: FighterSpec[], teams: Team[]): ArenaState {
  const mode: Mode = specs.length > 2 ? "2v2" : "1v1";
  const slot: [number, number] = [0, 0];
  const f = specs.map((sp, i): ArenaFighter => {
    const team = teams[i];
    const base = makeFighter(sp, team);
    return { ...base, x: spawnX(team, slot[team]++, mode), facing: team === 0 ? 1 : -1, team, dropUntil: 0, out: false };
  });
  return { ms: 0, f, shots: [], nextShotId: 0, over: false, winner: null, koBy: null, events: [] };
}

// ---------- Pembantu ----------
export const alive = (f: ArenaFighter) => f.hp > 0;
const statusValue = (f: Fighter, kind: StatusKind) => f.statuses.reduce((v, s) => (s.kind === kind ? Math.max(v, s.value) : v), 0);
const avgSpd = (s: ArenaState) => s.f.reduce((a, f) => a + f.stats.spd, 0) / s.f.length || 1;
const slowMult = (f: Fighter) => 1 - Math.min(cfg.slowFactorCap, statusValue(f, "slow"));
const moveSpeed = (s: ArenaState, f: Fighter) => cfg.moveSpeed * (1 + cfg.spdMoveFactor * (f.stats.spd / avgSpd(s) - 1)) * slowMult(f);
const attackCd = (s: ArenaState, f: Fighter) => cfg.attackCdMs * Math.sqrt(avgSpd(s) / Math.max(1, f.stats.spd)) / slowMult(f);

const over = (p: Plat, x: number) => x + cfg.bodyWidth / 2 > p.x && x - cfg.bodyWidth / 2 < p.x + p.w;
/** Papan tempat kaki berdiri (bukan tanah), atau null. */
export const platUnder = (f: { x: number; y: number }) => PLATS.find((p) => f.y === p.h && over(p, f.x)) ?? null;
export const grounded = (f: ArenaFighter) => f.vy === 0 && (f.y === 0 || !!platUnder(f));
/** Sama tingkat (boleh pukul): beza tinggi kaki kecil. */
const sameLevel = (a: { y: number }, b: { y: number }) => Math.abs(a.y - b.y) <= cfg.airDodgeHeight;

function addMeter(s: ArenaState, i: number, amount: number) {
  const f = s.f[i];
  const was = f.meter;
  f.meter = Math.min(SUPER_MAX, f.meter + amount);
  if (was < SUPER_MAX && f.meter >= SUPER_MAX) s.events.push({ type: "superReady", by: i, x: f.x, y: f.y });
}

function applyStatus(s: ArenaState, ti: number, by: number, kind: StatusKind, value: number, durSec: number) {
  const target = s.f[ti];
  if ((target.immune[kind] ?? 0) > 0) return;
  if (target.statuses.some((x) => x.kind === kind)) return;
  const kebal = target.spec.archetype === "Kebal" ? supersData.statusRules.kebalDurationFactor : 1;
  target.statuses.push({ kind, value, ms: durSec * 1000 * kebal });
  s.events.push({ type: "status", by, to: ti, x: target.x, y: target.y });
}

const hurt = (f: Fighter, amount: number) => { f.hp = Math.max(0, f.hp - amount); };

function resolveHit(s: ArenaState, ai: number, di: number, rng: Rng, viaShot: boolean) {
  const a = s.f[ai], d = s.f[di];
  const hitX = d.x, hitY = d.y + SHOT_H;
  if (d.invulnMs > 0 || rng() < d.dodgeChance + statusValue(a, "blind")) { s.events.push({ type: "miss", by: ai, to: di, x: hitX, y: hitY }); return; }
  a.comboN = a.comboMs < cfg.comboWindowMs ? a.comboN + 1 : 1;
  a.comboMs = 0;
  const combo = a.comboN >= 3;
  if (combo) a.comboN = 0;
  const crit = rng() < a.critChance;
  let dmg = damage({
    atk: a.stats.atk * (1 - statusValue(a, "atkdown")), def: d.stats.def * (1 - statusValue(d, "defdown")),
    attEgg: a.spec.egg, defEgg: d.spec.egg, attArch: a.spec.archetype, defArch: d.spec.archetype,
    attHpRatio: a.hp / a.hpMax, crit, rand: rng,
  });
  // Peluru arena ditala ikut tahap (tools/sim/arena-kids.ts): jauh vs melee ~45–55% setiap tahap
  if (viaShot) dmg *= (cfg.rangedDamageByStage as Record<string, number>)[a.spec.stage] ?? cfg.rangedDamage;
  if (combo) dmg *= cfg.comboMult;
  const from = Math.sign(a.x - d.x) || -d.facing;
  if (d.blockMs > 0 && d.facing === from) {
    dmg *= cfg.blockDamage;
    s.events.push({ type: "block", by: ai, to: di, x: hitX, y: hitY, dmg: Math.max(1, Math.round(dmg)) });
  } else {
    d.stunMs = Math.max(d.stunMs, combo ? cfg.comboStunMs : cfg.hitstunMs);
    d.x -= from * (combo ? cfg.comboKnockback : cfg.hitKnockback);
    addMeter(s, ai, supersData.meter.perLandedHit);
    s.events.push({ type: crit ? "crit" : "hit", by: ai, to: di, x: hitX, y: hitY, dmg: Math.max(1, Math.round(dmg)) });
  }
  addMeter(s, di, supersData.meter.perHitTaken);
  hurt(d, Math.max(1, Math.round(dmg)));
  const thorns = statusValue(a, "thorns");
  if (thorns) hurt(a, a.hpMax * thorns);
}

/** Musuh hidup terdekat (jarak 2D), atau -1. */
function nearestEnemy(s: ArenaState, i: number): number {
  const a = s.f[i];
  let best = -1, bd = Infinity;
  s.f.forEach((d, j) => {
    if (d.team === a.team || !alive(d)) return;
    const dist = Math.hypot(d.x - a.x, (d.y - a.y) * 1.5);
    if (dist < bd) { bd = dist; best = j; }
  });
  return best;
}

function resolveSuper(s: ArenaState, ai: number, rng: Rng) {
  const a = s.f[ai];
  const di = nearestEnemy(s, ai);
  if (di < 0) return;
  const d = s.f[di];
  if (d.invulnMs > 0) { s.events.push({ type: "miss", by: ai, to: di, x: d.x, y: d.y + SHOT_H }); return; }
  const name = a.fullSuper ? (a.spec.superName as SuperName) : undefined;
  const params = name ? (supersData.supers[name].params as Record<string, number | boolean>) : {};
  const crit = params.autocrit === true || rng() < a.critChance;
  let dmg = damage({
    atk: a.stats.atk * (1 - statusValue(a, "atkdown")), def: d.stats.def * (1 - statusValue(d, "defdown")),
    attEgg: a.spec.egg, defEgg: d.spec.egg, attArch: a.spec.archetype, defArch: d.spec.archetype,
    attHpRatio: a.hp / a.hpMax, crit, rand: rng, superName: name,
  });
  if (!name) dmg *= cfg.basicSuperMult;
  dmg = Math.max(1, Math.round(dmg));
  hurt(d, dmg);
  addMeter(s, di, supersData.meter.perHitTaken);
  s.events.push({ type: "superHit", by: ai, to: di, x: d.x, y: d.y + SHOT_H, dmg });
  if (!name) { d.stunMs = Math.max(d.stunMs, cfg.comboStunMs); return; }
  const dur = Number(params.dur ?? 0);
  const num = (k: string) => Number(params[k] ?? 0);
  for (const k of ["dot", "slow", "defdown", "atkdown", "blind", "thorns"] as StatusKind[]) if (num(k)) applyStatus(s, di, ai, k, num(k), dur);
  if (num("push")) {
    d.stunMs = Math.max(d.stunMs, num("push") * cfg.pushStunMsPerPoint);
    d.x += Math.sign(d.x - a.x || a.facing) * num("push") * cfg.pushKnockbackPerPoint;
  } else d.stunMs = Math.max(d.stunMs, cfg.comboStunMs);
  if (num("invuln")) a.invulnMs = num("invuln") * 1000;
}

function attack(s: ArenaState, i: number, rng: Rng) {
  const a = s.f[i];
  a.cd = attackCd(s, a);
  if (a.ranged) {
    s.shots.push({ id: s.nextShotId++, from: i, x: a.x + a.facing * (cfg.bodyWidth / 2 + 2), y: a.y + SHOT_H, base: a.y, dir: a.facing, travelled: 0 });
    s.events.push({ type: "shot", by: i, x: a.x, y: a.y + SHOT_H });
    return;
  }
  let best = -1, bd = Infinity;
  s.f.forEach((d, j) => {
    if (d.team === a.team || !alive(d) || !sameLevel(a, d)) return;
    const dx = d.x - a.x;
    if (!(Math.sign(dx) === a.facing || dx === 0)) return;
    const gap = Math.abs(dx) - cfg.bodyWidth;
    if (gap <= cfg.meleeReach && Math.abs(dx) < bd) { bd = Math.abs(dx); best = j; }
  });
  if (best < 0) {
    a.comboN = 0;
    s.events.push({ type: "whiff", by: i, x: a.x + a.facing * cfg.bodyWidth, y: a.y + SHOT_H });
    return;
  }
  resolveHit(s, i, best, rng, false);
}

/** Pemain keluar / putus: pet dikira K.O. */
export function knockOut(s: ArenaState, i: number) { if (s.f[i]) s.f[i].hp = 0; }

/** Maju satu langkah. `inputs[i]` untuk petarung i (jump/attack/block/super/down = tekanan baru). */
export function stepArena(s: ArenaState, inputs: ArenaInput[], dt: number, rng: Rng): ArenaState {
  if (s.over) return s;
  s.ms += dt;
  const sec = dt / 1000;

  s.f.forEach((f, i) => {
    if (!alive(f)) return;
    const inp = inputs[i] ?? NO_ARENA_INPUT;
    f.cd = Math.max(0, f.cd - dt);
    f.blockMs = Math.max(0, f.blockMs - dt);
    f.blockCd = Math.max(0, f.blockCd - dt);
    f.stunMs = Math.max(0, f.stunMs - dt);
    f.invulnMs = Math.max(0, f.invulnMs - dt);
    f.comboMs += dt;
    for (const k of Object.keys(f.immune) as StatusKind[]) f.immune[k] = Math.max(0, (f.immune[k] ?? 0) - dt);
    for (let j = f.statuses.length - 1; j >= 0; j--) {
      const st = f.statuses[j];
      if (st.kind === "dot") hurt(f, f.hpMax * st.value * sec);
      st.ms -= dt;
      if (st.ms <= 0) { f.statuses.splice(j, 1); f.immune[st.kind] = supersData.statusRules.sameEffectImmunitySec * 1000; }
    }
    if (f.superMs > 0) {
      f.superMs -= dt;
      if (f.superMs <= 0) { f.superMs = 0; resolveSuper(s, i, rng); }
    }

    const onGround = grounded(f);
    if (f.stunMs <= 0 && f.superMs <= 0) {
      if (inp.left && !inp.right) f.facing = -1;
      if (inp.right && !inp.left) f.facing = 1;
      const dir = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
      f.x += dir * moveSpeed(s, f) * sec;
      if (inp.down && onGround && f.y > 0) {            // turun melalui papan
        f.dropUntil = s.ms + arenaData.dropMs; f.y -= 0.5; f.vy = -1;
      } else if (inp.jump && onGround) {
        f.vy = cfg.jumpV; s.events.push({ type: "jump", by: i, x: f.x, y: f.y });
      }
      if (inp.block && f.canBlock && f.blockCd <= 0) { f.blockMs = cfg.blockMs; f.blockCd = cfg.blockCdMs; }
      if (inp.super && f.meter >= SUPER_MAX) {
        f.meter = 0; f.superMs = cfg.superWindupMs;
        s.events.push({ type: "super", by: i, x: f.x, y: f.y });
      } else if (inp.attack && f.cd <= 0) attack(s, i, rng);
    }
    const lo = cfg.bodyWidth / 2, hi = ARENA_W - cfg.bodyWidth / 2;
    f.x = Math.min(hi, Math.max(lo, f.x));

    // Fizik: jatuh dari tepi papan, graviti, mendarat pada papan dari atas
    if (f.vy === 0 && f.y > 0 && !platUnder(f)) f.vy = -1;
    if (f.vy !== 0 || (f.y > 0 && !platUnder(f))) {
      const prevY = f.y;
      f.vy -= cfg.gravity * sec;
      f.y += f.vy * sec;
      if (f.vy < 0) {
        const land = s.ms >= f.dropUntil
          ? PLATS.filter((p) => prevY >= p.h && f.y <= p.h && over(p, f.x)).sort((a, b) => b.h - a.h)[0]
          : undefined;
        if (land) { f.y = land.h; f.vy = 0; }
      }
      if (f.y <= 0) { f.y = 0; f.vy = 0; }
    }
  });

  // Badan musuh tak bertindih pada tingkat yang sama
  for (let a = 0; a < s.f.length; a++) for (let b = a + 1; b < s.f.length; b++) {
    const p = s.f[a], q = s.f[b];
    if (p.team === q.team || !alive(p) || !alive(q) || !sameLevel(p, q)) continue;
    const dx = q.x - p.x;
    if (Math.abs(dx) < cfg.bodyWidth) {
      const push = (cfg.bodyWidth - Math.abs(dx)) / 2, sgn = Math.sign(dx) || 1;
      p.x = Math.min(ARENA_W - cfg.bodyWidth / 2, Math.max(cfg.bodyWidth / 2, p.x - sgn * push));
      q.x = Math.min(ARENA_W - cfg.bodyWidth / 2, Math.max(cfg.bodyWidth / 2, q.x + sgn * push));
    }
  }

  // Peluru: kena musuh pertama yang dilintasi pada tingkat yang sama
  for (let k = s.shots.length - 1; k >= 0; k--) {
    const sh = s.shots[k];
    const step = cfg.shotSpeed * sec;
    sh.x += sh.dir * step; sh.travelled += step;
    const team = s.f[sh.from].team;
    let hit = -1, hd = Infinity;
    s.f.forEach((d, j) => {
      if (d.team === team || !alive(d) || !sameLevel(d, { y: sh.base })) return;
      const crossed = sh.dir > 0 ? sh.x >= d.x - cfg.bodyWidth / 2 && sh.x - step < d.x + cfg.bodyWidth / 2
        : sh.x <= d.x + cfg.bodyWidth / 2 && sh.x + step > d.x - cfg.bodyWidth / 2;
      const back = Math.abs(sh.x - step * sh.dir - d.x);
      if (crossed && back < hd) { hd = back; hit = j; }
    });
    if (hit >= 0) { s.shots.splice(k, 1); resolveHit(s, sh.from, hit, rng, true); continue; }
    if (sh.travelled > cfg.rangedReach + cfg.bodyWidth || sh.x < -10 || sh.x > ARENA_W + 10) s.shots.splice(k, 1);
  }

  // K.O. & tamat
  s.f.forEach((f, i) => {
    if (!alive(f) && !f.out) {
      f.out = true; f.statuses = []; f.blockMs = 0; f.superMs = 0; f.vy = 0;
      s.events.push({ type: "ko", by: i, x: f.x, y: f.y });
    }
  });
  const teamAlive = (t: Team) => s.f.some((f) => f.team === t && alive(f));
  const a0 = teamAlive(0), a1 = teamAlive(1);
  if (!a0 || !a1) {
    s.over = true; s.koBy = "ko";
    s.winner = !a0 && !a1 ? "draw" : a0 ? 0 : 1;
  } else if (s.ms >= ARENA_ROUND_MS) {
    s.over = true; s.koBy = "time";
    const r0 = teamHp(s, 0), r1 = teamHp(s, 1);
    s.winner = Math.abs(r0 - r1) < 1e-9 ? "draw" : r0 > r1 ? 0 : 1;
  }
  return s;
}

/** Purata HP% pasukan (0..1). */
export function teamHp(s: ArenaState, t: Team): number {
  const m = s.f.filter((f) => f.team === t);
  return m.reduce((a, f) => a + Math.max(0, f.hp) / f.hpMax, 0) / (m.length || 1);
}
export const arenaTimeLeft = (s: ArenaState) => Math.max(0, ARENA_ROUND_MS - s.ms);

// ---------- AI CPU (battle lawan CPU dalam arena) ----------
type CpuLevel = keyof typeof battleCfg.cpu;
interface CpuMem { thinkMs: number; move: -1 | 0 | 1; seenShots: number; goal: number }
const cpuMem = new WeakMap<ArenaFighter, CpuMem>();

/** Input CPU untuk petarung `i`: kejar musuh terdekat merentas tingkat (lompat naik papan, ↓ turun). */
export function arenaCpuInput(s: ArenaState, i: number, dt: number, rng: Rng): ArenaInput {
  const me = s.f[i];
  const inp: ArenaInput = { ...NO_ARENA_INPUT };
  if (s.over || !alive(me) || me.stunMs > 0 || me.superMs > 0) return inp;
  const ti = nearestEnemy(s, i);
  if (ti < 0) return inp;
  const op = s.f[ti];
  const c = battleCfg.cpu[me.spec.stage as CpuLevel] ?? battleCfg.cpu.Kecil;
  const ai = cpuMem.get(me) ?? { thinkMs: 0, move: 0 as const, seenShots: -1, goal: op.x };
  cpuMem.set(me, ai);
  const sec = dt / 1000;
  const dx = op.x - me.x, dir: 1 | -1 = dx >= 0 ? 1 : -1;
  const dist = Math.abs(dx) - cfg.bodyWidth;
  const level = sameLevel(me, op);
  const onGround = grounded(me);

  ai.thinkMs -= dt;
  if (ai.thinkMs <= 0) {
    ai.thinkMs = (1000 / c.react) * (0.6 + rng() * 0.8);
    if (level) {
      const desired = me.ranged ? 50 : cfg.meleeReach - 2;
      ai.goal = op.x - dir * (desired + cfg.bodyWidth);
      // Jenis jauh: dalam jarak tembak, berdiri & tembak (berundur hanya bila musuh terlalu rapat & kadang-kadang)
      if (me.ranged && dist > 24 && dist < cfg.rangedReach - 10 && rng() < cfg.cpuRangedHold) ai.goal = me.x;
      if (me.hp / me.hpMax < 0.25 && rng() < 0.3) ai.goal = me.x - dir * 40;
    } else if (op.y > me.y) {
      // Musuh lebih tinggi: pergi ke bawah papan setingkat di atas aku yang paling dekat dengan musuh, kemudian lompat
      const up = PLATS.filter((p) => p.h > me.y + 1 && p.h <= me.y + cfg.jumpV * cfg.jumpV / (2 * cfg.gravity) - 2);
      const p = up.sort((a, b) => Math.abs(a.x + a.w / 2 - op.x) - Math.abs(b.x + b.w / 2 - op.x))[0];
      ai.goal = p ? Math.min(p.x + p.w - 8, Math.max(p.x + 8, op.x)) : op.x;
    } else ai.goal = op.x; // musuh di bawah: turun (lihat di bawah)
  }
  const gx = ai.goal - me.x;
  if (Math.abs(gx) > 3) { if (gx > 0) inp.right = true; else inp.left = true; }
  else if (me.facing !== dir && level) { if (dir > 0) inp.right = true; else inp.left = true; }

  if (onGround && !level) {
    if (op.y > me.y + cfg.airDodgeHeight) {
      const under = PLATS.some((p) => p.h > me.y && p.h <= me.y + 40 && me.x > p.x + 3 && me.x < p.x + p.w - 3);
      if (under && rng() < c.react * 3 * sec) inp.jump = true;
    } else if (op.y < me.y - cfg.airDodgeHeight && me.y > 0 && rng() < c.react * 2 * sec) inp.down = true;
  }
  // Elak peluru: lompat bila peluru musuh hampir
  for (const sh of s.shots) {
    if (s.f[sh.from].team === me.team || sh.id <= ai.seenShots || !sameLevel(me, { y: sh.base })) continue;
    if (Math.sign(me.x - sh.x) === sh.dir && Math.abs(me.x - sh.x) < 35) { ai.seenShots = sh.id; if (onGround && rng() < c.jumpShot) inp.jump = true; }
  }
  if (level && me.canBlock && me.blockCd <= 0 && dist < cfg.meleeReach + 6 && op.facing === -dir && op.cd <= 60 && rng() < c.block * 4 * sec) inp.block = true;
  if (me.meter >= SUPER_MAX && rng() < 2 * sec) inp.super = true;
  const inRange = me.ranged ? dist < cfg.rangedReach - 8 : dist <= cfg.meleeReach;
  const facingOp = (inp.right ? 1 : inp.left ? -1 : me.facing) === dir;
  if (level && inRange && facingOp && me.cd <= 0 && rng() < c.attack * sec * 2) inp.attack = true;
  return inp;
}
