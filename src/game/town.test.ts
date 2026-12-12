import { describe, expect, it } from "vitest";
import { cameraX, NO_WALK, platforms, spawn, stepWalker, tierOf, TOWN, type WalkInput, type Walker } from "./town";

const plats = platforms();
const run = (w: Walker, input: Partial<WalkInput>, secs: number, t0 = 0) => {
  let now = t0;
  for (let i = 0; i < secs * 60; i++) { now += 1000 / 60; stepWalker(w, { ...NO_WALK, ...input }, 1 / 60, now, plats); input = { ...input, jump: false, down: false }; }
  return now;
};
const settle = (w: Walker, t0 = 0) => run(w, {}, 1.5, t0);

describe("bandar: platform", () => {
  it("jalan pepejal + balkoni/bumbung satu hala ikut bilangan tingkat", () => {
    expect(plats[0]).toMatchObject({ y: TOWN.groundY, solid: true, w: TOWN.width });
    const twoStorey = TOWN.buildings.filter((b) => b.storeys >= 2).length;
    expect(plats.filter((p) => p.y === TOWN.tier3Y)).toHaveLength(twoStorey);
    expect(plats.filter((p) => p.y === TOWN.tier2Y)).toHaveLength(TOWN.buildings.length);
    expect(plats.slice(1).every((p) => !p.solid)).toBe(true);
  });

  it("lompatan cukup tinggi untuk naik satu tingkat", () => {
    const { jumpV, gravity } = TOWN.physics;
    expect((jumpV * jumpV) / (2 * gravity)).toBeGreaterThan(TOWN.groundY - TOWN.tier2Y + 4);
  });
});

describe("bandar: pejalan", () => {
  it("berjalan dan berpaling", () => {
    const w = spawn();
    run(w, { left: true }, 0.5);
    expect(w.x).toBeLessThan(TOWN.spawnX);
    expect(w.face).toBe(-1);
    expect(w.grounded).toBe(true);
  });

  it("lompat dari jalan ke balkoni, kemudian ke bumbung", () => {
    const b = TOWN.buildings.find((x) => x.storeys >= 2)!;
    const w: Walker = { ...spawn(), x: b.x + b.w / 2 };
    const t = run(w, { jump: true }, 1.2);
    expect(w.y).toBe(TOWN.tier2Y);
    expect(tierOf(w.y)).toBe(2);
    run(w, { jump: true }, 1.2, t);
    expect(w.y).toBe(TOWN.tier3Y);
    expect(tierOf(w.y)).toBe(3);
  });

  it("tekan ↓ untuk turun dari balkoni; tak boleh turun dari jalan", () => {
    const b = TOWN.buildings[0];
    const w: Walker = { ...spawn(), x: b.x + 20, y: TOWN.tier2Y };
    let t = settle(w);
    expect(w.y).toBe(TOWN.tier2Y);
    t = run(w, { down: true }, 1.5, t);
    expect(w.y).toBe(TOWN.groundY);
    run(w, { down: true }, 1, t);
    expect(w.y).toBe(TOWN.groundY);
  });

  it("jatuh bila berjalan keluar dari tepi platform", () => {
    const b = TOWN.buildings[0];
    const w: Walker = { ...spawn(), x: b.x + 6, y: TOWN.tier2Y }; // kedai paling kiri: tiada balkoni di sebelah kiri
    run(w, { left: true }, 1);
    expect(w.y).toBe(TOWN.groundY);
  });

  it("tak keluar dunia", () => {
    const w: Walker = { ...spawn(), x: 8 };
    run(w, { left: true }, 2);
    expect(w.x).toBeGreaterThanOrEqual(TOWN.physics.bodyW / 2);
  });
});

describe("bandar: kamera", () => {
  it("ikut pemain, terkunci di tepi dunia", () => {
    expect(cameraX(10, 213)).toBe(0);
    expect(cameraX(TOWN.width, 213)).toBe(TOWN.width - 213);
    expect(cameraX(400, 213)).toBe(Math.round(400 - 213 / 2));
  });
});
