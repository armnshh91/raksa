// RAKSA: peraturan teras game. Angka di sini sudah diimbang dengan simulasi (tools/sim).
// Jangan ubah tanpa jalankan semula `npm run sim` dan pastikan kadar menang semua Dewasa kekal ~42–57%.
import eggs from "../data/eggs.json";
import archetypes from "../data/archetypes.json";
import supersData from "../data/supers.json";

export type Egg = "Leafy" | "Splash" | "Ember" | "Zap" | "Moonlit";
export type Stage = "Bayi" | "Kecil" | "Remaja" | "Dewasa";
export type Archetype = keyof typeof archetypes;
export interface Stats { hp: number; atk: number; def: number; spd: number }

// ---------- Level & tahap ----------
export const STAGE_RANGE: Record<Stage, [number, number]> = {
  Bayi: [1, 5], Kecil: [6, 19], Remaja: [20, 34], Dewasa: [35, 50],
};
export const EVOLVE_AT = [6, 20, 35] as const; // pemain pilih A atau B
export const MAX_LEVEL = 50;

export function stageForLevel(lv: number): Stage {
  if (lv < 6) return "Bayi"; if (lv < 20) return "Kecil"; if (lv < 35) return "Remaja"; return "Dewasa";
}
/**
 * EXP untuk naik dari `lv` ke `lv+1`. Makin tinggi tahap, makin curam:
 * Bayi 5×lv (cepat), Kecil 15×lv, Remaja 30×lv, Dewasa 40×lv.
 * Jumlah: Lv1→6 = 75, Lv6→20 = 2 625, Lv20→35 = 12 150, Lv35→50 = 25 200.
 */
export function expToNext(lv: number): number {
  if (lv >= MAX_LEVEL) return Infinity;
  return lv < 6 ? 5 * lv : lv < 20 ? 15 * lv : lv < 35 ? 30 * lv : 40 * lv;
}
/** Tempoh minimum dalam satu tahap sebelum boleh evolve ke tahap seterusnya (gaya V-Pet; tak boleh dikejar dengan grind). */
export const EVOLVE_MIN_STAGE_MS: Record<Stage, number> = {
  Bayi: 0,                      // Bayi → Kecil: bila EXP cukup
  Kecil: 24 * 3600_000,         // Kecil → Remaja: sekurang-kurangnya 1 hari sebagai Kecil
  Remaja: 3 * 24 * 3600_000,    // Remaja → Dewasa: sekurang-kurangnya 3 hari sebagai Remaja
  Dewasa: 0,
};
/** Stat dalam satu tahap naik dari x0.85 (level pertama) ke x1.00 (level terakhir). */
export function levelFactor(lv: number): number {
  const [a, b] = STAGE_RANGE[stageForLevel(lv)];
  return 0.85 + 0.15 * (lv - a) / (b - a);
}
/** `base` dalam creatures.json ialah stat pada level terakhir tahap itu (sudah termasuk bonus telur & pengganda tahap). */
export function statsAt(base: Stats, lv: number): Stats {
  const f = levelFactor(lv);
  return { hp: Math.round(base.hp * f), atk: Math.round(base.atk * f), def: Math.round(base.def * f), spd: Math.round(base.spd * f) };
}

// ---------- Tenaga & jagaan ----------
export const ENERGY_MAX = 100;
export const ENERGY_REGEN_PER_HOUR = 60; // semasa berjaga (+1 setiap minit)
export const EXP_SOURCES = {
  training: { exp: [10, 30], energy: -20 },
  cpuWin: { exp: 40, energy: -25 }, cpuLose: { exp: 15, energy: -25 },
  friendWin: { exp: 60, energy: -25 }, friendLose: { exp: 25, energy: -25 }, friendRewardedPerDay: 10,
  meal: { exp: 5, energy: 15 },
  tag: { exp: 10, energy: -10 }, // kejar-kejar: semua pemain dapat EXP sama (menang atau kalah)
  noMistakeDayBonus: 50,
} as const;
/** Setiap care mistake dalam 24 jam lepas: EXP -10%, paling rendah 50%. Tiada bentuk buruk; pet tak mati. */
export function careExpMultiplier(mistakesLast24h: number): number {
  return Math.max(0.5, 1 - 0.1 * mistakesLast24h);
}

// ---------- Battle ----------
export const K = 50;
export const ELEMENT_MULT = eggs.elementMultiplier; // 1.1
export function elementMultiplier(att: Egg, def: Egg): number {
  return (eggs.beats as Record<string, string>)[att] === def ? ELEMENT_MULT : 1;
}
export interface DamageInput {
  atk: number; def: number; attEgg: Egg; defEgg: Egg; attArch: Archetype; defArch: Archetype;
  attHpRatio: number; crit: boolean; superName?: keyof typeof supersData.supers; rand?: () => number;
}
/** Damage = ATK*50/(50+DEF) * rand(0.85–1.15) * elemen * crit - block */
export function damage(i: DamageInput): number {
  const r = i.rand ?? Math.random;
  let atk = i.atk, def = i.def;
  const a = archetypes[i.attArch] as { passive: string; value: number; threshold?: number };
  const d = archetypes[i.defArch] as { passive: string; value: number };
  if (a.passive === "pierce") def *= 1 - a.value;
  if (a.passive === "rage" && i.attHpRatio < (a.threshold ?? 0.35)) atk *= a.value;
  let x = atk * K / (K + def) * (0.85 + 0.3 * r()) * elementMultiplier(i.attEgg, i.defEgg);
  if (i.crit) x *= 1.5; // peluang crit: 10% asas, Seimbang 15%, Penyerang 30%; super Bayang sentiasa crit
  if (i.superName) {
    const s = supersData.supers[i.superName];
    x *= s.params.mult * ((supersData.archetypeFactor as Record<string, number>)[i.attArch] ?? 1);
  }
  if (d.passive === "block") x -= d.value;
  return Math.max(1, Math.round(x));
}

// ---------- Meter super ----------
export const SUPER_METER = supersData.meter; // +1 pukulan kena, +0.5 bila dipukul, penuh pada 5
