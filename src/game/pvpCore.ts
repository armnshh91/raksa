// Teras battle PvP untuk server (di-bundle oleh server/pvp.mjs dengan esbuild semasa server mula).
// Server jadi pengadil: kedua-dua pemain hantar butang, server jalankan stepBattle yang SAMA dengan battle CPU.
import { createBattle, stepBattle, ROUND_MS, type BattleInput, type BattleState, type FighterSpec } from "./battle";
import { creature } from "./pet";
import type { Archetype, Egg, Stage } from "./rules";

export { createBattle, stepBattle, ROUND_MS };
export type { BattleInput, BattleState, FighterSpec };

/** Spec petarung dari spesies & level (sama dengan battle CPU). */
export function specFor(id: string, level: number): FighterSpec {
  const c = creature(id);
  return { id: c.id, name: c.name, egg: c.egg as Egg, stage: c.stage as Stage, archetype: c.archetype as Archetype, level, base: c.base, superName: c.super,
    ...(c.attack === "range" ? { ranged: true } : {}) };
}

// Arena PvP (1v1 & 2v2, 3 tingkat)
export { createArena, stepArena, knockOut, ARENA_ROUND_MS } from "./arena";
export type { ArenaInput, ArenaState, Team, Mode } from "./arena";

// Kejar-kejar (tag), 2–4 pemain
export { createTag, stepTag, tagLeave, TAG_ROUND_MS } from "./tag";
export type { TagState, TagInput } from "./tag";
