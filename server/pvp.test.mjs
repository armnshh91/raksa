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

  it("game time keeps up with real time even when timers fire late", async () => {
    vi.useFakeTimers();
    const { pvp, mk, last } = setup();
    const a = mk("a"), b = mk("b");
    await pvp.create(a);
    await pvp.join(b, last(a, "pvp_room").code);
    vi.advanceTimersByTime(COUNTDOWN_MS);
    const real = globalThis.setTimeout; // pemasa yang sentiasa lewat 12ms (macam Windows / CPU sesak)
    globalThis.setTimeout = (fn, ms, ...r) => real(fn, ms + 12, ...r);
    try { vi.advanceTimersByTime(10_000); } finally { globalThis.setTimeout = real; }
    expect(last(a, "pvp_s").ms).toBeGreaterThan(9_850);
    expect(last(a, "pvp_s").ms).toBeLessThanOrEqual(10_010);
    pvp.forfeit(a); pvp.forfeit(b);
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

  it("2v2: lobby fills both teams, team switch, start with 4, teammates win together", async () => {
    vi.useFakeTimers();
    const { pvp, mk, last } = setup();
    const [a, b, c, d] = ["a", "b", "c", "d"].map((x) => mk(x));
    await pvp.create(a, "2v2");
    const code = last(a, "pvp_room").code;
    expect(last(a, "pvp_room").mode).toBe("2v2");
    await pvp.join(b, code);
    expect(last(a, "pvp_lobby").players.map((p) => p.team)).toEqual([0, 1]);
    pvp.team(b); // B ke pasukan A (masih ada ruang)
    expect(last(b, "pvp_lobby").players.map((p) => p.team)).toEqual([0, 0]);
    await pvp.join(c, code);
    expect(last(c, "pvp_lobby").players.map((p) => p.team)).toEqual([0, 0, 1]);
    pvp.team(c); // pasukan A dah penuh
    expect(last(c, "err").code).toBe("pvp_team_full");
    expect(last(a, "pvp_start")).toBeUndefined();
    await pvp.join(d, code);
    const st = last(d, "pvp_start");
    expect(st.mode).toBe("2v2");
    expect(st.fighters.map((f) => f.team)).toEqual([0, 0, 1, 1]);
    expect(st.me).toBe(3);
    const e = mk("e");
    await pvp.join(e, code);
    expect(last(e, "err").code).toBe("pvp_bad_code");
    vi.advanceTimersByTime(COUNTDOWN_MS + 60);
    expect(last(c, "pvp_s").f).toHaveLength(4);
    // C keluar: pet C K.O., battle diteruskan
    pvp.forfeit(c);
    expect(last(c, "pvp_end")).toMatchObject({ koBy: "forfeit", winner: 0 });
    vi.advanceTimersByTime(100);
    expect(last(a, "pvp_end")).toBeUndefined();
    // D pun keluar: pasukan A menang
    pvp.forfeit(d);
    vi.advanceTimersByTime(100);
    expect(last(a, "pvp_end")).toMatchObject({ winner: 0, koBy: "forfeit" });
    expect(last(b, "pvp_end")).toMatchObject({ winner: 0 });
    expect(pvp.roomOf(a)).toBeNull();
  });

  it("2v2 lobby: a member leaving frees the slot; host leaving closes the room for all", async () => {
    const { pvp, mk, last } = setup();
    const [a, b, c] = ["a", "b", "c"].map((x) => mk(x));
    await pvp.create(a, "2v2");
    const code = last(a, "pvp_room").code;
    await pvp.join(b, code);
    pvp.cancel(b);
    expect(last(b, "pvp_cancelled").by).toBe("me");
    expect(last(a, "pvp_lobby").players).toHaveLength(1);
    await pvp.join(c, code);
    pvp.cancel(a);
    expect(last(c, "pvp_cancelled").by).toBe("host");
    expect(pvp.roomOf(c)).toBeNull();
  });
});

describe("Kejar-kejar (tag)", () => {
  it("lobi 2–4 pemain; tuan rumah mula; 60 saat; yang pegang tanda kalah", async () => {
    vi.useFakeTimers();
    const { pvp, mk, last } = setup();
    const a = mk("a"), b = mk("b"), c = mk("c");
    await pvp.create(a, "tag");
    const code = last(a, "pvp_room").code;
    expect(last(a, "pvp_room").mode).toBe("tag");
    pvp.go(a);
    expect(last(a, "err").code).toBe("pvp_need2"); // seorang sahaja
    await pvp.join(b, code);
    await pvp.join(c, code);
    expect(last(a, "pvp_lobby").players).toHaveLength(3);
    pvp.go(b); // bukan tuan rumah: diabaikan
    expect(last(b, "pvp_start")).toBeUndefined();
    pvp.go(a);
    const st = last(c, "pvp_start");
    expect(st.mode).toBe("tag");
    expect(st.fighters).toHaveLength(3);
    vi.advanceTimersByTime(COUNTDOWN_MS + 60_000 + 200);
    const end = last(a, "pvp_end");
    expect(end.mode).toBe("tag");
    expect(end.loser).toBeGreaterThanOrEqual(0);
    expect(last(c, "pvp_end").loser).toBe(end.loser);
    expect(pvp.roomOf(a)).toBeNull();
  });

  it("keluar semasa main: yang keluar kalah, yang lain teruskan; tinggal seorang = tamat", async () => {
    vi.useFakeTimers();
    const { pvp, mk, last } = setup();
    const a = mk("a"), b = mk("b"), c = mk("c");
    await pvp.create(a, "tag");
    const code = last(a, "pvp_room").code;
    await pvp.join(b, code); await pvp.join(c, code);
    pvp.go(a);
    vi.advanceTimersByTime(COUNTDOWN_MS + 500);
    pvp.forfeit(b);
    expect(last(b, "pvp_end").you).toBe("left");
    vi.advanceTimersByTime(500);
    expect(last(a, "pvp_end")).toBeUndefined(); // masih main (a & c)
    pvp.forfeit(c);
    vi.advanceTimersByTime(100);
    expect(last(a, "pvp_end").loser).toBe(2);
  });
});

