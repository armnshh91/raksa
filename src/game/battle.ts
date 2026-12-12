// RAKSA: teras battle masa nyata side-view (fungsi tulen, tiada DOM).
// Sama untuk battle lawan CPU (sekarang, dalam peranti) dan battle kawan (fasa 3, server jalankan 20 tick/s).
// - Damage guna formula `damage()` dalam rules.ts (stat, elemen, crit, pasif jenis watak, Super).
// - Semua angka rasa permainan dalam src/data/battle.json. Imbangan stat kekal dalam data yang disimulasi.
// - Rawak disuntik (`rng`) supaya boleh diuji & ditayang semula secara deterministik.
// - `stepBattle` mengubah state sedia ada (untuk 60fps tanpa sampah memori); `createBattle` cipta yang baru.
import archetypes from "../data/archetypes.json";
import cfg from "../data/battle.json";
import eggsData from "../data/eggs.json";
import supersData from "../data/supers.json";
import { damage, statsAt, type Archetype, type Egg, type Stage, type Stats } from "./rules";

export type Side = 0 | 1;
export type Rng = () => number;
export type SuperName = keyof typeof supersData.supers;

export interface FighterSpec {
  id: string; name: string; egg: Egg; stage: Stage; archetype: Archetype; level: number;
  /** Stat `base` dari creatures.json (level terakhir tahap). */
  base: Stats;
  superName: string | null;
  /** Serangan jauh khas watak (creatures.json → attack), cth. Kecil laluan A. Jika tiada, ikut archetype. */
  ranged?: boolean;
}

export interface BattleInput { left: boolean; right: boolean; jump: boolean; attack: boolean; block: boolean; super: boolean }
export const NO_INPUT: Readonly<BattleInput> = { left: false, right: false, jump: false, attack: false, block: false, super: false };

type StatusKind = "dot" | "slow" | "defdown" | "atkdown" | "blind" | "thorns";
export interface Status { kind: StatusKind; value: number; ms: number }

export interface Fighter {
  spec: FighterSpec;
  stats: Stats;
  ranged: boolean;
  canBlock: boolean;
  fullSuper: boolean;
  critChance: number;
  dodgeChance: number;
  x: number; y: number; vy: number; facing: 1 | -1;
  hp: number; hpMax: number; meter: number;
  cd: number; comboN: number; comboMs: number;
  blockMs: number; blockCd: number; stunMs: number; invulnMs: number;
  superMs: number; // > 0: Super sedang bermula; meletup bila sampai 0
  statuses: Status[];
  immune: Partial<Record<StatusKind, number>>;
  /** Ingatan AI (hanya untuk CPU). */
  ai: { thinkMs: number; move: -1 | 0 | 1; seenShots: number };
}

export interface Shot { id: number; from: Side; x: number; y: number; dir: 1 | -1; travelled: number }

export type BattleEventType =
  | "hit" | "crit" | "block" | "miss" | "whiff" | "shot" | "super" | "superHit" | "jump" | "superReady" | "ko" | "status";
export interface BattleEvent { type: BattleEventType; by: Side; x: number; y: number; dmg?: number; status?: StatusKind }

export interface BattleState {
  ms: number;
  f: [Fighter, Fighter];
  shots: Shot[];
  nextShotId: number;
  over: boolean;
  /** Pemenang, atau "draw" jika HP% sama bila masa tamat. */
  winner: Side | "draw" | null;
  koBy: "ko" | "time" | null;
  /** Peristiwa sejak bingkai lepas, untuk bunyi & kesan visual. UI kosongkan selepas baca. */
  events: BattleEvent[];
}

const SUPER_MAX = supersData.meter.max;
const SHOT_HEIGHT = 14;

function passive(arch: Archetype) {
  return archetypes[arch] as { passive: string; value: number; attack?: string };
}

export function makeFighter(spec: FighterSpec, side: Side): Fighter {
  const stats = statsAt(spec.base, spec.level);
  const p = passive(spec.archetype);
  const eggBonus = (eggsData.bonus as Record<string, Record<string, number>>)[spec.egg] ?? {};
  const hpMax = Math.max(1, stats.hp * cfg.hpScale);
  return {
    spec, stats,
    ranged: spec.ranged ?? p.attack === "range",
    canBlock: spec.stage === "Remaja" || spec.stage === "Dewasa",
    fullSuper: spec.stage === "Dewasa" && !!spec.superName && spec.superName in supersData.supers,
    critChance: p.passive === "crit" ? p.value : cfg.baseCrit,
    dodgeChance: (p.passive === "dodge" ? p.value : 0) + (eggBonus.dodge ?? 0),
    x: side === 0 ? cfg.arenaWidth * 0.25 : cfg.arenaWidth * 0.75,
    y: 0, vy: 0, facing: side === 0 ? 1 : -1,
    hp: hpMax, hpMax, meter: 0,
    cd: 0, comboN: 0, comboMs: 1e9,
    blockMs: 0, blockCd: 0, stunMs: 0, invulnMs: 0, superMs: 0,
    statuses: [], immune: {},
    ai: { thinkMs: 0, move: 0, seenShots: -1 },
  };
}

export function createBattle(a: FighterSpec, b: FighterSpec): BattleState {
  return { ms: 0, f: [makeFighter(a, 0), makeFighter(b, 1)], shots: [], nextShotId: 0, over: false, winner: null, koBy: null, events: [] };
}

// ---------- Pembantu ----------
const statusValue = (f: Fighter, kind: StatusKind) => f.statuses.reduce((v, s) => (s.kind === kind ? Math.max(v, s.value) : v), 0);
const avgSpd = (s: BattleState) => (s.f[0].stats.spd + s.f[1].stats.spd) / 2 || 1;
function slowMult(f: Fighter) { return 1 - Math.min(cfg.slowFactorCap, statusValue(f, "slow")); }
function moveSpeed(s: BattleState, f: Fighter) {
  return cfg.moveSpeed * (1 + cfg.spdMoveFactor * (f.stats.spd / avgSpd(s) - 1)) * slowMult(f);
}
function attackCd(s: BattleState, f: Fighter) {
  return cfg.attackCdMs * Math.sqrt(avgSpd(s) / Math.max(1, f.stats.spd)) / slowMult(f);
}
const grounded = (f: Fighter) => f.y <= 0 && f.vy === 0;

function addMeter(s: BattleState, side: Side, amount: number) {
  const f = s.f[side];
  const was = f.meter;
  f.meter = Math.min(SUPER_MAX, f.meter + amount);
  if (was < SUPER_MAX && f.meter >= SUPER_MAX) s.events.push({ type: "superReady", by: side, x: f.x, y: f.y });
}

function applyStatus(s: BattleState, target: Fighter, by: Side, kind: StatusKind, value: number, durSec: number) {
  if ((target.immune[kind] ?? 0) > 0) return; // statusRules: kebal sementara selepas kesan sama tamat
  if (target.statuses.some((x) => x.kind === kind)) return; // statusRules.stacking = false
  const kebal = target.spec.archetype === "Kebal" ? supersData.statusRules.kebalDurationFactor : 1;
  target.statuses.push({ kind, value, ms: durSec * 1000 * kebal });
  s.events.push({ type: "status", by, x: target.x, y: target.y, status: kind });
}

function hurt(s: BattleState, target: Fighter, amount: number) {
  target.hp = Math.max(0, target.hp - amount);
}

/** Selesaikan satu pukulan biasa (melee atau peluru) dari `by` ke lawannya. */
function resolveHit(s: BattleState, by: Side, rng: Rng, viaShot: boolean) {
  const a = s.f[by], d = s.f[(1 - by) as Side];
  const hitX = d.x, hitY = d.y + SHOT_HEIGHT;
  if (d.invulnMs > 0) { s.events.push({ type: "miss", by, x: hitX, y: hitY }); return; }
  const missChance = d.dodgeChance + statusValue(a, "blind");
  if (rng() < missChance) { s.events.push({ type: "miss", by, x: hitX, y: hitY }); return; }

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
  if (viaShot) dmg *= cfg.rangedDamage;
  if (combo) dmg *= cfg.comboMult;

  const from = Math.sign(a.x - d.x) || -d.facing;
  const blocked = d.blockMs > 0 && d.facing === from; // Tahan hanya lindungi bahagian depan
  if (blocked) {
    dmg *= cfg.blockDamage;
    s.events.push({ type: "block", by, x: hitX, y: hitY, dmg: Math.max(1, Math.round(dmg)) });
  } else {
    d.stunMs = Math.max(d.stunMs, combo ? cfg.comboStunMs : cfg.hitstunMs);
    d.x -= from * (combo ? cfg.comboKnockback : cfg.hitKnockback);
    addMeter(s, by, supersData.meter.perLandedHit);
    s.events.push({ type: crit ? "crit" : "hit", by, x: hitX, y: hitY, dmg: Math.max(1, Math.round(dmg)) });
  }
  addMeter(s, (1 - by) as Side, supersData.meter.perHitTaken);
  hurt(s, d, Math.max(1, Math.round(dmg)));
  const thorns = statusValue(a, "thorns"); // Cas: penyerang hilang HP setiap kali menyerang
  if (thorns) hurt(s, a, a.hpMax * thorns);
}

/** Super meletup: tak boleh ditahan atau dielak (kecuali lawan kebal). Status penuh hanya untuk Dewasa. */
function resolveSuper(s: BattleState, by: Side, rng: Rng) {
  const a = s.f[by], d = s.f[(1 - by) as Side];
  if (d.invulnMs > 0) { s.events.push({ type: "miss", by, x: d.x, y: d.y + SHOT_HEIGHT }); return; }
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
  hurt(s, d, dmg);
  addMeter(s, (1 - by) as Side, supersData.meter.perHitTaken);
  s.events.push({ type: "superHit", by, x: d.x, y: d.y + SHOT_HEIGHT, dmg });
  if (!name) { d.stunMs = Math.max(d.stunMs, cfg.comboStunMs); return; }
  const dur = Number(params.dur ?? 0);
  const num = (k: string) => Number(params[k] ?? 0);
  if (num("dot")) applyStatus(s, d, by, "dot", num("dot"), dur);
  if (num("slow")) applyStatus(s, d, by, "slow", num("slow"), dur);
  if (num("defdown")) applyStatus(s, d, by, "defdown", num("defdown"), dur);
  if (num("atkdown")) applyStatus(s, d, by, "atkdown", num("atkdown"), dur);
  if (num("blind")) applyStatus(s, d, by, "blind", num("blind"), dur);
  if (num("thorns")) applyStatus(s, d, by, "thorns", num("thorns"), dur);
  if (num("push")) { // Ombak/Kaku: tolak jauh + pening
    d.stunMs = Math.max(d.stunMs, num("push") * cfg.pushStunMsPerPoint);
    d.x += Math.sign(d.x - a.x || a.facing) * num("push") * cfg.pushKnockbackPerPoint;
  } else d.stunMs = Math.max(d.stunMs, cfg.comboStunMs);
  if (num("invuln")) a.invulnMs = num("invuln") * 1000;
}

function attack(s: BattleState, by: Side, rng: Rng) {
  const a = s.f[by], d = s.f[(1 - by) as Side];
  a.cd = attackCd(s, a);
  if (a.ranged) { // peluru tenaga ikut arah berpaling
    s.shots.push({ id: s.nextShotId++, from: by, x: a.x + a.facing * (cfg.bodyWidth / 2 + 2), y: a.y + SHOT_HEIGHT, dir: a.facing, travelled: 0 });
    s.events.push({ type: "shot", by, x: a.x, y: a.y + SHOT_HEIGHT });
    return;
  }
  const dx = d.x - a.x;
  const facingOk = Math.sign(dx) === a.facing || dx === 0;
  const gap = Math.abs(dx) - cfg.bodyWidth;
  const tooHigh = d.y - a.y > cfg.airDodgeHeight; // lawan melompat tinggi = elak pukulan darat
  if (!facingOk || gap > cfg.meleeReach || tooHigh) {
    a.comboN = 0;
    s.events.push({ type: "whiff", by, x: a.x + a.facing * cfg.bodyWidth, y: a.y + SHOT_HEIGHT });
    return;
  }
  resolveHit(s, by, rng, false);
}

/** Maju satu langkah masa. `inputs[i]` = butang ditekan sisi i bingkai ini (attack/jump/block/super = tekanan baru). */
export function stepBattle(s: BattleState, inputs: [BattleInput, BattleInput], dt: number, rng: Rng): BattleState {
  if (s.over) return s;
  s.ms += dt;
  const sec = dt / 1000;

  for (const side of [0, 1] as Side[]) {
    const f = s.f[side], inp = inputs[side];
    f.cd = Math.max(0, f.cd - dt);
    f.blockMs = Math.max(0, f.blockMs - dt);
    f.blockCd = Math.max(0, f.blockCd - dt);
    f.stunMs = Math.max(0, f.stunMs - dt);
    f.invulnMs = Math.max(0, f.invulnMs - dt);
    f.comboMs += dt;
    for (const k of Object.keys(f.immune) as StatusKind[]) f.immune[k] = Math.max(0, (f.immune[k] ?? 0) - dt);
    for (let i = f.statuses.length - 1; i >= 0; i--) {
      const st = f.statuses[i];
      if (st.kind === "dot") hurt(s, f, f.hpMax * st.value * sec);
      st.ms -= dt;
      if (st.ms <= 0) { f.statuses.splice(i, 1); f.immune[st.kind] = supersData.statusRules.sameEffectImmunitySec * 1000; }
    }
    if (f.superMs > 0) {
      f.superMs -= dt;
      if (f.superMs <= 0) { f.superMs = 0; resolveSuper(s, side, rng); }
    }

    if (f.stunMs <= 0 && f.superMs <= 0) {
      // Kiri/kanan: berpaling dan bergerak (tekan sekali untuk tukar arah)
      if (inp.left && !inp.right) f.facing = -1;
      if (inp.right && !inp.left) f.facing = 1;
      const dir = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
      f.x += dir * moveSpeed(s, f) * sec;
      if (inp.jump && grounded(f)) { f.vy = cfg.jumpV; s.events.push({ type: "jump", by: side, x: f.x, y: 0 }); }
      if (inp.block && f.canBlock && f.blockCd <= 0) { f.blockMs = cfg.blockMs; f.blockCd = cfg.blockCdMs; }
      if (inp.super && f.meter >= SUPER_MAX) {
        f.meter = 0; f.superMs = cfg.superWindupMs;
        s.events.push({ type: "super", by: side, x: f.x, y: f.y });
      } else if (inp.attack && f.cd <= 0) attack(s, side, rng);
    }
    // Graviti
    if (f.y > 0 || f.vy !== 0) {
      f.vy -= cfg.gravity * sec;
      f.y += f.vy * sec;
      if (f.y <= 0) { f.y = 0; f.vy = 0; }
    }
  }

  // Badan tak boleh bertindih bila kedua-dua dekat tanah (lompat tinggi boleh lintas atas lawan)
  const [p, q] = s.f;
  const dx = q.x - p.x;
  if (Math.abs(dx) < cfg.bodyWidth && Math.abs(p.y - q.y) < cfg.airDodgeHeight) {
    const push = (cfg.bodyWidth - Math.abs(dx)) / 2;
    const sgn = Math.sign(dx) || 1;
    p.x -= sgn * push; q.x += sgn * push;
  }
  const lo = cfg.bodyWidth / 2, hi = cfg.arenaWidth - cfg.bodyWidth / 2;
  for (const f of s.f) f.x = Math.min(hi, Math.max(lo, f.x));

  // Peluru
  for (let i = s.shots.length - 1; i >= 0; i--) {
    const sh = s.shots[i];
    const step = cfg.shotSpeed * sec;
    sh.x += sh.dir * step; sh.travelled += step;
    const target = s.f[(1 - sh.from) as Side];
    const crossed = sh.dir > 0 ? sh.x >= target.x - cfg.bodyWidth / 2 && sh.x - step < target.x + cfg.bodyWidth / 2
      : sh.x <= target.x + cfg.bodyWidth / 2 && sh.x + step > target.x - cfg.bodyWidth / 2;
    if (crossed && target.y < cfg.airDodgeHeight) { s.shots.splice(i, 1); resolveHit(s, sh.from, rng, true); continue; }
    if (sh.travelled > cfg.rangedReach + cfg.bodyWidth || sh.x < -10 || sh.x > cfg.arenaWidth + 10) s.shots.splice(i, 1);
  }

  // Tamat?
  const [h0, h1] = [s.f[0].hp, s.f[1].hp];
  if (h0 <= 0 || h1 <= 0) {
    s.over = true; s.koBy = "ko";
    s.winner = h0 <= 0 && h1 <= 0 ? "draw" : h0 <= 0 ? 1 : 0;
    s.events.push({ type: "ko", by: s.winner === 1 ? 1 : 0, x: (h0 <= 0 ? s.f[0] : s.f[1]).x, y: 0 });
  } else if (s.ms >= cfg.roundMs) {
    s.over = true; s.koBy = "time";
    const r0 = h0 / s.f[0].hpMax, r1 = h1 / s.f[1].hpMax;
    s.winner = Math.abs(r0 - r1) < 1e-9 ? "draw" : r0 > r1 ? 0 : 1;
  }
  return s;
}

/** Baki masa pusingan (ms). */
export const timeLeft = (s: BattleState) => Math.max(0, cfg.roundMs - s.ms);
export const ROUND_MS = cfg.roundMs;
export const ARENA_W = cfg.arenaWidth;

// ---------- AI CPU ----------
type CpuLevel = keyof typeof cfg.cpu;

/** Input CPU untuk sisi `side` bingkai ini. Kepintaran ikut tahap watak CPU (battle.json → cpu). */
export function cpuInput(s: BattleState, side: Side, dt: number, rng: Rng): BattleInput {
  const me = s.f[side], op = s.f[(1 - side) as Side];
  const c = cfg.cpu[me.spec.stage as CpuLevel] ?? cfg.cpu.Kecil;
  const inp: BattleInput = { ...NO_INPUT };
  if (s.over || me.stunMs > 0 || me.superMs > 0) return inp;
  const sec = dt / 1000;
  const dx = op.x - me.x;
  const dir: 1 | -1 = dx >= 0 ? 1 : -1;
  const dist = Math.abs(dx) - cfg.bodyWidth;
  const ai = me.ai;

  ai.thinkMs -= dt;
  if (ai.thinkMs <= 0) {
    ai.thinkMs = (1000 / c.react) * (0.6 + rng() * 0.8);
    const desired = me.ranged ? 55 : cfg.meleeReach - 3;
    if (me.hp / me.hpMax < 0.25 && op.hp / op.hpMax > me.hp / me.hpMax && rng() < 0.3) ai.move = (-dir) as -1 | 1;
    else if (dist > desired + 6) ai.move = dir;
    else if (me.ranged && dist < desired - 25) ai.move = rng() < 0.6 ? ((-dir) as -1 | 1) : 0;
    else ai.move = rng() < 0.15 ? ((-dir) as -1 | 1) : 0;
  }
  if (ai.move > 0) inp.right = true;
  else if (ai.move < 0) inp.left = true;
  else if (me.facing !== dir) { if (dir > 0) inp.right = true; else inp.left = true; } // berpaling ke lawan

  // Elak peluru: lompat bila peluru lawan hampir (sekali setiap peluru)
  for (const sh of s.shots) {
    if (sh.from === side || sh.id <= ai.seenShots) continue;
    const toward = Math.sign(me.x - sh.x) === sh.dir;
    if (toward && Math.abs(me.x - sh.x) < 45) { ai.seenShots = sh.id; if (rng() < c.jumpShot) inp.jump = true; }
  }
  // Tahan bila lawan dekat dan menghadap kita (ramalan, sebab pukulan berlaku serta-merta)
  if (me.canBlock && me.blockCd <= 0 && dist < cfg.meleeReach + 8 && op.facing === -dir && op.cd <= 60 && rng() < c.block * 4 * sec) inp.block = true;
  // Super bila sedia
  if (me.meter >= SUPER_MAX && rng() < 2 * sec) inp.super = true;
  // Serang bila dalam jarak & menghadap lawan
  const inRange = me.ranged ? dist < cfg.rangedReach - 10 : dist <= cfg.meleeReach;
  const facingOp = (inp.right ? 1 : inp.left ? -1 : me.facing) === dir;
  if (inRange && facingOp && me.cd <= 0 && rng() < c.attack * sec * 2) inp.attack = true;
  return inp;
}
