import { describe, expect, it } from "vitest";
import { HEARTS, ICONS, heartSvg, iconSvg } from "./icons";

describe("ikon butang", () => {
  for (const [name, rows] of Object.entries(ICONS)) {
    it(`${name} ialah grid 12×12 dengan warna yang dikenali`, () => {
      expect(rows).toHaveLength(12);
      for (const r of rows) expect(r).toMatch(/^[.kwsyobgprn]{12}$/);
      expect(iconSvg(name as keyof typeof ICONS)).toContain("<rect");
    });
  }
});

describe("hati HUD", () => {
  it("grid 7×6 dengan warna yang dikenali", () => {
    for (const rows of [HEARTS.full, HEARTS.empty]) {
      expect(rows).toHaveLength(6);
      for (const r of rows) expect(r).toMatch(/^[.kwsr]{7}$/);
    }
    expect(heartSvg(true)).toContain("#E0453A");
  });
});
