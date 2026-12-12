import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { COUNTDOWN_MS, createPvp, loadCore } from "./pvp.mjs";

let core;
beforeAll(async () => { core = await loadCore(); }, 30_000);
afterEach(() => vi.useRealTimers());

function setup() {
  const inbox = new Map();
  const mk = (id, uid = id) => { const p = { id, uid, username: id, ws: { readyState: 1 } }; inbox.set(p, []); return p; };
  const pvp = createPvp({
    core, send: (p, m) => inbox.get(p).push(m),
    petOf: async (p) => ({ name: `pet_${p.id}`, species: "bubbu", level: 3 }),
  });
  const last = (p, t) => inbox.get(p).filter((m) => m.t === t).at(-1);
  return { pvp, mk, last, inbox };
}

describe("PvP rooms", () => {
  it("create gives a 4-digit code; wrong code and own room are refused", async () => {
    const { pvp, mk, last } = setup();
    const a = mk("a"), b = mk("b");
    await pvp.create(a);
    const code = last(a, "pvp_room").code;
    expect(code).toMatch(/^\d{4}$/);
    await pvp.join(a, code);
    expect(last(a, "err").code).toBe("pvp_busy");
    await pvp.join(b, code === "0000" ? "0001" : "0000");
    expect(last(b, "err").code).toBe("pvp_bad_code");
    const a2 = mk("a2", "a"); // akaun sama, sambungan lain
    await pvp.join(a2, code);
    expect(last(a2, "err").code).toBe("pvp_self");
  });

  it("join → countdown → server-run fight that ends with a winner", async () => {
    vi.useFakeTimers();
    const { pvp, mk, last } = setup();
    const a = mk("a"), b = mk("b");
    await pvp.create(a);
    await pvp.join(b, last(a, "pvp_room").code);
    expect(last(a, "pvp_start").side).toBe(0);
    expect(last(b, "pvp_start").side).toBe(1);
    expect(last(b, "pvp_start").fighters[0].name).toBe("pet_a");
    vi.advanceTimersByTime(COUNTDOWN_MS - 10);
    expect(last(a, "pvp_s")).toBeUndefined(); // belum mula semasa 3-2-1
    vi.advanceTimersByTime(60);
    expect(last(a, "pvp_s")).toBeDefined();
    // A asak & serang, B diam: A patut menang.
    for (let i = 0; i < 4000 && !last(a, "pvp_end"); i++) {
      pvp.input(a, { r: true, a: i % 2 === 0 });
      vi.advanceTimersByTime(50);
    }
    expect(last(a, "pvp_end").winner).toBe(0);
    expect(last(b, "pvp_end").winner).toBe(0);
    expect(pvp.roomOf(a)).toBeNull();
  });

  it("leaving mid-fight is a forfeit; leaving a waiting room just closes it", async () => {
    const { pvp, mk, last } = setup();
    const a = mk("a"), b = mk("b"), c = mk("c");
    await pvp.create(a);
    await pvp.join(b, last(a, "pvp_room").code);
    pvp.forfeit(b);
    expect(last(a, "pvp_end")).toMatchObject({ winner: 0, koBy: "forfeit" });
    await pvp.create(c);
    const code = last(c, "pvp_room").code;
    pvp.forfeit(c);
    await pvp.join(a, code);
    expect(last(a, "err").code).toBe("pvp_bad_code");
  });

  it("limits code guessing", async () => {
    const { pvp, mk, last } = setup();
    const b = mk("b");
    for (let i = 0; i < 7; i++) await pvp.join(b, "9999");
    expect(last(b, "err").code).toBe("pvp_slow");
  });
});
