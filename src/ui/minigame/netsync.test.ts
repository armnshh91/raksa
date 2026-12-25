import { describe, expect, it } from "vitest";
import { createTag, NO_TAG_INPUT, stepTag } from "../../game/tag";
import { PREDICT_STEP_MS, Predictor, SnapBuffer } from "./netsync";

describe("SnapBuffer", () => {
  it("moves evenly when packets jitter and the server clock drifts", () => {
    const buf = new SnapBuffer();
    // Keadaan setiap 50ms (server 4% perlahan), ketibaan bergoyang 0–60ms; pemain lari 62px/s
    const pk = Array.from({ length: 200 }, (_, k) => ({ ms: k * 50, at: 40 + k * 52 + ((k * 37) % 61) }));
    let next = 0, prev: number | null = null, worst = 0, still = 0;
    for (let now = 0; now < 10_000; now += 16) {
      while (next < pk.length && pk[next].at <= now) { buf.push(pk[next].ms, [{ x: (pk[next].ms * 62) / 1000, y: 0 }], now); next++; }
      const p = buf.sample(0, now);
      if (p && prev !== null && now > 3000) { worst = Math.max(worst, p.x - prev); if (p.x === prev) still++; }
      prev = p?.x ?? null;
    }
    expect(worst).toBeLessThan(2); // sebingkai biasa ≈ 1px
    expect(still).toBe(0);
  });
});

describe("Predictor", () => {
  /** Lari & lompat dengan server 20 tick/s, RTT bergoyang. Pulangkan jumlah tarikan yang nampak. */
  function play(rtt: () => number, dir: (now: number) => "l" | "r" | "" = (now) => (now > 400 && now < 2400 ? "r" : "")) {
    const srv = createTag(2, () => 0.9), cli = createTag(2, () => 0.9);
    for (const s of [srv, cli]) { s.f[1].x = 390; s.f[1].freezeMs = 1e9; s.it = 1; s.f[0].x = 110; }
    const pred = new Predictor(), up: { at: number; j: boolean; d: string }[] = [], down: { at: number; x: number; y: number }[] = [];
    let held = "", edge = false, tug = 0, tick = 50, upAt = 0, downAt = 0;
    for (let now = 0; now < 4000; now += 16) {
      while (up.length && up[0].at <= now) { const m = up.shift()!; held = m.d; edge ||= m.j; }
      if (now >= tick) {
        tick += 50;
        for (let k = 0; k < 3; k++) stepTag(srv, [{ ...NO_TAG_INPUT, left: held === "l", right: held === "r", jump: edge && !k }, NO_TAG_INPUT], PREDICT_STEP_MS);
        edge = false;
        downAt = Math.max(downAt, now + rtt() / 2); down.push({ at: downAt, x: srv.f[0].x, y: srv.f[0].y });
      }
      const me = cli.f[0];
      while (down.length && down[0].at <= now) { const s = down.shift()!, y = me.y; pred.reconcile(now, 125, s.x, s.y, me); if (now > 300) tug += Math.abs(me.y - y); }
      const d = dir(now), jump = now % 800 < 16 && now > 400;
      upAt = Math.max(upAt, now + rtt() / 2); up.push({ at: upAt, j: jump, d });
      stepTag(cli, [{ ...NO_TAG_INPUT, left: d === "l", right: d === "r", jump }, NO_TAG_INPUT], 16);
      const dx = pred.step(16); me.x += dx; tug += Math.abs(dx);
      pred.record(now, me.x, me.y);
    }
    return { tug, gap: Math.abs(cli.f[0].x - srv.f[0].x) + Math.abs(cli.f[0].y - srv.f[0].y) };
  }

  it("does not tug when reversing direction and falling off platforms", () => {
    let k = 0;
    const r = play(() => 80 + ((k++ * 29) % 50), (now) => (Math.floor(now / 450) % 2 ? "l" : "r"));
    expect(r.tug).toBeLessThan(25); // 8 kali tukar arah dalam 4 saat
  });

  it("does not tug the player while running and jumping on a jittery link", () => {
    let k = 0;
    const r = play(() => 80 + ((k++ * 29) % 50));
    expect(r.tug).toBeLessThan(8);
    expect(r.gap).toBeLessThan(3);
  });

  it("still follows the server when positions really differ", () => {
    const p = new Predictor(), me = { x: 100, y: 0, vy: 0 };
    for (let t = 0; t <= 500; t += 16) p.record(t, 100, 0);
    p.reconcile(500, 100, 90, 0, me);
    for (let i = 0; i < 60; i++) me.x += p.step(16);
    expect(me.x).toBeCloseTo(90, 0);
    p.reconcile(500, 100, 300, 30, me);
    expect(me).toMatchObject({ x: expect.closeTo(300, 0), y: 30 });
  });
});
