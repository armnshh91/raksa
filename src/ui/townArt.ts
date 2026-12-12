// Seni bandar (pixel art prosedural): langit + latar jauh (parallax) dan lapisan statik rumah kedai.
// Lapisan dilukis sekali ke kanvas luar skrin bagi setiap mod masa (siang/senja/malam), kemudian ditatal.
import { TOWN } from "../game/town";
import { ICONS, PAL, type IconName } from "./icons";

export type Mood = "day" | "dusk" | "night";
type G = CanvasRenderingContext2D;
const INK = "#1E1B16";

export function moodAt(hour: number): Mood {
  if (hour >= 7 && hour < 18) return "day";
  if ((hour >= 18 && hour < 20) || hour === 6) return "dusk";
  return "night";
}

const SKY: Record<Mood, [string, string]> = {
  day: ["#7FC8F0", "#DDF2FB"], dusk: ["#F08C6C", "#FAD6A5"], night: ["#141838", "#38306A"],
};
const FAR: Record<Mood, { hill: string; hill2: string; city: string; win: string }> = {
  day: { hill: "#9CCB8E", hill2: "#7DB87A", city: "#A9B8C9", win: "#C9D6E4" },
  dusk: { hill: "#B98A84", hill2: "#9C7275", city: "#A07C8C", win: "#F4C98A" },
  night: { hill: "#2B3060", hill2: "#232752", city: "#2E2B58", win: "#FFD84A" },
};
export const PARALLAX = 0.35;

function canvas(w: number, h: number): [HTMLCanvasElement, G] {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d")!;
  g.imageSmoothingEnabled = false;
  return [c, g];
}
const rect = (g: G, c: string, x: number, y: number, w: number, h: number) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
/** Rawak tetap (sama setiap kali) supaya lukisan tak berkelip. */
const rnd = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

/** Langit + bukit + bangunan jauh. Lebar cukup untuk parallax seluruh dunia. */
export function buildBackdrop(mood: Mood, viewW: number, H: number): HTMLCanvasElement {
  const W = Math.ceil((TOWN.width - viewW) * PARALLAX + viewW + 8);
  const [c, g] = canvas(W, H);
  const [top, bot] = SKY[mood];
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, top); grad.addColorStop(1, bot);
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  // Pita warna langit (rasa pixel, bukan kecerunan licin)
  for (let y = 0; y < H; y += 6) { g.fillStyle = `rgba(255,255,255,${0.025 * (y / 6 % 2)})`; g.fillRect(0, y, W, 3); }
  const f = FAR[mood];
  const base = H - (TOWN.height - TOWN.groundY) - 6;
  // Bangunan bandar jauh
  for (let x = 0, i = 0; x < W; i++) {
    const w = 12 + Math.floor(rnd(i) * 16), h = 18 + Math.floor(rnd(i + 50) * 34);
    rect(g, f.city, x, base - h, w, h);
    for (let wy = base - h + 3; wy < base - 4; wy += 5)
      for (let wx = x + 2; wx < x + w - 2; wx += 4) if (rnd(wx * 7 + wy) > (mood === "night" ? 0.55 : 0.7)) rect(g, f.win, wx, wy, 1, 2);
    x += w + 2 + Math.floor(rnd(i + 9) * 6);
  }
  // Menara dengan kubah (ciri bandar nusantara, generik)
  for (let x = 90; x < W; x += 260) {
    rect(g, f.city, x, base - 62, 8, 62);
    rect(g, f.city, x - 2, base - 66, 12, 4);
    g.fillStyle = f.city; g.beginPath(); g.arc(x + 4, base - 66, 6, Math.PI, 0); g.fill();
    rect(g, f.city, x + 3, base - 76, 2, 5);
  }
  // Bukit berlapis
  for (const [col, amp, off, yb] of [[f.hill, 10, 0, base - 8], [f.hill2, 7, 40, base]] as const) {
    g.fillStyle = col;
    for (let x = 0; x < W; x++) {
      const y = Math.round(yb - amp * (0.5 + 0.5 * Math.sin((x + off) / 37) * Math.cos((x + off) / 23)));
      g.fillRect(x, y, 1, H - y);
    }
  }
  if (mood === "night") for (let i = 0; i < W / 6; i++) { // bintang
    const x = Math.floor(rnd(i) * W), y = Math.floor(rnd(i + 999) * (base - 50));
    rect(g, i % 7 ? "#C9C2E8" : "#FFFFFF", x, y, 1, 1);
  }
  return c;
}

function drawIcon(g: G, name: IconName, x: number, y: number) {
  ICONS[name].forEach((row, j) => [...row].forEach((ch, i) => { if (ch !== ".") rect(g, PAL[ch], x + i, y + j, 1, 1); }));
}
const SIGN_ICON: Record<string, IconName> = {
  kopi: "snack", arena: "battle", kostum: "evolve", dex: "dex", makan: "feed", hotel: "lightOff",
};

function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (s: number) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * f)));
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

/** Lapisan statik: jalan, rumah kedai (dinding, kedai, papan tanda, balkoni, bumbung), plaza, lampu. */
export function buildStatic(mood: Mood): HTMLCanvasElement {
  const { width: W, height: H, groundY: GY, tier2Y: T2, tier3Y: T3 } = TOWN;
  const [c, g] = canvas(W, H);
  const night = mood === "night";
  const glass = night ? "#FFD84A" : mood === "dusk" ? "#F9C98B" : "#BFE3F5";
  const dim = night ? 0.62 : mood === "dusk" ? 0.85 : 1;

  // Pokok kelapa di plaza (di belakang)
  for (const tx of [326, 444]) {
    for (let y = GY - 1, i = 0; y > T3 + 4; y--, i++) rect(g, shade("#8B5E34", dim), tx + Math.round(Math.sin(i / 9) * 2), y, 3, 1);
    const top = T3 + 4, cx = tx + 1;
    for (const [dx, dy, len] of [[-1, 0, 14], [1, 0, 14], [-1, 1, 10], [1, 1, 10], [0, -1, 6]]) {
      for (let i = 0; i < len; i++) rect(g, shade(i % 3 ? "#3F9B47" : "#5BBF5A", dim), cx + dx * i, top + dy * i + Math.floor((i * i) / 30), 3, 2);
    }
  }

  // Rumah kedai
  for (const b of TOWN.buildings) {
    const wall = shade(b.color, dim), trim = shade(b.trim, dim), x = b.x, w = b.w;
    const top = b.storeys >= 2 ? T3 : T2;
    // Dinding + garis luar
    rect(g, INK, x - 1, top - 1, w + 2, GY - top + 1);
    rect(g, wall, x, top, w, GY - top);
    for (let yy = top + 2; yy < GY; yy += 4) for (let xx = x + ((yy / 4) % 2) * 3 + 1; xx < x + w - 1; xx += 7) rect(g, shade(b.color, dim * 0.93), xx, yy, 2, 1);

    // Tingkat atas: tingkap berpenutup + kerusi balkoni
    if (b.storeys >= 2) {
      const n = w >= 100 ? 3 : 2, ww = 12, gap = (w - n * ww) / (n + 1);
      for (let i = 0; i < n; i++) {
        const wx = Math.round(x + gap + i * (ww + gap)), wy = T3 + 9;
        rect(g, INK, wx - 1, wy - 1, ww + 2, 19);
        rect(g, glass, wx, wy, ww, 17);
        rect(g, INK, wx + ww / 2, wy, 1, 17); rect(g, INK, wx, wy + 7, ww, 1);
        if (!night) rect(g, "#FFFFFF", wx + 1, wy + 1, 2, 1);
        rect(g, trim, wx - 4, wy, 3, 17); rect(g, trim, wx + ww + 1, wy, 3, 17); // penutup tingkap
        for (let s = wy + 1; s < wy + 17; s += 2) { rect(g, shade(b.trim, dim * 0.75), wx - 4, s, 3, 1); rect(g, shade(b.trim, dim * 0.75), wx + ww + 1, s, 3, 1); }
      }
      // Pagar balkoni (di atas lantai tier2)
      rect(g, INK, x, T2 - 9, w, 1);
      rect(g, "#FAF7F0", x, T2 - 8, w, 1);
      for (let px = x + 1; px < x + w - 1; px += 4) rect(g, "#FAF7F0", px, T2 - 7, 1, 7);
      // Bumbung tier3: parapet + pedimen tengah
      slab(g, x - 2, T3, w + 4, trim);
      const cx = x + Math.floor(w / 2);
      for (let i = 0; i < 6; i++) rect(g, trim, cx - 10 + i * 2, T3 - 1 - i, 20 - i * 4, 1);
      rect(g, INK, cx - 1, T3 - 8, 2, 2);
      // Hiasan bumbung: tangki air / pasu bunga
      if (rnd(x) > 0.5) { rect(g, INK, x + 8, T3 - 8, 10, 8); rect(g, shade("#C9C2B4", dim), x + 9, T3 - 7, 8, 7); rect(g, INK, x + 9, T3 - 4, 8, 1); }
      else { rect(g, INK, x + w - 16, T3 - 5, 8, 5); rect(g, shade("#B35A22", dim), x + w - 15, T3 - 4, 6, 4); rect(g, shade("#5BBF5A", dim), x + w - 16, T3 - 9, 8, 4); }
    } else {
      // Bumbung kedai 1 tingkat: pedimen kecil
      const cx = x + Math.floor(w / 2);
      for (let i = 0; i < 5; i++) rect(g, trim, cx - 8 + i * 2, T2 - 1 - i, 16 - i * 4, 1);
    }

    // Lantai tier2 (balkoni / bumbung kedai 1 tingkat)
    slab(g, x - 2, T2, w + 4, trim);

    // Tingkat bawah: papan tanda, kanopi, pintu & tingkap kedai
    const cx = x + Math.floor(w / 2);
    rect(g, INK, cx - 13, T2 + 5, 26, 15);
    rect(g, "#F4E3BE", cx - 12, T2 + 6, 24, 13);
    drawIcon(g, SIGN_ICON[b.sign] ?? "dex", cx - 6, T2 + 6);
    const aw = T2 + 22;
    for (let ax = x; ax < x + w; ax++) {
      const stripe = Math.floor((ax - x) / 4) % 2 ? "#FAF7F0" : trim;
      rect(g, stripe, ax, aw, 1, 4);
      if ((ax - x) % 4 < 2) rect(g, stripe, ax, aw + 4, 1, 1);
    }
    rect(g, INK, x, aw - 1, w, 1);
    const fy = aw + 6; // hadapan kedai
    rect(g, INK, cx - 6, fy, 12, GY - fy); rect(g, shade("#6B4A2A", dim), cx - 5, fy + 1, 10, GY - fy - 1);
    rect(g, "#FFD84A", cx + 2, fy + 6, 1, 1);
    for (const side of [-1, 1]) {
      const wx = side < 0 ? x + 4 : cx + 9, ww = cx - 9 - (x + 4);
      if (ww < 6) continue;
      rect(g, INK, wx - 1, fy + 1, ww + 2, 9); rect(g, glass, wx, fy + 2, ww, 7);
      if (!night) rect(g, "#FFFFFF", wx + 1, fy + 3, 2, 1);
      rect(g, trim, wx - 1, fy + 10, ww + 2, 1);
    }
  }

  // Platform kayu terapung di plaza
  for (const f of TOWN.floating) plank(g, f.x, f.y, f.w, dim);

  // Air pancut plaza (tapak batu; air dilukis beranimasi)
  const fx = 384;
  rect(g, INK, fx - 21, GY - 7, 42, 7); rect(g, shade("#C9C2B4", dim), fx - 20, GY - 6, 40, 6);
  rect(g, shade("#8C8474", dim), fx - 20, GY - 2, 40, 2);
  rect(g, glassWater(mood), fx - 18, GY - 6, 36, 2);
  rect(g, INK, fx - 3, GY - 20, 6, 14); rect(g, shade("#E9E2D2", dim), fx - 2, GY - 19, 4, 13);
  rect(g, INK, fx - 8, GY - 22, 16, 3); rect(g, shade("#E9E2D2", dim), fx - 7, GY - 21, 14, 1);

  // Lampu jalan di lorong
  for (const lx of LAMPS) {
    rect(g, INK, lx - 1, GY - 26, 3, 26); rect(g, "#4A4A55", lx, GY - 25, 1, 25);
    rect(g, INK, lx - 3, GY - 31, 7, 6); rect(g, night ? "#FFE89A" : "#F4E3BE", lx - 2, GY - 30, 5, 4);
  }

  // Jalan: kaki lima, bendul, jalan tar bergaris
  rect(g, "#D9CBB0", 0, GY, W, 4);
  for (let x = 0; x < W; x += 8) rect(g, "#B8A88A", x, GY, 1, 4);
  rect(g, INK, 0, GY, W, 1);
  rect(g, "#8C8474", 0, GY + 4, W, 1);
  rect(g, shade("#5A5560", dim), 0, GY + 5, W, H - GY - 5);
  for (let x = 4; x < W; x += 14) rect(g, "#F4E3BE", x, GY + 8, 6, 1);
  return c;
}
export const LAMPS = [120, 208, 320, 448, 560, 648];

function slab(g: G, x: number, y: number, w: number, trim: string) {
  rect(g, INK, x, y - 1, w, 5);
  rect(g, trim, x + 1, y, w - 2, 3);
  rect(g, "rgba(255,255,255,0.35)", x + 1, y, w - 2, 1);
}
function plank(g: G, x: number, y: number, w: number, dim: number) {
  rect(g, INK, x - 1, y - 1, w + 2, 6);
  rect(g, shade("#A0703F", dim), x, y, w, 4);
  rect(g, shade("#C99A5E", dim), x, y, w, 1);
  for (let i = x + 3; i < x + w; i += 8) { rect(g, INK, i, y + 2, 1, 1); rect(g, shade("#6B4A2A", dim), i + 4, y + 1, 1, 3); }
  // kurungan sokongan kecil di bawah
  rect(g, INK, x + 2, y + 5, 2, 2); rect(g, INK, x + w - 4, y + 5, 2, 2);
}
/** Papan kayu (arena PvP), warna ikut mod masa. */
export function drawPlank(g: G, x: number, y: number, w: number, mood: Mood) {
  plank(g, x, y, w, mood === "night" ? 0.62 : mood === "dusk" ? 0.85 : 1);
}
const glassWater = (m: Mood) => (m === "night" ? "#3B6FA8" : "#6EC1F0");

/** Air pancut beranimasi (koordinat dunia; ox = -kamera). */
export function drawFountain(g: G, ox: number, oy: number, t: number, mood: Mood) {
  const fx = 384 + ox, top = TOWN.groundY - 23 + oy;
  const water = mood === "night" ? "#8FB8E8" : "#BFE9FF";
  for (let i = 0; i < 6; i++) {
    const ph = ((t / 700 + i / 6) % 1);
    const side = i % 2 ? 1 : -1;
    const x = fx + side * Math.round(ph * 9), y = top + Math.round(-6 * Math.sin(ph * Math.PI) + ph * 16);
    g.fillStyle = water; g.fillRect(x, y, 1, 2);
  }
  g.fillStyle = water; g.fillRect(fx, top - 3 - (Math.floor(t / 200) % 2), 1, 3);
}

/** Cahaya lampu jalan pada waktu malam/senja. */
export function drawLampGlow(g: G, ox: number, oy: number, mood: Mood) {
  if (mood === "day") return;
  for (const lx of LAMPS) {
    const x = lx + ox, y = TOWN.groundY - 28 + oy;
    for (const [r, a] of [[14, 0.08], [9, 0.1], [5, 0.14]] as const) {
      g.fillStyle = `rgba(255,216,74,${a})`;
      g.beginPath(); g.arc(x + 0.5, y, r, 0, Math.PI * 2); g.fill();
    }
  }
}
