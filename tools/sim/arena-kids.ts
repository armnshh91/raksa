// Simulasi imbangan Kecil dalam arena: laluan A (serang jauh) lawan laluan B (melee), CPU lawan CPU.
// Jalankan: STAGE=Kecil|Remaja|Dewasa N=40 npx vite-node tools/sim/arena-kids.ts
import { arenaCpuInput, createArena, stepArena } from "../../src/game/arena";
import { specFor } from "../../src/game/pvpCore";
import { CREATURES } from "../../src/game/pet";

function mulberry(seed: number) { return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
import { specFor as sf } from "../../src/game/pvpCore";
import archetypes from "../../src/data/archetypes.json";
const isRanged = (id: string) => sf(id, 1).ranged ?? (archetypes as Record<string, { attack?: string }>)[sf(id, 1).archetype].attack === "range";
const STAGE = process.env.STAGE ?? "Kecil";
const kidsA = CREATURES.filter((c) => c.stage === STAGE && isRanged(c.id));
const kidsB = CREATURES.filter((c) => c.stage === STAGE && !isRanged(c.id));
const N = Number(process.env.N ?? 40);
for (const lv of ({ Kecil: [6, 12], Remaja: [13, 25], Dewasa: [26, 40] } as Record<string, number[]>)[STAGE]) {
  let winA = 0, winB = 0, draw = 0, ms = 0;
  let seed = 1;
  for (const a of kidsA) for (const b of kidsB) for (let n = 0; n < N; n++) {
    const rng = mulberry(seed++);
    const swap = n % 2 === 1; // tukar sisi supaya adil
    const specs = swap ? [specFor(b.id, lv), specFor(a.id, lv)] : [specFor(a.id, lv), specFor(b.id, lv)];
    const s = createArena(specs, [0, 1]);
    const dt = 50;
    while (!s.over) { s.events.length = 0; stepArena(s, [arenaCpuInput(s, 0, dt, rng), arenaCpuInput(s, 1, dt, rng)], dt, rng); }
    ms += s.ms;
    const aTeam = swap ? 1 : 0;
    if (s.winner === "draw") draw++; else if (s.winner === aTeam) winA++; else winB++;
  }
  const t = winA + winB + draw;
  console.log(`Lv${lv}: A(jauh) menang ${(100 * winA / t).toFixed(1)}%  B(melee) ${(100 * winB / t).toFixed(1)}%  seri ${(100 * draw / t).toFixed(1)}%  purata ${(ms / t / 1000).toFixed(1)}s  (${t} perlawanan)`);
}
