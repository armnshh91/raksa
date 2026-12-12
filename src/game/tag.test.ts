import { describe, expect, it } from "vitest";
import { createTag, NO_TAG_INPUT, stepTag, tagCpuInput, tagLeave, TAG, TAG_ROUND_MS } from "./tag";

const rngOf = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

describe("kejar-kejar (tag)", () => {
  it("seorang jadi IT dan beku sekejap pada mula", () => {
    const s = createTag(4, () => 0.6);
    expect(s.it).toBe(2);
    expect(s.f[2].freezeMs).toBe(TAG.startFreezeMs);
    expect(s.tagged).toEqual([0, 0, 1, 0]);
  });

  it("sentuh = tanda berpindah, yang kena beku; tak boleh tag balik serta-merta", () => {
    const s = createTag(2, () => 0);
    s.f[0].freezeMs = 0; s.f[0].x = 100; s.f[1].x = 110;
    stepTag(s, [NO_TAG_INPUT, NO_TAG_INPUT], 50);
    expect(s.it).toBe(1);
    expect(s.f[1].freezeMs).toBeGreaterThan(0);
    stepTag(s, [NO_TAG_INPUT, NO_TAG_INPUT], 50);
    expect(s.it).toBe(1); // masih beku: tiada tag balik
    expect(s.events.filter((e) => e.type === "tag")).toHaveLength(1);
  });

  it("tak kena jika tingkat berbeza", () => {
    const s = createTag(2, () => 0);
    s.f[0].freezeMs = 0; s.f[0].x = 60; s.f[1].x = 62; s.f[1].y = 30;
    stepTag(s, [NO_TAG_INPUT, NO_TAG_INPUT], 50);
    expect(s.it).toBe(0);
  });

  it("masa tamat: pemegang tanda kalah", () => {
    const s = createTag(3, () => 0.4);
    while (!s.over) stepTag(s, [NO_TAG_INPUT, NO_TAG_INPUT, NO_TAG_INPUT], 50);
    expect(s.ms).toBeGreaterThanOrEqual(TAG_ROUND_MS);
    expect(s.loser).toBe(s.it);
  });

  it("IT keluar: tanda pindah; tinggal seorang = tamat", () => {
    const s = createTag(3, () => 0);
    tagLeave(s, 0, () => 0);
    expect(s.it).not.toBe(0);
    expect(s.over).toBe(false);
    tagLeave(s, s.it, () => 0);
    expect(s.over).toBe(true);
  });

  it("CPU lawan CPU: tanda bertukar beberapa kali dalam 60 saat", () => {
    const rng = rngOf(7);
    const s = createTag(4, rng);
    while (!s.over) stepTag(s, s.f.map((_, i) => tagCpuInput(s, i, 50, rng)), 50);
    expect(s.tagged.reduce((a, b) => a + b, 0)).toBeGreaterThan(3);
    expect(s.loser).not.toBeNull();
  });
});
