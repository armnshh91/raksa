// Latar rumah: pemandangan kampung pixel art. Dilukis dalam piksel logik pada resolusi ~120 lebar
// (lebih halus daripada sprite pet, yang dilukis 2×). Kanvas dibesarkan oleh CSS dengan gandaan integer.
// Waktu (siang / senja / malam) ikut jam tempatan pet; pelita menyala ikut butang Lampu.

export type Phase = "day" | "dusk" | "night";
export function phaseOf(hour: number): Phase {
  if (hour >= 7 && hour < 17) return "day";
  if (hour === 6 || (hour >= 17 && hour < 19)) return "dusk";
  return "night";
}

/** Lebar sasaran dunia dalam piksel seni. */
export const SCENE_W = 120;
/** Skala sprite pet dalam dunia (piksel sprite = 2×2 piksel latar). */
export const PET_SCALE = 2;

interface Palette {
  sky: string[]; // 6 jalur, atas → ufuk
  mountain: string; mountainLight: string; mist: string; hillMid: string; hillNear: string; treeSil: string; treeSilLight: string;
  grassTop: string; grass: string; grassMid: string; grassDark: string; blade: string;
  dirtLight: string; dirt: string; dirtDark: string; pebble: string;
  trunkLight: string; trunk: string; trunkDark: string;
  leafLight: string; leaf: string; leafDark: string;
  cloud: string; cloudShade: string;
  roof: string; roofDark: string; wall: string; wallDark: string; window: string;
}
const PAL: Record<Phase, Palette> = {
  day: {
    sky: ["#4FAEE8", "#62B9EE", "#78C4F1", "#90CFF3", "#A9DAF5", "#C6E7F7"],
    mountain: "#9CC3D8", mountainLight: "#B4D4E4", mist: "#DCEFF6", hillMid: "#8CCB86", hillNear: "#6BB766",
    treeSil: "#58A657", treeSilLight: "#6FBF66",
    grassTop: "#B8E592", grass: "#88CD6E", grassMid: "#76C061", grassDark: "#63AE53", blade: "#A8DC86",
    dirtLight: "#F2DDAE", dirt: "#E3C58E", dirtDark: "#C7A26C", pebble: "#B5AA97",
    trunkLight: "#C8955F", trunk: "#A3733F", trunkDark: "#7A5230",
    leafLight: "#86D163", leaf: "#52AA4C", leafDark: "#378238",
    cloud: "#FFFFFF", cloudShade: "#D6EAF6",
    roof: "#9A5A34", roofDark: "#764025", wall: "#DDB57E", wallDark: "#B88C58", window: "#5A4636",
  },
  dusk: {
    sky: ["#4E4794", "#7558A4", "#AE649F", "#E07673", "#FF9A4E", "#FFC46A"],
    mountain: "#7E6596", mountainLight: "#9A78A2", mist: "#E3A08E", hillMid: "#6B7676", hillNear: "#55685A",
    treeSil: "#44584A", treeSilLight: "#566C58",
    grassTop: "#A6BC76", grass: "#749A5B", grassMid: "#648C50", grassDark: "#547B44", blade: "#8DAE68",
    dirtLight: "#E0B88E", dirt: "#C9A07A", dirtDark: "#A27B5C", pebble: "#9C8A84",
    trunkLight: "#A06E4A", trunk: "#7C5238", trunkDark: "#5A3A2A",
    leafLight: "#74A45A", leaf: "#477C46", leafDark: "#305A36",
    cloud: "#FFD7AE", cloudShade: "#E99B8D",
    roof: "#7A4430", roofDark: "#5A3222", wall: "#BB8F6A", wallDark: "#8F6A50", window: "#FFC46A",
  },
  night: {
    sky: ["#0C0A22", "#110F2C", "#161536", "#1C1B40", "#23234C", "#2B2C58"],
    mountain: "#272D50", mountainLight: "#30375C", mist: "#363F68", hillMid: "#21334A", hillNear: "#1B2C3D",
    treeSil: "#162533", treeSilLight: "#1E3040",
    grassTop: "#3F7154", grass: "#2F5944", grassMid: "#284E3B", grassDark: "#214332", blade: "#38664D",
    dirtLight: "#615978", dirt: "#504863", dirtDark: "#3C3550", pebble: "#6E6886",
    trunkLight: "#5E4A48", trunk: "#483A3A", trunkDark: "#30262A",
    leafLight: "#356349", leaf: "#264D3B", leafDark: "#1A372B",
    cloud: "#3A3B69", cloudShade: "#2D2E57",
    roof: "#3A2A30", roofDark: "#291D23", wall: "#4C4252", wallDark: "#3A3242", window: "#FFD84A",
  },
};

/** Nombor rawak tetap ikut indeks (bintang, rumput, batu tak bergerak antara frame). */
const hash = (i: number) => {
  let x = (i * 374761393) ^ 0x5bd1e995;
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
};

type G = CanvasRenderingContext2D;
function rect(g: G, c: string, x: number, y: number, w = 1, h = 1) {
  g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), w, h);
}
/** Bulatan piksel (baris demi baris, tiada anti-alias). */
function discRows(cx: number, cy: number, r: number, f: (x: number, y: number, w: number) => void) {
  for (let dy = -r; dy <= r; dy++) {
    const w = Math.round(Math.sqrt(r * r - dy * dy + r * 0.8));
    f(cx - w, cy + dy, 2 * w + 1);
  }
}
function disc(g: G, c: string, cx: number, cy: number, r: number) {
  g.fillStyle = c;
  discRows(Math.round(cx), Math.round(cy), r, (x, y, w) => g.fillRect(x, y, w, 1));
}
function ellipse(g: G, c: string, cx: number, cy: number, rx: number, ry: number) {
  g.fillStyle = c;
  for (let dy = -ry; dy <= ry; dy++) {
    const w = Math.round(rx * Math.sqrt(Math.max(0, 1 - (dy * dy) / ((ry + 0.5) * (ry + 0.5)))));
    g.fillRect(cx - w, cy + dy, 2 * w + 1, 1);
  }
}
/** Baris dither papan dam. */
function ditherRow(g: G, c: string, y: number, W: number, phase = 0) {
  g.fillStyle = c;
  for (let x = (y + phase) & 1; x < W; x += 2) g.fillRect(x, y, 1, 1);
}
/** Lukis grid aksara; `map` beri warna setiap aksara ("." = lutsinar). */
function grid(g: G, rows: string[], x: number, y: number, map: Record<string, string>) {
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const c = map[row[i]];
      if (c) rect(g, c, x + i, y + j);
    }
  });
}

export interface SceneOpts { W: number; H: number; t: number; hour: number; asleep: boolean; lightsOn: boolean }
export interface SceneLayout { groundY: number; feetY: number; centerX: number }

export function sceneLayout(W: number, H: number): SceneLayout {
  return { groundY: Math.round(H * 0.62), feetY: Math.round(H * 0.78), centerX: Math.round(W / 2) };
}

// Ketinggian bukit pada setiap x.
const mountainY = (x: number, gy: number) => gy - (30 + Math.round(12 * Math.abs(Math.sin(x / 22 + 0.6)) + 3 * Math.sin(x / 6.2)));
const hillMidY = (x: number, gy: number) => gy - (14 + Math.round(6 * Math.sin(x / 16 + 1.2) + 2 * Math.sin(x / 6.6)));
const hillNearY = (x: number, gy: number) => gy - (5 + Math.round(4 * Math.sin(x / 13 + 2.5)));

/** Lukis seluruh latar. Pulangkan susun atur supaya pet & najis diletak di tempat betul. */
export function drawScene(g: G, o: SceneOpts): SceneLayout {
  const { W, H, t } = o;
  const phase = phaseOf(o.hour);
  const p = PAL[phase];
  const L = sceneLayout(W, H);
  const { groundY: gy, feetY, centerX } = L;
  const night = phase === "night";

  drawSkyLayers(g, p, phase, W, gy, t, 0);
  drawHillLayers(g, p, phase, W, gy, 0, true);

  // --- Tanah ---
  const gh = H - gy;
  const midY = gy + Math.round(gh * 0.42), darkY = gy + Math.round(gh * 0.74);
  rect(g, p.grass, 0, gy, W, gh);
  rect(g, p.grassMid, 0, midY, W, gh); ditherRow(g, p.grassMid, midY - 1, W); ditherRow(g, p.grassMid, midY - 2, W, 1);
  rect(g, p.grassDark, 0, darkY, W, gh); ditherRow(g, p.grassDark, darkY - 1, W); ditherRow(g, p.grassDark, darkY - 2, W, 1);
  rect(g, p.grassTop, 0, gy, W, 2);
  for (let x = 0; x < W; x++) { // hujung rumput tidak sekata di ufuk
    const hgt = hash(x + 1234) > 0.6 ? 2 : hash(x + 77) > 0.5 ? 1 : 0;
    if (hgt) rect(g, p.grassTop, x, gy - hgt, 1, hgt);
  }
  // Rumpun rumput 3 helai
  for (let i = 0; i < Math.floor(W * 0.55); i++) {
    const x = Math.floor(hash(i + 300) * W);
    const y = gy + 6 + Math.floor(hash(i + 600) * (gh - 8));
    if (Math.abs(x - centerX) < 34 && Math.abs(y - feetY) < 9) continue;
    const c = y > darkY ? p.grassMid : y > midY ? p.grass : p.blade;
    rect(g, c, x, y - 2, 1, 3); rect(g, c, x - 1, y - 1, 1, 2); rect(g, c, x + 1, y - 1, 1, 2); rect(g, c, x + 2, y - 2);
  }
  if (phase === "day") { // bunga kecil (4 kelopak)
    const petals = ["#FFFFFF", "#FFD84A", "#FF8F80", "#C9A8FF"];
    for (let i = 0; i < 14; i++) {
      const x = Math.floor(hash(i + 900) * W), y = gy + 8 + Math.floor(hash(i + 950) * (gh - 14));
      if (Math.abs(x - centerX) < 36 && Math.abs(y - feetY) < 11) continue;
      const c = petals[i % 4];
      rect(g, p.leafDark, x, y + 2, 1, 2);
      rect(g, c, x - 1, y); rect(g, c, x + 1, y); rect(g, c, x, y - 1); rect(g, c, x, y + 1);
      rect(g, "#FFB13D", x, y);
    }
  }

  // --- Laman tanah tempat pet berdiri ---
  ellipse(g, p.dirtDark, centerX, feetY + 2, 33, 8);
  ellipse(g, p.dirt, centerX, feetY + 1, 31, 6);
  ellipse(g, p.dirtLight, centerX - 4, feetY - 1, 20, 2);
  for (let i = 0; i < 7; i++) {
    const x = centerX - 26 + Math.floor(hash(i + 70) * 52), y = feetY + 2 + Math.floor(hash(i + 80) * 4);
    rect(g, p.pebble, x, y, 2, 1); rect(g, p.dirtDark, x, y + 1, 2, 1);
  }

  // --- Semak, pokok kelapa, pelita ---
  drawBush(g, p, 10, gy + 6, 9);
  drawCoconutTree(g, p, 14, gy + 12, Math.round(H * 0.24), t);
  drawBush(g, p, W - 10, gy + 8, 8);
  drawLamp(g, p, phase, W - 25, gy + 16, o.lightsOn, t);

  // --- Kelip-kelip (malam) ---
  if (night) {
    for (let i = 0; i < 10; i++) {
      const x = Math.round(hash(i + 500) * W + Math.sin(t / 1400 + i) * 8);
      const y = Math.round(gy - 10 + hash(i + 510) * 50 + Math.cos(t / 1900 + i * 2) * 5);
      if ((Math.floor(t / 280) + i * 3) % 9 > 5) continue;
      g.globalAlpha = 0.18; disc(g, "#D8F27A", x, y, 3);
      g.globalAlpha = 0.45; rect(g, "#D8F27A", x - 1, y, 3, 1); rect(g, "#D8F27A", x, y - 1, 1, 3);
      g.globalAlpha = 1; rect(g, "#F6FFC2", x, y);
    }
  }
  return L;
}


// ---------- Lapisan dikongsi (rumah & larian). `scroll` = anjakan parallax dalam piksel seni ----------
function drawSkyLayers(g: G, p: Palette, phase: Phase, W: number, gy: number, t: number, scroll: number) {
  const night = phase === "night";
  // --- Langit: 6 jalur, sempadan 2 baris dither ---
  const band = gy / p.sky.length;
  p.sky.forEach((c, i) => rect(g, c, 0, Math.floor(i * band), W, Math.ceil(band) + 1));
  for (let i = 1; i < p.sky.length; i++) {
    const y = Math.floor(i * band);
    ditherRow(g, p.sky[i - 1], y, W);
    ditherRow(g, p.sky[i], y - 1, W, 1);
  }

  // --- Bintang ---
  if (phase !== "day") {
    const n = night ? 70 : 14;
    for (let i = 0; i < n; i++) {
      // Langit tinggi (potret): bintang dari y=40. Langit rendah (landskap): sebar dari atas.
      const tall = gy >= 110, top = tall ? 40 : 4, span = tall ? gy - 75 : Math.round(gy * 0.55);
      const x = Math.floor(hash(i) * W), y = top + Math.floor(hash(i + 99) * span * (night ? 1 : 0.35));
      const blink = (Math.floor(t / 650) + i * 7) % 13;
      if (blink === 0) continue;
      const c = i % 5 === 0 ? "#FFE9A8" : "#E6E4FF";
      rect(g, c, x, y);
      if (i % 9 === 0) { // bintang terang berkilau
        g.globalAlpha = blink > 6 ? 0.7 : 0.35;
        rect(g, c, x - 1, y); rect(g, c, x + 1, y); rect(g, c, x, y - 1); rect(g, c, x, y + 1);
        if (blink > 9) { rect(g, c, x - 2, y); rect(g, c, x + 2, y); rect(g, c, x, y - 2); rect(g, c, x, y + 2); }
        g.globalAlpha = 1;
      }
    }
  }

  // --- Awan ---
  const clouds: [number, number, number, number][] = [[0.0, 0.5, 1, 1], [0.45, 0.66, 0.7, 0.8], [0.75, 0.38, 0.5, 0.65]];
  for (const [off, fy, speed, size] of clouds) {
    const span = W + 60;
    const x = Math.floor(((((t / 1400) * speed + scroll * 0.05 + off * span) % span) + span) % span) - 40;
    drawCloud(g, p, x, Math.round(gy * fy), size);
  }

  // --- Matahari / bulan (di depan awan supaya tak tenggelam dalam langit rendah landskap) ---
  const sx = W - 28, sy = Math.round(gy * 0.4);
  if (phase === "day") drawSun(g, sx, sy);
  else if (phase === "dusk") drawSetSun(g, Math.round(W * 0.62), gy - 30);
  else drawMoon(g, sx, sy);



  // --- Burung terbang (siang & senja), sekali lalu setiap ~25 saat ---
  if (phase !== "night") {
    const cycle = 25_000, f = (t % cycle) / cycle;
    const bx = Math.round(-30 + f * (W + 60) * 2.2);
    if (bx < W + 20) {
      const flap = Math.floor(t / 220) % 2;
      const birdC = phase === "day" ? "#3A4A5C" : "#4A2E44";
      for (const [dx, dy] of [[0, 0], [-7, 4], [-12, -2]]) {
        const x = bx + dx, y = Math.round(gy * 0.3) + dy + Math.round(Math.sin(t / 500 + dx) * 1.5);
        if (flap) { rect(g, birdC, x - 2, y - 1); rect(g, birdC, x - 1, y); rect(g, birdC, x, y); rect(g, birdC, x + 1, y - 1); }
        else { rect(g, birdC, x - 2, y); rect(g, birdC, x - 1, y); rect(g, birdC, x, y); rect(g, birdC, x + 1, y); }
      }
    }
  }

}

function drawHillLayers(g: G, p: Palette, phase: Phase, W: number, gy: number, scroll: number, house: boolean) {
  // --- Gunung jauh (dengan sisi terang) + kabus ---
  const m = scroll * 0.08, hm = scroll * 0.2, hn = scroll * 0.4; // lapisan jauh bergerak lebih perlahan
  for (let x = 0; x < W; x++) {
    const y = mountainY(x + m, gy);
    rect(g, p.mountain, x, y, 1, gy - y);
    if (mountainY(x + m + 1, gy) > y) rect(g, p.mountainLight, x, y, 1, 3); // cerun terang
  }
  const mistY = gy - 26;
  rect(g, p.mist, 0, mistY + 2, W, 5);
  ditherRow(g, p.mist, mistY + 1, W); ditherRow(g, p.mist, mistY, W, 1);

  // --- Bukit tengah + rumah kampung ---
  for (let x = 0; x < W; x++) { const y = hillMidY(x + hm, gy); rect(g, p.hillMid, x, y, 1, gy - y); }
  if (house) drawHouse(g, p, Math.round(W * 0.56), gy, phase !== "day");

  // --- Bukit dekat dengan pokok-pokok rendang ---
  for (let x = 0; x < W; x++) { const y = hillNearY(x + hn, gy); rect(g, p.hillNear, x, y, 1, gy - y); }
  for (let i = Math.floor(hn / 11) - 1; i < Math.ceil((hn + W) / 11) + 1; i++) {
    const wx = i * 11 + Math.floor(hash(i + 40) * 6);
    const x = Math.round(wx - hn);
    const r = 4 + (((i % 3) + 3) % 3);
    const y = hillNearY(wx, gy) - 2;
    disc(g, p.treeSil, x, y, r);
    disc(g, p.treeSilLight, x - 1, y - 1, r - 2);
  }
}

// ---------- Objek langit ----------
function drawSun(g: G, x: number, y: number) {
  g.globalAlpha = 0.18; disc(g, "#FFF6C8", x, y, 15);
  g.globalAlpha = 0.3; disc(g, "#FFF6C8", x, y, 12);
  g.globalAlpha = 1;
  disc(g, "#FFC93C", x, y, 9);
  disc(g, "#FFE066", x - 1, y - 1, 8);
  disc(g, "#FFF3A6", x - 3, y - 3, 3);
}
function drawSetSun(g: G, x: number, y: number) {
  g.globalAlpha = 0.25; disc(g, "#FFE08A", x, y, 17);
  g.globalAlpha = 0.35; disc(g, "#FFD07A", x, y, 13);
  g.globalAlpha = 1;
  disc(g, "#FF7A35", x, y, 10);
  disc(g, "#FFA04E", x - 1, y - 1, 8);
  rect(g, "#FFC46A", x - 9, y + 3, 19, 1); // jalur awan nipis melintasi matahari
  rect(g, "#FFC46A", x - 7, y + 6, 15, 1);
}
/** Bulan sabit: cakera penuh dipotong cakera langit; bayang di sisi dalam & kawah kecil. */
let moonSprite: HTMLCanvasElement | null = null;
function drawMoon(g: G, x: number, y: number) {
  const r = 9;
  g.globalAlpha = 0.12; disc(g, "#C8C8FF", x, y, r + 7);
  g.globalAlpha = 0.2; disc(g, "#C8C8FF", x, y, r + 3);
  g.globalAlpha = 1;
  // Sabit dilukis sekali pada kanvas kecil: bulatan bulan, kemudian bulatan potong dipadam (destination-out),
  // jadi langit di belakang kekal betul walaupun bulan rentas beberapa jalur warna.
  if (!moonSprite) {
    const c = document.createElement("canvas");
    c.width = c.height = 2 * r + 1;
    const m = c.getContext("2d")!;
    const o = r; // tengah
    disc(m, "#F6F2DE", o, o, r);
    disc(m, "#D8D2B8", o + 6, o - 3, r - 1);   // tinggal 1px bayang di tepi dalam sabit
    rect(m, "#DCD6BE", o - 6, o + 1, 2, 2);    // kawah
    rect(m, "#DCD6BE", o - 3, o + 5, 2, 1);
    rect(m, "#DCD6BE", o - 5, o - 3, 1, 1);
    m.globalCompositeOperation = "destination-out";
    disc(m, "#000", o + 7, o - 4, r - 1);
    moonSprite = c;
  }
  g.drawImage(moonSprite, x - r, y - r);
  rect(g, "#FFFFFF", x - 7, y - 3, 1, 2);    // kilau tepi luar
}
function drawCloud(g: G, p: Palette, x: number, y: number, size: number) {
  const r = Math.max(3, Math.round(6 * size));
  ellipse(g, p.cloudShade, x + 2 * r + 2, y + r - 1, 2 * r + 2, 2);   // bawah berbayang
  disc(g, p.cloud, x + r, y + 1, r - 1);
  disc(g, p.cloud, x + 2 * r + 1, y - 2, r + 1);
  disc(g, p.cloud, x + 3 * r + 3, y + 1, r - 2);
  rect(g, p.cloud, x + 1, y + 2, 4 * r + 2, r - 3);
  rect(g, p.cloudShade, x + 2, y + r - 1, 4 * r, 1);
}

// ---------- Objek darat ----------
const HOUSE = [
  "......RRRRRRRR......",
  ".....RRRRRRRRRR.....",
  "....RRRRRRRRRRRR....",
  "...RrRRrRRrRRrRR....",
  "..RRRRRRRRRRRRRRRR..",
  ".rrrrrrrrrrrrrrrrrr.",
  "..wWWWWWWWWWWWWWWw..",
  "..wWnnWWWWddWWnnWw..",
  "..wWnnWWWWddWWnnWw..",
  "..wWWWWWWWddWWWWWw..",
  "..wwwwwwwwwwwwwwww..",
  "...s..s....s....s...",
  "...s..s....s....s...",
  "...s..s....s....s...",
];
/** Rumah kampung bertiang di bukit tengah. Tingkap menyala waktu senja & malam. */
function drawHouse(g: G, p: Palette, hx: number, gy: number, lit: boolean) {
  const base = Math.min(...[0, 5, 10, 15, 19].map((dx) => hillMidY(hx + dx, gy))) + 3;
  const top = base - HOUSE.length;
  if (lit) { g.globalAlpha = 0.2; disc(g, p.window, hx + 5, top + 8, 5); disc(g, p.window, hx + 15, top + 8, 5); g.globalAlpha = 1; }
  grid(g, HOUSE, hx, top, { R: p.roof, r: p.roofDark, W: p.wall, w: p.wallDark, d: p.roofDark, s: p.wallDark, n: p.window });
}

function drawBush(g: G, p: Palette, x: number, y: number, r: number) {
  disc(g, p.leafDark, x, y, r);
  disc(g, p.leaf, x - 2, y - 2, r - 2);
  disc(g, p.leaf, x + r - 2, y, r - 4);
  disc(g, p.leafLight, x - 4, y - 5, 2);
  rect(g, p.leafLight, x + r - 4, y - 3, 2, 1);
}

/** Pokok kelapa: batang bergelang melengkung, pelepah berbulu dengan anak daun berjuntai, buah kelapa. */
function drawCoconutTree(g: G, p: Palette, baseX: number, baseY: number, topY: number, t: number) {
  let tx = baseX, ty = topY;
  for (let y = baseY; y >= topY; y--) {
    const k = (baseY - y) / (baseY - topY);
    const x = baseX + Math.round(10 * Math.sin(k * 1.25));
    const w = k < 0.15 ? 6 : 5; // pangkal lebih lebar
    const ring = (baseY - y) % 4 === 0;
    rect(g, p.trunk, x, y, w, 1);
    rect(g, p.trunkLight, x, y, 2, 1);
    rect(g, p.trunkDark, x + w - 1, y, 1, 1);
    if (ring) rect(g, p.trunkDark, x + 1, y, w - 1, 1);
    tx = x + Math.floor(w / 2); ty = y;
  }
  // Pelepah: [arah x, panjang, lentur bawah, angkat tengah, panjang anak daun maks]
  const fronds: [number, number, number, number, number][] = [
    [-1, 26, 20, 4, 7], [1, 30, 22, 4, 7],
    [-1, 18, 6, 6, 6], [1, 20, 7, 6, 6],
    [-1, 12, -8, 1, 5], [1, 13, -9, 1, 5], [0.3, 9, -12, 0, 4],
  ];
  const back = fronds.slice(0, 2), front = fronds.slice(2);
  let fi = 0;
  const drawFrond = ([dir, len, droop, rise, leaf]: [number, number, number, number, number], shade: boolean) => {
    const sway = Math.sin(t / 1300 + fi++ * 1.7) * 1.6; // ditiup angin: hujung pelepah bergerak naik turun
    for (let i = 1; i <= len; i++) {
      const f = i / len;
      const x = Math.round(tx + dir * i);
      const y = Math.round(ty + droop * f * f - rise * 4 * f * (1 - f) + sway * f * f);
      // anak daun berjuntai ke bawah & ke luar, makin pendek ke hujung
      // anak daun setiap 2 piksel supaya ada celah (nampak berbulu, bukan padu)
      const l = i % 2 === 0 ? Math.round(leaf * Math.sin(Math.PI * Math.min(0.95, f * 0.9 + 0.1))) : 0;
      for (let j = 1; j <= l; j++) {
        const lx = Math.round(x + Math.sign(dir || 1) * j * 0.7), ly = y + j;
        rect(g, j > l * 0.55 || shade ? p.leafDark : p.leaf, lx, ly);
      }
      rect(g, shade ? p.leaf : p.leafLight, x, y);           // tulang pelepah
      if (!shade && i % 3 === 0) rect(g, p.leaf, x, y - 1);  // daun anak sebelah atas
    }
  };
  for (const f of back) drawFrond(f, true);
  for (const [dx, dy] of [[-3, 3], [2, 3], [0, 5]]) { // buah kelapa
    disc(g, "#5E3F22", tx + dx, ty + dy, 1);
    rect(g, "#8F6A40", tx + dx - 1, ty + dy - 1);
  }
  for (const f of front) drawFrond(f, false);
}

const LAMP_HEAD = [
  "...kkk...",
  "..kkkkk..",
  ".kkkkkkk.",
  "..kGGGk..",
  "..kGFGk..",
  "..kFOFk..",
  "..kFOFk..",
  "..kkkkk..",
  "....k....",
];
function drawLamp(g: G, p: Palette, phase: Phase, x: number, baseY: number, lit: boolean, t: number) {
  const postTop = baseY - 26;
  const headY = postTop - LAMP_HEAD.length + 1;
  const cx = x + 4, cy = headY + 5;
  if (lit && phase !== "day") { // halo 3 lapis + cahaya atas tanah
    const flick = Math.floor(t / 170) % 5 === 0 ? 1 : 0; // api berkelip sedikit
    for (const [r, a] of [[24, 0.07], [16, 0.08], [9, 0.12]] as const) { g.globalAlpha = a; disc(g, "#FFD84A", cx, cy, r - flick); }
    g.globalAlpha = 0.16; ellipse(g, "#FFD84A", cx, baseY + 2, 14, 3);
    g.globalAlpha = 1;
  }
  rect(g, p.trunk, x + 3, postTop, 3, baseY - postTop);      // tiang kayu
  rect(g, p.trunkLight, x + 3, postTop, 1, baseY - postTop);
  rect(g, p.trunkDark, x + 5, postTop, 1, baseY - postTop);
  rect(g, p.trunkDark, x + 1, baseY, 7, 2);
  rect(g, p.trunkDark, x + 2, postTop + 2, 5, 1);            // palang
  grid(g, LAMP_HEAD, x, headY, {
    k: "#1E1B16",
    G: lit ? "#FFF4BE" : "#4A4660",
    F: lit ? "#FFD84A" : "#4A4660",
    O: lit ? (Math.floor(t / 170) % 3 === 0 ? "#FFB04A" : "#FF8A3D") : "#3C3850",
  });
}

// ---------- Scene larian (training) ----------
export interface RunLayout { groundY: number; trackY: number }
export function runLayout(H: number): RunLayout {
  return { groundY: Math.round(H * 0.64), trackY: Math.round(H * 0.8) };
}

/** Latar lumba lari: lapisan parallax + trek tanah yang bergerak ikut `scroll`. */
export function drawRunScene(g: G, o: { W: number; H: number; t: number; hour: number; scroll: number }): RunLayout {
  const { W, H, t, scroll } = o;
  const phase = phaseOf(o.hour);
  const p = PAL[phase];
  const L = runLayout(H);
  const { groundY: gy, trackY } = L;
  drawSkyLayers(g, p, phase, W, gy, t, scroll);
  drawHillLayers(g, p, phase, W, gy, scroll, false);

  // Pokok kelapa di belakang trek (lapisan 0.7)
  const pk = scroll * 0.7;
  for (let i = Math.floor(pk / 90) - 1; i < Math.ceil((pk + W) / 90) + 1; i++) {
    const x = Math.round(i * 90 + hash(i + 7) * 40 - pk);
    drawCoconutTree(g, p, x, gy + 8, gy - 52 - Math.round(hash(i + 3) * 14), t + i * 900);
  }

  // Rumput
  const gh = H - gy;
  rect(g, p.grass, 0, gy, W, gh);
  rect(g, p.grassTop, 0, gy, W, 2);
  const darkY = trackY + 14;
  rect(g, p.grassDark, 0, darkY, W, H - darkY); ditherRow(g, p.grassDark, darkY - 1, W);

  // Trek tanah: tepi gelap, tengah terang, batu kecil bergerak
  rect(g, p.dirtDark, 0, trackY - 1, W, 12);
  rect(g, p.dirt, 0, trackY, W, 9);
  rect(g, p.dirtLight, 0, trackY, W, 2);
  for (let i = Math.floor(scroll / 9) - 1; i < Math.ceil((scroll + W) / 9) + 1; i++) {
    const x = Math.round(i * 9 + hash(i + 2000) * 6 - scroll);
    rect(g, p.pebble, x, trackY + 3 + Math.floor(hash(i + 2100) * 5), 2, 1);
  }
  // Rumput bergerak (laju penuh) di atas dan bawah trek
  for (let i = Math.floor(scroll / 6) - 1; i < Math.ceil((scroll + W) / 6) + 1; i++) {
    const x = Math.round(i * 6 + hash(i + 3000) * 4 - scroll);
    const y = hash(i + 3100) > 0.5 ? gy + 4 + Math.floor(hash(i + 3200) * (trackY - gy - 8)) : trackY + 13 + Math.floor(hash(i + 3300) * (H - trackY - 16));
    const c = y > darkY ? p.grassMid : p.blade;
    rect(g, c, x, y - 2, 1, 3); rect(g, c, x - 1, y - 1, 1, 2); rect(g, c, x + 1, y - 1, 1, 2);
  }
  return L;
}

// ---------- Rintangan & bintang larian ----------
// Rintangan dilukis 2× (sama skala dengan pet) supaya saiznya sepadan.
export type ObstacleKind = "rock" | "log" | "coconut";
const OB_GRID: Record<ObstacleKind, string[]> = {
  rock: ["..kkkk..", ".klsssk.", "klssssdk", "ksssssdk", ".kkkkkk."],
  log: [".kkkkkkkk.", "kBBBBBBkRk", "kbbdbbbkrk", "kbbbbdbkRk", "kbbbbbbkRk", ".kkkkkkkk."],
  coconut: [".kkkk.", "kcccck", "kcccck", "kcccdk", "kccddk", ".kkkk."],
};
const OB_COL: Record<string, string> = {
  k: "#1E1B16", l: "#C4BEB2", s: "#8E887E", d: "#6E6A62",
  B: "#B07A45", b: "#8F5E32", R: "#E2B677", r: "#B88A50", c: "#6B4A2A",
};
const OB_SCALE = 2;
export const OBSTACLE_SIZE: Record<ObstacleKind, { w: number; h: number }> = Object.fromEntries(
  Object.entries(OB_GRID).map(([k, rows]) => [k, { w: rows[0].length * OB_SCALE, h: rows.length * OB_SCALE }]),
) as Record<ObstacleKind, { w: number; h: number }>;

export function drawObstacle(g: G, kind: ObstacleKind, x: number, trackY: number, t: number) {
  const rows = OB_GRID[kind];
  const y = trackY - rows.length * OB_SCALE + 1;
  rows.forEach((row, j) => [...row].forEach((ch, i) => {
    const c = OB_COL[ch];
    if (c) rect(g, c, x + i * OB_SCALE, y + j * OB_SCALE, OB_SCALE, OB_SCALE);
  }));
  if (kind === "coconut") { // kilau berputar = nampak bergolek
    const spots = [[1, 1], [1, 4], [4, 4], [4, 1]];
    const [sx, sy] = spots[Math.floor(t / 110) % 4];
    rect(g, "#A07A4A", x + sx * OB_SCALE, y + sy * OB_SCALE, OB_SCALE, OB_SCALE);
  }
}
export const STAR_SIZE = 7;
export function drawStar(g: G, x: number, y: number, t: number) {
  const rows = ["...k...", "..kyk..", "kkkyykk", "kyyyyyk", ".kyyyk.", ".kykyk.", "kk...kk"];
  const shine = Math.floor(t / 150) % 6 === 0;
  grid(g, rows, x, y, { k: "#7A4E10", y: shine ? "#FFF3A6" : "#FFD84A" });
}
