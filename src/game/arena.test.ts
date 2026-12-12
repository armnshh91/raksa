import { describe, expect, it } from "vitest";
import { ARENA_W, arenaCpuInput, createArena, grounded, knockOut, NO_ARENA_INPUT, PLATS, stepArena, teamHp, type ArenaInput, type ArenaState } from "./arena";
import { specFor } from "./pvpCore";

const spec = (id = "bubbu", lv = 3) => specFor(id, lv);
const idle = (n: number): ArenaInput[] => Array.from({ length: n }, () => ({ ...NO_ARENA_INPUT }));
const run = (s: ArenaState, ms: number, inputs: (t: number) => ArenaInput[], rng = () => 0.5) => {
  for (let t = 0; t < ms && !s.over; t += 50) stepArena(s, inputs(t), 50, rng);
};

describe("arena", () => {
  it("2v2: dua pasukan bermula di sisi masing-masing, simetri", () => {
    const s = createArena([spec(), spec(), spec(), spec()], [0, 1, 0, 1]);
    expect(s.f.map((f) => f.team)).toEqual([0, 1, 0, 1]);
    expect(s.f[0].x).toBeLessThan(ARENA_W / 2);
    expect(s.f[1].x).toBeGreaterThan(ARENA_W / 2);
    expect(s.f[0].x).toBe(ARENA_W - s.f[1].x);
    expect(s.f[0].x).not.toBe(s.f[2].x);
  });

  it("papan simetri kiri-kanan (paparan pasukan kanan dicermin)", () => {
    const mirrored = PLATS.map((p) => `${ARENA_W - p.x - p.w}:${p.w}:${p.h}`).sort();
    expect(mirrored).toEqual(PLATS.map((p) => `${p.x}:${p.w}:${p.h}`).sort());
    expect(new Set(PLATS.map((p) => p.h)).size).toBe(2); // + tanah = 3 tingkat
  });

  it("lompat naik ke papan tengah, ↓ turun semula ke tanah", () => {
    const s = createArena([spec(), spec()], [0, 1]);
    const p = PLATS.find((q) => q.h > 0 && q.h < 50)!;
    s.f[0].x = p.x + p.w / 2;
    run(s, 50, () => [{ ...NO_ARENA_INPUT, jump: true }, NO_ARENA_INPUT]);
    run(s, 1500, () => idle(2));
    expect(s.f[0].y).toBe(p.h);
    expect(grounded(s.f[0])).toBe(true);
    run(s, 50, () => [{ ...NO_ARENA_INPUT, down: true }, NO_ARENA_INPUT]);
    run(s, 1500, () => idle(2));
    expect(s.f[0].y).toBe(0);
  });

  it("tak boleh terus lompat dari tanah ke papan atas", () => {
    const s = createArena([spec(), spec()], [0, 1]);
    const top = PLATS.reduce((a, b) => (b.h > a.h ? b : a));
    s.f[0].x = top.x + 2; // di bawah papan atas tapi bukan di bawah papan tengah
    const mids = PLATS.filter((q) => q.h < top.h);
    if (mids.some((q) => s.f[0].x > q.x - 7 && s.f[0].x < q.x + q.w + 7)) s.f[0].x = top.x + top.w - 2;
    run(s, 50, () => [{ ...NO_ARENA_INPUT, jump: true }, NO_ARENA_INPUT]);
    run(s, 1500, () => idle(2));
    expect(s.f[0].y).not.toBe(top.h);
  });

  it("pukulan kena musuh sahaja, bukan rakan sepasukan, dan hanya pada tingkat sama", () => {
    const s = createArena([spec(), spec(), spec()], [0, 0, 1]);
    s.f[0].x = 100; s.f[1].x = 112; s.f[2].x = 200; // rakan betul-betul di depan
    s.f[0].facing = 1;
    stepArena(s, [{ ...NO_ARENA_INPUT, attack: true }, NO_ARENA_INPUT, NO_ARENA_INPUT], 50, () => 0.5);
    expect(s.f[1].hp).toBe(s.f[1].hpMax);
    expect(s.events.some((e) => e.type === "whiff")).toBe(true);
    // musuh dekat tapi di tingkat lain
    s.events.length = 0; s.f[0].cd = 0;
    s.f[2].x = 112; s.f[2].y = 34; s.f[1].x = 60;
    stepArena(s, [{ ...NO_ARENA_INPUT, attack: true }, NO_ARENA_INPUT, NO_ARENA_INPUT], 50, () => 0.5);
    expect(s.f[2].hp).toBe(s.f[2].hpMax);
    // tingkat sama: kena
    s.f[2].y = 0; s.f[2].vy = 0; s.f[2].x = 112; s.f[0].cd = 0; s.f[0].x = 100;
    stepArena(s, [{ ...NO_ARENA_INPUT, attack: true }, NO_ARENA_INPUT, NO_ARENA_INPUT], 50, () => 0.5);
    expect(s.f[2].hp).toBeLessThan(s.f[2].hpMax);
  });

  it("pasukan menang bila semua musuh K.O.; seorang K.O. belum tamat", () => {
    const s = createArena([spec(), spec(), spec(), spec()], [0, 1, 0, 1]);
    knockOut(s, 1);
    stepArena(s, idle(4), 50, () => 0.5);
    expect(s.over).toBe(false);
    expect(s.events.some((e) => e.type === "ko" && e.by === 1)).toBe(true);
    knockOut(s, 3);
    stepArena(s, idle(4), 50, () => 0.5);
    expect(s.over).toBe(true);
    expect(s.winner).toBe(0);
    expect(s.koBy).toBe("ko");
  });

  it("masa tamat: purata HP% pasukan menentukan", () => {
    const s = createArena([spec(), spec(), spec(), spec()], [0, 1, 0, 1]);
    s.f[0].hp = s.f[0].hpMax * 0.5;
    run(s, 200_000, () => idle(4));
    expect(s.koBy).toBe("time");
    expect(teamHp(s, 0)).toBeLessThan(teamHp(s, 1));
    expect(s.winner).toBe(1);
  });

  it("fight penuh 2v2 berakhir (serang membuta tuli)", () => {
    const s = createArena([spec("bubbu", 5), spec(), spec(), spec()], [0, 1, 0, 1]);
    let r = 1;
    const rng = () => ((r = (r * 16807) % 2147483647) / 2147483647);
    run(s, 200_000, () => s.f.map((f) => ({ ...NO_ARENA_INPUT, attack: true, right: f.team === 0 && rng() < 0.7, left: f.team === 1 && rng() < 0.7, jump: rng() < 0.05 })), rng);
    expect(s.over).toBe(true);
    for (const f of s.f) expect(f.x).toBeGreaterThanOrEqual(0);
  });
});

describe("arena CPU", () => {
  it("CPU naik papan untuk kejar musuh di tingkat atas dan bertarung sampai tamat", () => {
    const s = createArena([specFor("sproutcuk", 4), specFor("bubbu", 4)], [0, 1]);
    const top = PLATS.reduce((a, b) => (b.h > a.h ? b : a));
    // musuh (diam) di papan atas
    s.f[0].x = top.x + top.w / 2; s.f[0].y = top.h;
    let r = 7;
    const rng = () => ((r = (r * 16807) % 2147483647) / 2147483647);
    let reached = false;
    for (let t = 0; t < 60_000 && !s.over; t += 50) {
      stepArena(s, [NO_ARENA_INPUT, arenaCpuInput(s, 1, 50, rng)], 50, rng);
      if (s.f[1].y === top.h) reached = true;
    }
    expect(reached).toBe(true);
    expect(s.f[0].hp).toBeLessThan(s.f[0].hpMax);
  });
});

describe("serangan jauh Kecil", () => {
  it("Kecil laluan A serang jauh, laluan B melee", async () => {
    const { CREATURES } = await import("./pet");
    for (const c of CREATURES.filter((x) => x.stage === "Kecil")) {
      const st = createArena([specFor(c.id, 6), specFor(c.id, 6)], [0, 1]);
      expect(st.f[0].ranged).toBe(c.path === "A");
    }
  });
});
