import { describe, expect, it } from "vitest";
import cfg from "../data/battle.json";
import supersData from "../data/supers.json";
import { cpuInput, createBattle, NO_INPUT, stepBattle, type BattleInput, type BattleState, type FighterSpec, type Side } from "./battle";
import { CREATURES } from "./pet";
import type { Archetype, Egg, Stage } from "./rules";

/** Rawak berbenih (mulberry32) supaya ujian deterministik. */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const never = () => 0.999999; // tiada crit, tiada elak
const spec = (id: string, level?: number): FighterSpec => {
  const c = CREATURES.find((x) => x.id === id)!;
  const lv = level ?? ({ Bayi: 3, Kecil: 9, Remaja: 20, Dewasa: 33 } as Record<string, number>)[c.stage];
  return { id: c.id, name: c.name, egg: c.egg as Egg, stage: c.stage as Stage, archetype: c.archetype as Archetype, level: lv, base: c.base, superName: c.super };
};
const firstOf = (pred: (c: (typeof CREATURES)[number]) => boolean) => CREATURES.find(pred)!.id;
const meleeKecil = firstOf((c) => c.stage === "Kecil");
const rangedRemaja = firstOf((c) => c.stage === "Remaja" && c.archetype === "Penyerang");
const meleeRemaja = firstOf((c) => c.stage === "Remaja" && c.archetype === "Kebal");
const inp = (p: Partial<BattleInput>): BattleInput => ({ ...NO_INPUT, ...p });
const DT = 16;

/** Dekatkan dua petarung dalam jarak melee, kedua-duanya menghadap satu sama lain. */
function closeUp(s: BattleState) {
  s.f[0].x = 100; s.f[1].x = 100 + cfg.bodyWidth + 4;
  s.f[0].facing = 1; s.f[1].facing = -1;
}
function run(s: BattleState, ms: number, i0: Partial<BattleInput> = {}, i1: Partial<BattleInput> = {}, rng = never) {
  for (let t = 0; t < ms; t += DT) stepBattle(s, [inp(i0), inp(i1)], DT, rng);
}

describe("battle: pukulan & arah", () => {
  it("melee kena bila dekat dan menghadap lawan; HP berkurang", () => {
    const s = createBattle(spec(meleeKecil), spec(meleeKecil));
    closeUp(s);
    const hp = s.f[1].hp;
    stepBattle(s, [inp({ attack: true }), NO_INPUT], DT, never);
    expect(s.f[1].hp).toBeLessThan(hp);
    expect(s.events.some((e) => e.type === "hit" && e.by === 0)).toBe(true);
  });

  it("melee tak kena bila berpaling ke belakang (tumbukan angin)", () => {
    const s = createBattle(spec(meleeKecil), spec(meleeKecil));
    closeUp(s);
    s.f[0].facing = -1;
    const hp = s.f[1].hp;
    stepBattle(s, [inp({ attack: true }), NO_INPUT], DT, never);
    expect(s.f[1].hp).toBe(hp);
    expect(s.events.some((e) => e.type === "whiff")).toBe(true);
  });

  it("tekan kiri sekali = berpaling ke kiri", () => {
    const s = createBattle(spec(meleeKecil), spec(meleeKecil));
    expect(s.f[0].facing).toBe(1);
    stepBattle(s, [inp({ left: true }), NO_INPUT], DT, never);
    expect(s.f[0].facing).toBe(-1);
  });

  it("lompat tinggi elak pukulan darat", () => {
    const s = createBattle(spec(meleeKecil), spec(meleeKecil));
    closeUp(s);
    s.f[1].y = cfg.airDodgeHeight + 5; s.f[1].vy = 10;
    const hp = s.f[1].hp;
    stepBattle(s, [inp({ attack: true }), NO_INPUT], DT, never);
    expect(s.f[1].hp).toBe(hp);
  });

  it("badan tak boleh bertindih di tanah", () => {
    const s = createBattle(spec(meleeKecil), spec(meleeKecil));
    closeUp(s);
    run(s, 600, { right: true }, { left: true });
    expect(Math.abs(s.f[1].x - s.f[0].x)).toBeGreaterThanOrEqual(cfg.bodyWidth - 0.01);
  });
});

describe("battle: range, block, super", () => {
  it("watak range tembak peluru yang kena dari jauh", () => {
    const s = createBattle(spec(rangedRemaja), spec(meleeKecil));
    s.f[0].x = 60; s.f[1].x = 60 + 70;
    const hp = s.f[1].hp;
    stepBattle(s, [inp({ attack: true }), NO_INPUT], DT, never);
    expect(s.shots.length).toBe(1);
    run(s, 500);
    expect(s.shots.length).toBe(0);
    expect(s.f[1].hp).toBeLessThan(hp);
  });

  it("Tahan (menghadap penyerang) kurangkan damage", () => {
    const a = createBattle(spec(meleeKecil), spec(meleeRemaja));
    const b = createBattle(spec(meleeKecil), spec(meleeRemaja));
    closeUp(a); closeUp(b);
    stepBattle(b, [NO_INPUT, inp({ block: true })], DT, never); // b: lawan tahan dulu
    const hpA = a.f[1].hp, hpB = b.f[1].hp;
    stepBattle(a, [inp({ attack: true }), NO_INPUT], DT, never);
    stepBattle(b, [inp({ attack: true }), NO_INPUT], DT, never);
    expect(hpB - b.f[1].hp).toBeLessThan(hpA - a.f[1].hp);
    expect(b.events.some((e) => e.type === "block")).toBe(true);
  });

  it("Super hanya boleh bila meter penuh (5 pukulan kena), kemudian meter kosong", () => {
    const s = createBattle(spec(meleeKecil), spec(meleeKecil));
    closeUp(s);
    stepBattle(s, [inp({ super: true }), NO_INPUT], DT, never);
    expect(s.events.some((e) => e.type === "super")).toBe(false);
    for (let i = 0; i < supersData.meter.max; i++) {
      s.f[0].cd = 0; s.f[0].comboMs = 1e9; s.f[1].stunMs = 0;
      closeUp(s);
      stepBattle(s, [inp({ attack: true }), NO_INPUT], DT, never);
    }
    expect(s.f[0].meter).toBe(supersData.meter.max);
    const hp = s.f[1].hp;
    stepBattle(s, [inp({ super: true }), NO_INPUT], DT, never);
    expect(s.f[0].meter).toBe(0);
    run(s, cfg.superWindupMs + 50);
    expect(s.f[1].hp).toBeLessThan(hp);
  });

  it("Super penuh Dewasa beri kesan status (contoh Racun = dot)", () => {
    const racun = firstOf((c) => c.stage === "Dewasa" && c.super === "Racun");
    const s = createBattle(spec(racun), spec(meleeKecil));
    s.f[0].meter = supersData.meter.max;
    stepBattle(s, [inp({ super: true }), NO_INPUT], DT, never);
    run(s, cfg.superWindupMs + 20);
    expect(s.f[1].statuses.some((x) => x.kind === "dot")).toBe(true);
    const hp = s.f[1].hp;
    run(s, 1000);
    expect(s.f[1].hp).toBeLessThan(hp); // racun terus makan HP
  });
});

describe("battle: tamat", () => {
  it("K.O. bila HP habis", () => {
    const s = createBattle(spec(meleeKecil), spec(meleeKecil));
    s.f[1].hp = 1;
    closeUp(s);
    stepBattle(s, [inp({ attack: true }), NO_INPUT], DT, never);
    expect(s.over).toBe(true);
    expect(s.winner).toBe(0);
    expect(s.koBy).toBe("ko");
  });

  it("masa tamat: HP% lebih tinggi menang", () => {
    const s = createBattle(spec(meleeKecil), spec(meleeKecil));
    s.f[0].hp = s.f[0].hpMax * 0.4; s.f[1].hp = s.f[1].hpMax * 0.6;
    run(s, cfg.roundMs + 100);
    expect(s.over).toBe(true);
    expect(s.koBy).toBe("time");
    expect(s.winner).toBe(1);
  });

  it("CPU lawan CPU (cermin) sentiasa tamat, dan kedua-dua sisi boleh menang", () => {
    const wins: Record<string, number> = { 0: 0, 1: 0, draw: 0 };
    for (let seed = 1; seed <= 24; seed++) {
      const rng = seeded(seed);
      const s = createBattle(spec(meleeKecil), spec(meleeKecil));
      while (!s.over) {
        const i: [BattleInput, BattleInput] = [cpuInput(s, 0 as Side, 50, rng), cpuInput(s, 1 as Side, 50, rng)];
        stepBattle(s, i, 50, rng);
      }
      wins[String(s.winner)]++;
    }
    expect(wins[0]).toBeGreaterThan(3);
    expect(wins[1]).toBeGreaterThan(3);
  });
});
