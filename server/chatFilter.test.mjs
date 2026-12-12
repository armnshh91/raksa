import { describe, expect, it } from "vitest";
import { allowChat, filterChat } from "./chatFilter.mjs";

const clean = (s) => filterChat(s).text;

describe("penapis chat: carutan", () => {
  it("English, BM dan BI ditapis", () => {
    expect(clean("what the fuck")).toBe("what the ***");
    expect(clean("kau ni babi la")).toBe("kau ni *** la");
    expect(clean("dasar goblok")).toBe("dasar ***");
  });
  it("ejaan leet, huruf berulang dan huruf dipisah", () => {
    expect(clean("f4ck")).not.toContain("f4ck");
    expect(clean("fuuuuck you")).toBe("*** you");
    expect(clean("b4b1 betul")).toBe("*** betul");
    expect(clean("b.a.b.i")).toBe("***");
    expect(clean("kontolnya")).toBe("***");
  });
  it("perkataan biasa tak tersekat", () => {
    for (const ok of ["Assalamualaikum semua", "kelas esok", "class at 3pm", "suka sangat", "jom battle!", "terima kasih", "selamat pagi"])
      expect(clean(ok)).toBe(ok);
  });
});

describe("penapis chat: maklumat peribadi", () => {
  it("nombor telefon", () => {
    expect(clean("call 012-345 6789 ok")).toBe("call *** ok");
    expect(clean("+60 12 345 6789")).toBe("***");
    expect(filterChat("0123456789").flags).toContain("phone");
  });
  it("link", () => {
    expect(clean("tengok www.example.com")).toBe("tengok ***");
    expect(clean("pergi https://x.co/abc")).toBe("pergi ***");
    expect(clean("google dot com")).toBe("***");
  });
  it("akaun media sosial", () => {
    expect(clean("follow ig aku ali_99")).toBe("follow ***");
    expect(clean("dm @ali_99")).toBe("dm ***");
    expect(clean("add tele: budak123")).toBe("add ***");
    for (const s of ["wasap aku 012-345 6789", "wa 0123456789", "whatsapp +60 12-345 6789"]) expect(clean(s)).not.toMatch(/\d{3,}/);
  });
  it("mesej kosong selepas ditapis ditanda", () => {
    expect(filterChat("www.spam.com").empty).toBe(true);
    expect(filterChat("   ").empty).toBe(true);
  });
  it("dipotong ikut panjang maksimum", () => {
    expect(filterChat("a".repeat(200), 80).text).toHaveLength(80);
  });
});

describe("had kadar chat", () => {
  it("20 seminit dan jarak minimum", () => {
    const times = [];
    expect(allowChat(times, 0)).toBe("ok");
    expect(allowChat(times, 100)).toBe("fast");
    for (let i = 1; i < 20; i++) expect(allowChat(times, i * 1000)).toBe("ok");
    expect(allowChat(times, 30_000)).toBe("rate");
    expect(allowChat(times, 61_000)).toBe("ok");
  });
});
