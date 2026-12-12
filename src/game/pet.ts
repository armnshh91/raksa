// RAKSA: state pet dan gelung masa. Semua fungsi di sini TULEN: tiada DOM, tiada Date.now(), tiada Math.random().
// Fungsi yang sama dipakai untuk main live dan untuk catch-up offline (docs/design.md, "Cara kira masa offline").
//
// Prinsip (CLAUDE.md): tiada bentuk gagal, pet tak mati. Care mistake = EXP -10% selama 24 jam (paling rendah 50%).
// Sakit = EXP berhenti sampai diberi ubat.
import eggsData from "../data/eggs.json";
import creaturesData from "../data/creatures.json";
import {
  careExpMultiplier, ENERGY_MAX, ENERGY_REGEN_PER_HOUR, EVOLVE_MIN_STAGE_MS, EXP_SOURCES, expToNext, STAGE_RANGE,
  type Egg, type Stage,
} from "./rules";

// ---------- Pemalar masa ----------
export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
/** Satu tick = 1 minit permainan. */
export const TICK_MS = MINUTE;
/** Catch-up maksimum supaya app tak beku selepas lama tak dibuka. */
export const MAX_CATCHUP_MS = 7 * DAY;

// ---------- Pemalar jagaan ----------
export const HEARTS_MAX = 4;
export const POOP_MAX = 4;
/** Masa pemain ada untuk respon "call" (lapar habis, najis, lampu) sebelum dikira care mistake. */
export const CALL_GRACE_MS = 15 * MINUTE;
/** Jika call terus diabaikan, satu lagi care mistake setiap tempoh ini. */
export const CALL_REPEAT_MS = HOUR;
export const MISTAKE_WINDOW_MS = DAY;
/** Pet baru menetas tak terus tidur, supaya pemain yang mula main waktu malam sempat berkenalan. */
export const NEWBORN_AWAKE_MS = 2 * HOUR;
/** Mata risiko sakit: overfeed +1, ganggu tidur +1, setiap jam dengan najis >= 3 +1. Sakit bila capai had. */
export const SICK_THRESHOLD = 4;
export const SICK_POINT_DECAY_MIN = 6 * 60;
export const DIRTY_POOP_LEVEL = 3;
export const DIRTY_SICK_EVERY_MIN = 60;
export const TRAIN_ENERGY = -EXP_SOURCES.training.energy; // 20
export const MEAL_ENERGY = EXP_SOURCES.meal.energy; // 15

export interface EggCare {
  hungerEveryMin: number;
  happyEveryMin: number;
  /** Kadar gembira turun bila pet belum training hari ini (Zap lebih laju). */
  happyNoTrainEveryMin: number;
  poopEveryMin: number;
  /** Waktu tidur [jam mula, jam bangun] dalam waktu tempatan pemain. */
  sleep: [number, number];
}
export const CARE = eggsData.care as unknown as Record<Egg, EggCare>;

// ---------- Data watak ----------
export interface Creature {
  id: string; name: string; egg: Egg; stage: Stage; path: string | null; parent: string | null;
  evolvesTo: { A: string; B: string } | null; archetype: string;
  /** "range" = serang jauh walaupun archetype melee (cth. Kecil laluan A). */
  attack?: "range";
  base: { hp: number; atk: number; def: number; spd: number };
  super: string | null; sprite: { size: number; front: string; right: string };
}
export const CREATURES = creaturesData as unknown as Creature[];
const BY_ID = new Map(CREATURES.map((c) => [c.id, c]));
export function creature(id: string): Creature {
  const c = BY_ID.get(id);
  if (!c) throw new Error(`Watak tak wujud: ${id}`);
  return c;
}

// ---------- State ----------
export interface Counters {
  careMistakes: number; training: number; overfeed: number; sleepDisturb: number; battles: number; wins: number;
}
export interface PetState {
  v: 1;
  id: string;
  egg: Egg;
  species: string;
  /** Kod laluan: "" untuk Bayi, kemudian "A", "AB", "ABA". */
  path: string;
  level: number;
  /** EXP terkumpul ke arah level seterusnya. */
  exp: number;
  /** 0..HEARTS_MAX */
  hunger: number;
  /** 0..HEARTS_MAX */
  happy: number;
  /** 0..ENERGY_MAX, boleh pecahan (pulih sedikit setiap minit). Papar dengan Math.floor. */
  energy: number;
  weight: number;
  poop: number;
  sick: boolean;
  sickPoints: number;
  asleep: boolean;
  /** Dibangunkan pemain semasa waktu tidur: kekal berjaga sehingga masa ini (ms). */
  wokeUntil?: number;
  /** Minit berjaga dalam waktu tidur (dibangunkan). Dibayar balik dengan bangun lewat pagi esok. Maks SLEEP_DEBT_MAX_MIN. */
  sleepDebtMin?: number;
  lightsOn: boolean;
  /** Ofset zon masa pemain dalam minit, timur UTC positif (Malaysia = 480). */
  tzOffsetMin: number;
  bornAt: number;
  stageStartedAt: number;
  /** Masa terakhir state ini dikira (sentiasa gandaan tick dari bornAt). */
  lastSeen: number;
  /** Masa aksi pemain terakhir. Dipakai untuk pilih save yang lebih baru semasa sync. */
  updatedAt: number;
  /** Minit berjaga terkumpul untuk setiap kitaran. */
  timers: { hunger: number; happy: number; poop: number; sickDecay: number; dirty: number };
  /** Masa sesuatu call bermula, atau null jika tiada call. */
  calls: { hunger: number | null; poop: number | null; light: number | null };
  lightMistakeTonight: boolean;
  /** Timestamp care mistake dalam 24 jam lepas. */
  mistakes: number[];
  day: { key: string; mistake: boolean; trained: boolean };
  /** Pembilang ala V-Pet. Di-reset setiap evolve. */
  counters: Counters;
  /** Nama pet pilihan pemain: ditetapkan semasa menetas, unik di server, tak boleh tukar. Kosong untuk save lama. */
  nickname?: string;
  /**
   * Mod Taska: pet dihantar ke taska, masa pet berhenti (tiada lapar, najis, call atau mistake).
   * Had DAYCARE_MAX_MS sehari (hari tempatan). Bila had habis, pet balik sendiri dan masa berjalan semula.
   * Pilihan supaya save lama kekal sah.
   */
  daycare?: Daycare;
}
export interface Daycare { since: number | null; usedMs: number; key: string; autoReturnedAt: number | null }
/** Taska paling lama 8 jam sehari (docs/design.md: penambahbaikan #4). */
export const DAYCARE_MAX_MS = 8 * HOUR;

const emptyCounters = (): Counters => ({ careMistakes: 0, training: 0, overfeed: 0, sleepDisturb: 0, battles: 0, wins: 0 });

// ---------- Masa tempatan ----------
export function localHour(t: number, tzOffsetMin: number): number {
  return new Date(t + tzOffsetMin * MINUTE).getUTCHours();
}
export function dayKey(t: number, tzOffsetMin: number): string {
  return new Date(t + tzOffsetMin * MINUTE).toISOString().slice(0, 10);
}
export function isSleepHour(hour: number, [start, end]: [number, number]): boolean {
  return start > end ? hour >= start || hour < end : hour >= start && hour < end;
}
/** Waktu tidur jadual (tanpa kira dibangunkan / hutang tidur). */
function sleepHourNow(s: PetState, t: number): boolean {
  if (t - s.bornAt < NEWBORN_AWAKE_MS) return false;
  return isSleepHour(localHour(t, s.tzOffsetMin), CARE[s.egg].sleep);
}

// ---------- Cipta ----------
export function hatch(egg: Egg, id: string, now: number, tzOffsetMin: number, nickname?: string): PetState {
  const baby = (eggsData.bayi as Record<Egg, string>)[egg];
  return {
    ...(nickname ? { nickname } : {}),
    v: 1, id, egg, species: baby, path: "", level: 1, exp: 0,
    hunger: HEARTS_MAX, happy: HEARTS_MAX, energy: ENERGY_MAX, weight: 5, poop: 0,
    sick: false, sickPoints: 0, asleep: false, lightsOn: true, tzOffsetMin,
    bornAt: now, stageStartedAt: now, lastSeen: now, updatedAt: now,
    timers: { hunger: 0, happy: 0, poop: 0, sickDecay: 0, dirty: 0 },
    calls: { hunger: null, poop: null, light: null },
    lightMistakeTonight: false, mistakes: [],
    day: { key: dayKey(now, tzOffsetMin), mistake: false, trained: false },
    counters: emptyCounters(),
  };
}

// ---------- Gelung masa ----------
/**
 * Majukan pet sebanyak `dt` ms. Dikira dalam tick 1 minit; baki bawah 1 minit dibawa ke panggilan seterusnya
 * (lastSeen tidak bergerak untuk baki itu). Maksimum MAX_CATCHUP_MS sekali panggil.
 */
export function step(state: PetState, dt: number): PetState {
  if (dt < TICK_MS) return state;
  const s = structuredClone(state);
  if (dt > MAX_CATCHUP_MS) {
    // Terlalu lama: langkau ke 7 hari terakhir. Masa yang dilangkau tidak dikira sama sekali.
    const skip = Math.floor((dt - MAX_CATCHUP_MS) / TICK_MS) * TICK_MS;
    s.lastSeen += skip;
    dt -= skip;
  }
  const ticks = Math.floor(dt / TICK_MS);
  for (let i = 0; i < ticks; i++) {
    s.lastSeen += TICK_MS;
    tick(s, s.lastSeen);
  }
  return s;
}

/** Catch-up dari `lastSeen` ke `now`. Jam peranti yang mundur diabaikan (pet tunggu sehingga masa sebenar sampai). */
export function catchUp(state: PetState, now: number): PetState {
  return step(state, now - state.lastSeen);
}

function addMistake(s: PetState, t: number) {
  s.mistakes.push(t);
  s.counters.careMistakes++;
  s.day.mistake = true;
}

function handleCall(s: PetState, key: "hunger" | "poop", active: boolean, t: number) {
  if (!active) { s.calls[key] = null; return; }
  const since = s.calls[key];
  if (since === null) { s.calls[key] = t; return; }
  if (t - since >= CALL_GRACE_MS) {
    addMistake(s, t);
    s.calls[key] = t + CALL_REPEAT_MS - CALL_GRACE_MS; // mistake seterusnya selepas CALL_REPEAT_MS
  }
}

/** Satu minit permainan, berakhir pada masa `t`. Mengubah `s` (dipanggil hanya pada salinan). */
function tick(s: PetState, t: number) {
  const care = CARE[s.egg];
  s.mistakes = s.mistakes.filter((m) => t - m < MISTAKE_WINDOW_MS);

  // Taska: masa beku sehingga had harian habis.
  const dc = s.daycare;
  if (dc) {
    const k = dayKey(t, s.tzOffsetMin);
    if (k !== dc.key) { dc.key = k; dc.usedMs = 0; }
    if (dc.since !== null) {
      if (dc.usedMs < DAYCARE_MAX_MS) { dc.usedMs += TICK_MS; return; }
      dc.since = null; dc.autoReturnedAt = t; // had habis: balik sendiri, masa berjalan semula mulai minit ini
    }
  }

  // Hari baru (waktu tempatan): bonus sehari tanpa care mistake.
  const key = dayKey(t, s.tzOffsetMin);
  if (key !== s.day.key) {
    if (!s.day.mistake && !s.sick) addExpRaw(s, EXP_SOURCES.noMistakeDayBonus);
    s.day = { key, mistake: false, trained: false };
  }

  // Tidur dan bangun.
  // Dibangunkan: berjaga walaupun waktu tidur (hutang tidur bertambah).
  // Hutang tidur: selepas waktu tidur tamat, pet yang masih tidur terus tidur sehingga hutang habis (bangun lewat).
  const hourSleep = sleepHourNow(s, t);
  const woke = !!s.wokeUntil && t < s.wokeUntil;
  const debt = s.sleepDebtMin ?? 0;
  const sleepNow = !woke && (hourSleep || (s.asleep && debt > 0));
  if (hourSleep && woke) s.sleepDebtMin = Math.min(SLEEP_DEBT_MAX_MIN, debt + 1);
  else if (sleepNow && !hourSleep) s.sleepDebtMin = Math.max(0, debt - 1);
  if (sleepNow && !s.asleep) {
    s.asleep = true;
    s.lightMistakeTonight = false;
    s.calls.hunger = null; s.calls.poop = null; s.calls.light = null;
  } else if (!sleepNow && s.asleep) {
    s.asleep = false;
    s.lightsOn = true;
    s.calls.light = null;
  }

  if (s.asleep) {
    // Waktu tidur: lapar/gembira/najis beku, tiada call kecuali lampu.
    if (s.lightsOn) {
      if (s.calls.light === null) s.calls.light = t;
      else if (!s.lightMistakeTonight && t - s.calls.light >= CALL_GRACE_MS) {
        addMistake(s, t);
        s.lightMistakeTonight = true;
      }
    } else {
      s.energy = ENERGY_MAX; // tidur dengan lampu ditutup: tenaga penuh semula
    }
    return;
  }

  // Berjaga. Dikejut dalam waktu tidur = mengantuk: tenaga tak pulih sehingga tidur semula.
  if (!(hourSleep && woke)) s.energy = Math.min(ENERGY_MAX, s.energy + ENERGY_REGEN_PER_HOUR / 60);

  if (++s.timers.hunger >= care.hungerEveryMin) { s.hunger = Math.max(0, s.hunger - 1); s.timers.hunger = 0; }
  const happyRate = s.day.trained ? care.happyEveryMin : care.happyNoTrainEveryMin;
  if (++s.timers.happy >= happyRate) { s.happy = Math.max(0, s.happy - 1); s.timers.happy = 0; }
  if (++s.timers.poop >= care.poopEveryMin) { s.poop = Math.min(POOP_MAX, s.poop + 1); s.timers.poop = 0; }

  if (++s.timers.sickDecay >= SICK_POINT_DECAY_MIN) { s.sickPoints = Math.max(0, s.sickPoints - 1); s.timers.sickDecay = 0; }
  if (s.poop >= DIRTY_POOP_LEVEL) {
    if (++s.timers.dirty >= DIRTY_SICK_EVERY_MIN) { s.sickPoints++; s.timers.dirty = 0; }
  } else s.timers.dirty = 0;
  if (!s.sick && s.sickPoints >= SICK_THRESHOLD) s.sick = true;

  handleCall(s, "hunger", s.hunger === 0, t);
  handleCall(s, "poop", s.poop > 0, t);
}

// ---------- EXP, level, evolve ----------
export function stageMaxLevel(s: PetState): number {
  return STAGE_RANGE[creature(s.species).stage][1];
}
export function mistakesInWindow(s: PetState): number {
  return s.mistakes.filter((m) => s.lastSeen - m < MISTAKE_WINDOW_MS).length;
}
export function expMultiplier(s: PetState): number {
  return s.sick ? 0 : careExpMultiplier(mistakesInWindow(s));
}

/** Tambah EXP tanpa pengganda. Level tersekat di level terakhir tahap sehingga pemain pilih evolve. */
function addExpRaw(s: PetState, amount: number) {
  if (amount <= 0) return;
  const cap = stageMaxLevel(s);
  s.exp += amount;
  while (s.level < cap && s.exp >= expToNext(s.level)) {
    s.exp -= expToNext(s.level);
    s.level++;
  }
  if (s.level === cap) s.exp = Number.isFinite(expToNext(cap)) ? Math.min(s.exp, expToNext(cap)) : 0;
}

/** Tambah EXP dengan pengganda jagaan (dan 0 jika sakit). Pulangkan EXP sebenar yang diberi. */
function gainExp(s: PetState, base: number): number {
  const amount = Math.round(base * expMultiplier(s));
  addExpRaw(s, amount);
  return amount;
}

/** EXP penuh di level terakhir tahap (sebelum semakan masa). */
export function evolveExpDone(s: PetState): boolean {
  const c = creature(s.species);
  return !!c.evolvesTo && s.level === stageMaxLevel(s) && s.exp >= expToNext(s.level);
}
/** Baki masa (ms) sebelum tahap ini cukup lama untuk evolve (0 = cukup). Dikira dari lastSeen. */
export function evolveWaitMs(s: PetState): number {
  const min = EVOLVE_MIN_STAGE_MS[creature(s.species).stage as Stage] ?? 0;
  return Math.max(0, s.stageStartedAt + min - s.lastSeen);
}
export function evolveReady(s: PetState): boolean {
  return evolveExpDone(s) && evolveWaitMs(s) === 0;
}

export function evolveOptions(s: PetState): { A: Creature; B: Creature } | null {
  const c = creature(s.species);
  return c.evolvesTo ? { A: creature(c.evolvesTo.A), B: creature(c.evolvesTo.B) } : null;
}

/** Pemain pilih A (laluan Serang) atau B (laluan Tahan). Pembilang di-reset; jagaan lain kekal. */
export function evolve(state: PetState, choice: "A" | "B", now: number): PetState {
  if (!evolveReady(state)) throw new Error("Pet belum sedia untuk evolve");
  let s = catchUp(state, now);
  if (s === state) s = structuredClone(state);
  const next = creature(s.species).evolvesTo![choice];
  s.species = next;
  s.path += choice;
  s.level += 1;
  s.exp = 0;
  s.stageStartedAt = now;
  s.updatedAt = now;
  s.counters = emptyCounters();
  return s;
}

// ---------- Aksi pemain ----------
export type ActionFail = "tidur" | "penat" | "takSakit" | "takPerlu" | "taska" | "taskaPenuh";
export interface ActionResult { state: PetState; ok: boolean; fail?: ActionFail; exp?: number; overfeed?: boolean }

/** Semua aksi buat catch-up dahulu ke `now`, kemudian ubah salinan state. */
function act(state: PetState, now: number, fn: (s: PetState) => Omit<ActionResult, "state">): ActionResult {
  let s = catchUp(state, now);
  if (s === state) s = structuredClone(state);
  if (inDaycare(s)) return { state, ok: false, fail: "taska" }; // pet tiada di rumah
  const r = fn(s);
  if (r.ok) s.updatedAt = now;
  return { state: r.ok ? s : state, ...r };
}

export function feed(state: PetState, now: number): ActionResult {
  return act(state, now, (s) => {
    if (s.asleep) return { ok: false, fail: "tidur" };
    if (s.hunger >= HEARTS_MAX) {
      s.counters.overfeed++; s.weight += 1; s.sickPoints++;
      if (s.sickPoints >= SICK_THRESHOLD) s.sick = true;
      return { ok: true, overfeed: true, exp: 0 };
    }
    s.hunger++; s.weight += 1; s.calls.hunger = null;
    s.energy = Math.min(ENERGY_MAX, s.energy + MEAL_ENERGY);
    return { ok: true, exp: gainExp(s, EXP_SOURCES.meal.exp) };
  });
}

export function snack(state: PetState, now: number): ActionResult {
  return act(state, now, (s) => {
    if (s.asleep) return { ok: false, fail: "tidur" };
    s.happy = Math.min(HEARTS_MAX, s.happy + 1);
    s.weight += 2;
    return { ok: true, exp: 0 };
  });
}

/** Pet cukup tenaga untuk training? (UI semak sebelum mula mini-game.) */
export function canTrain(s: PetState): ActionFail | null {
  if (s.asleep) return "tidur";
  if (s.energy < TRAIN_ENERGY) return "penat";
  return null;
}

/** `score` 0..1 dari mini-game. EXP 10–30, separuh jika lapar atau sedih. */
export function train(state: PetState, score: number, now: number): ActionResult {
  return act(state, now, (s) => {
    const fail = canTrain(s);
    if (fail) return { ok: false, fail };
    const [lo, hi] = EXP_SOURCES.training.exp;
    let base = lo + (hi - lo) * Math.min(1, Math.max(0, score));
    if (s.hunger === 0 || s.happy === 0) base /= 2;
    s.energy -= TRAIN_ENERGY;
    s.counters.training++;
    s.day.trained = true;
    return { ok: true, exp: gainExp(s, base) };
  });
}

export const BATTLE_ENERGY = -EXP_SOURCES.cpuWin.energy; // 25

export function canBattle(s: PetState): ActionFail | null {
  if (s.asleep) return "tidur";
  if (s.energy < BATTLE_ENERGY) return "penat";
  return null;
}

/** Keputusan battle lawan CPU: menang 40 EXP, kalah 15 EXP (seri dikira kalah). Separuh jika lapar atau sedih. */
export function battleCpu(state: PetState, won: boolean, now: number): ActionResult {
  return act(state, now, (s) => {
    const fail = canBattle(s);
    if (fail) return { ok: false, fail };
    let base: number = won ? EXP_SOURCES.cpuWin.exp : EXP_SOURCES.cpuLose.exp;
    if (s.hunger === 0 || s.happy === 0) base /= 2;
    s.energy -= BATTLE_ENERGY;
    s.counters.battles++;
    if (won) s.counters.wins++;
    s.day.trained = true; // battle juga kira senaman harian
    return { ok: true, exp: gainExp(s, base) };
  });
}

/** Kejar-kejar (tag) dengan kawan: guna 10 tenaga. */
export const TAG_ENERGY = -EXP_SOURCES.tag.energy; // 10
export function canTag(s: PetState): ActionFail | null {
  if (s.asleep) return "tidur";
  if (s.energy < TAG_ENERGY) return "penat";
  return null;
}
/** Selepas kejar-kejar: semua pemain dapat EXP yang sama (menang atau kalah), tolak 10 tenaga. */
export function tagGame(state: PetState, now: number): ActionResult {
  return act(state, now, (s) => {
    const fail = canTag(s);
    if (fail) return { ok: false, fail };
    s.energy -= TAG_ENERGY;
    return { ok: true, exp: gainExp(s, EXP_SOURCES.tag.exp) };
  });
}

export function clean(state: PetState, now: number): ActionResult {
  return act(state, now, (s) => {
    if (s.asleep) return { ok: false, fail: "tidur" };
    if (s.poop === 0) return { ok: false, fail: "takPerlu" };
    s.poop = 0; s.calls.poop = null; s.timers.dirty = 0;
    return { ok: true };
  });
}

export function medicine(state: PetState, now: number): ActionResult {
  return act(state, now, (s) => {
    if (!s.sick) return { ok: false, fail: "takSakit" };
    s.sick = false; s.sickPoints = 0;
    return { ok: true };
  });
}

/** Tutup lampu semasa tidur = tenaga penuh. Buka lampu semasa pet tidur = ganggu tidur. */
export function toggleLights(state: PetState, now: number): ActionResult {
  return act(state, now, (s) => {
    if (s.asleep && !s.lightsOn) {
      s.counters.sleepDisturb++; s.weight += 1; s.sickPoints++;
      if (s.sickPoints >= SICK_THRESHOLD) s.sick = true;
    }
    s.lightsOn = !s.lightsOn;
    if (!s.lightsOn) s.calls.light = null;
    else if (s.asleep) s.calls.light = now;
    return { ok: true };
  });
}

/** Berapa lama pet kekal berjaga selepas dibangunkan. */
export const WAKE_MS = 2 * HOUR;
/** Tenaga hilang setiap kali dikejutkan. */
export const WAKE_ENERGY = 20;
/** Hutang tidur paling banyak (minit): pagi esok bangun lewat paling lama 4 jam. */
export const SLEEP_DEBT_MAX_MIN = 4 * 60;
/**
 * Bangunkan pet semasa tidur (main malam). Pet berjaga WAKE_MS, kemudian tidur semula.
 * Kos: tenaga -WAKE_ENERGY setiap kali dikejut, dan masa berjaga dalam waktu tidur jadi hutang tidur
 * (esok pagi bangun lewat). Bukan care mistake.
 */
export function wakeUp(state: PetState, now: number): ActionResult {
  return act(state, now, (s) => {
    if (!s.asleep) return { ok: false, fail: "takPerlu" };
    s.wokeUntil = now + WAKE_MS;
    s.asleep = false;
    s.lightsOn = true;
    s.calls.light = null;
    s.energy = Math.max(0, s.energy - WAKE_ENERGY);
    return { ok: true };
  });
}

/** Pet sedang "ganti tidur" (bangun lewat) selepas waktu tidur jadual: baki minit hutang, atau 0. */
export function sleepingInMin(s: PetState, now: number): number {
  return s.asleep && !sleepHourNow(s, now) ? s.sleepDebtMin ?? 0 : 0;
}

/** Baki masa berjaga selepas dibangunkan (0 jika tiada / sudah tamat / bukan waktu tidur). */
export function wokeLeftMs(s: PetState, now: number): number {
  return s.wokeUntil && s.wokeUntil > now && isSleepHour(localHour(now, s.tzOffsetMin), CARE[s.egg].sleep) ? s.wokeUntil - now : 0;
}

/** Tukar zon masa (contoh pemain melancong). Waktu tidur ikut zon masa pemain. */
export function setTimezone(state: PetState, tzOffsetMin: number): PetState {
  return state.tzOffsetMin === tzOffsetMin ? state : { ...state, tzOffsetMin };
}

// ---------- Mod Taska ----------
export function inDaycare(s: PetState): boolean {
  return !!s.daycare && s.daycare.since !== null;
}
/** Baki masa taska untuk hari tempatan `now`. */
export function daycareLeftMs(s: PetState, now: number): number {
  const dc = s.daycare;
  if (!dc || dc.key !== dayKey(now, s.tzOffsetMin)) return DAYCARE_MAX_MS;
  return Math.max(0, DAYCARE_MAX_MS - dc.usedMs);
}
/** Hantar ke taska. Call yang sedang berjalan dibatalkan (bukan mistake). */
export function sendToDaycare(state: PetState, now: number): ActionResult {
  let s = catchUp(state, now);
  if (s === state) s = structuredClone(state);
  if (inDaycare(s)) return { state, ok: false, fail: "taska" };
  if (s.asleep) return { state, ok: false, fail: "tidur" }; // waktu tidur memang sudah beku; jangan bazir masa taska
  if (daycareLeftMs(s, now) < TICK_MS) return { state, ok: false, fail: "taskaPenuh" };
  const key = dayKey(now, s.tzOffsetMin);
  const used = s.daycare && s.daycare.key === key ? s.daycare.usedMs : 0;
  s.daycare = { since: now, usedMs: used, key, autoReturnedAt: null };
  s.calls = { hunger: null, poop: null, light: null };
  s.updatedAt = now;
  return { state: s, ok: true };
}
/** Ambil balik dari taska. Masa berjalan semula dari sekarang. */
export function pickUpFromDaycare(state: PetState, now: number): ActionResult {
  let s = catchUp(state, now);
  if (s === state) s = structuredClone(state);
  if (!inDaycare(s)) return { state, ok: false, fail: "takPerlu" };
  s.daycare!.since = null;
  s.updatedAt = now;
  return { state: s, ok: true };
}

// ---------- Nama pet ----------
/** 2–12 aksara: huruf dan nombor, satu ruang antara perkataan. Sama dengan server/index.mjs. */
export const PET_NAME_RE = /^[A-Za-z0-9]( ?[A-Za-z0-9]){1,11}$/;
/** Nama untuk dipapar: nama pilihan pemain, atau nama spesies untuk save lama. */
export function petName(s: PetState): string {
  return s.nickname || creature(s.species).name;
}
