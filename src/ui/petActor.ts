// Pelakon pet di skrin rumah: berjalan, bayang, reaksi aksi, gelembung mood dan partikel.
// Hanya animasi (UI). Tiada state game diubah di sini; rawak UI dibenarkan.
import type { PetState } from "../game/pet";
import type { SceneLayout } from "./scene";
import { drawSprite } from "./sprites";

export type Reaction = "feed" | "snack" | "train" | "medicine" | "pet" | "bath";
type ParticleKind = "heart" | "sparkle" | "bubble" | "z" | "plus" | "crumb" | "drop" | "foam";
interface Particle { kind: ParticleKind; x: number; y: number; vx: number; vy: number; born: number; life: number }

const INK = "#1E1B16";
/** Tempoh setiap reaksi (ms). Butang aksi dikunci sepanjang reaksi supaya ia rasa "berlaku", bukan siap serta-merta. */
export const REACT_MS: Record<Reaction, number> = { feed: 2600, snack: 1700, train: 1100, medicine: 1300, pet: 700, bath: 3000 };
const WALK_SPEED = 14;   // piksel seni sesaat
const WANDER = 26;       // jarak maksimum dari tengah laman

// Grid kecil (piksel seni). "." = lutsinar.
const G_BOWL = [".wwwww.", "kbbbbbk", ".kbbbk.", "..kkk.."];
const G_LOLLY = [".kk.", "kppk", "kpyk", ".kk.", "..k.", "..k."];
const G_PILL = ["kkkkkk", "krrwwk", "kkkkkk"];
const G_HEART = [".k.k.", "krkrk", "krrrk", ".krk.", "..k.."];
const G_HEART_S = ["r.r", "rrr", ".r."];
const G_Z = ["####", "..#.", ".#..", "####"];
const G_BROKEN = ["rr.rr", "rr.r.", ".r.r.", "..r.."];
const G_CROSS = ["..r..", "..r..", "rrrrr", "..r..", "..r.."];
const COLORS: Record<string, string> = {
  k: INK, w: "#FFFFFF", b: "#6EC1F0", p: "#E66FA8", y: "#FFD84A", r: "#E0453A", g: "#5BBF5A",
};

function drawGrid(g: CanvasRenderingContext2D, rows: string[], x: number, y: number, scale = 1, color?: string) {
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const ch = row[i];
      if (ch === ".") continue;
      g.fillStyle = color ?? COLORS[ch] ?? ch;
      g.fillRect(Math.round(x + i * scale), Math.round(y + j * scale), scale, scale);
    }
  });
}

export class PetActor {
  /** Ofset mendatar dari tengah laman (piksel seni, boleh pecahan semasa berjalan). */
  private x = 0;
  private targetX = 0;
  private facing: 1 | -1 = 1;
  private walking = false;
  private nextDecision = 0;
  private hops: number[] = [];               // masa mula setiap lompatan
  private react: { kind: Reaction; start: number } | null = null;
  private particles: Particle[] = [];
  private lastZ = 0;
  private lastFx = 0;
  private last = 0;
  /** Kotak sprite terakhir (untuk tekan-usap). */
  private box = { x: 0, y: 0, w: 0, h: 0 };

  constructor(private scale: number) {}

  /** Sedang beraksi (makan/mandi...): butang aksi patut dikunci. */
  busy(now: number): boolean {
    return !!this.react && this.react.kind !== "pet" && now - this.react.start < REACT_MS[this.react.kind];
  }

  trigger(kind: Reaction, now: number) {
    this.react = { kind, start: now };
    this.walking = false;
    this.nextDecision = now + REACT_MS[kind] + 1200;
    if (kind === "train") this.hops.push(now, now + 450);
    if (kind === "pet") { this.hops.push(now); this.burst("heart", 0, -4, 1, now); }
  }

  /** Partikel relatif kepada kepala pet (x, y dalam piksel seni). */
  burst(kind: ParticleKind, dx: number, dy: number, n: number, now: number, at?: { x: number; y: number }) {
    for (let i = 0; i < n; i++) {
      this.particles.push({
        kind,
        x: (at ? at.x : this.box.x + this.box.w / 2 + dx) + (Math.random() - 0.5) * (at ? 10 : this.box.w * 0.8),
        y: (at ? at.y : this.box.y + dy) + (Math.random() - 0.5) * 6,
        vx: (Math.random() - 0.5) * 10, vy: -12 - Math.random() * 14,
        born: now + i * 90, life: 900 + Math.random() * 500,
      });
    }
  }

  hitTest(x: number, y: number): boolean {
    const b = this.box;
    return x >= b.x - 4 && x <= b.x + b.w + 4 && y >= b.y - 4 && y <= b.y + b.h + 4;
  }

  private update(now: number, pet: PetState) {
    const dt = Math.min(0.1, (now - (this.last || now)) / 1000);
    this.last = now;
    if (this.react && now - this.react.start > REACT_MS[this.react.kind]) {
      const k = this.react.kind;
      this.react = null;
      if (k === "feed") { this.burst("heart", 0, 0, 3, now); this.burst("sparkle", 0, 6, 3, now); }
      if (k === "snack") this.burst("heart", 0, 0, 2, now);
      if (k === "bath") { this.burst("sparkle", 0, 6, 8, now); this.burst("heart", 0, 0, 1, now); }
      if (k === "train") this.burst("sparkle", 0, 4, 5, now);
      if (k === "medicine") this.burst("plus", 0, 4, 4, now);
    }
    const still = pet.asleep || pet.sick || this.react !== null;
    if (still) this.walking = false;
    else if (now >= this.nextDecision) {
      if (!this.walking && Math.random() < 0.6) {
        let tx = Math.round((Math.random() * 2 - 1) * WANDER);
        if (Math.abs(tx - this.x) < 6) tx = this.x > 0 ? -WANDER / 2 : WANDER / 2;
        this.targetX = tx;
        this.walking = true;
        this.facing = tx > this.x ? 1 : -1;
      }
      this.nextDecision = now + 2500 + Math.random() * 3500;
    }
    if (this.walking) {
      const d = this.targetX - this.x;
      const step = WALK_SPEED * dt;
      if (Math.abs(d) <= step) { this.x = this.targetX; this.walking = false; this.nextDecision = now + 1500 + Math.random() * 3000; }
      else this.x += Math.sign(d) * step;
    }
    // Zz semasa tidur
    if (pet.asleep && now - this.lastZ > 1100) { this.lastZ = now; this.burst("z", this.box.w * 0.4, 0, 1, now); }
    // Kesan berterusan semasa reaksi
    if (this.react) {
      const t = (now - this.react.start) / REACT_MS[this.react.kind];
      const b = this.box;
      if (this.react.kind === "feed" && t > 0.2 && t < 0.9 && now - this.lastFx > 230) {
        this.lastFx = now; // serbuk nasi terpercik dari mulut
        for (let i = 0; i < 3; i++) this.particles.push({ kind: "crumb", x: b.x + b.w * 0.75, y: b.y + b.h * 0.55,
          vx: 8 + Math.random() * 18, vy: -18 - Math.random() * 14, born: now, life: 600 });
      }
      if (this.react.kind === "bath") {
        if (t < 0.7 && now - this.lastFx > 55) { // hujan dari awan
          this.lastFx = now;
          this.particles.push({ kind: "drop", x: b.x - 4 + Math.random() * (b.w + 8), y: b.y - 14, vx: 0, vy: 60 + Math.random() * 20, born: now, life: 420 });
        }
        if (t > 0.12 && t < 0.62 && Math.random() < 0.35) { // buih sabun menutupi badan
          this.particles.push({ kind: "foam", x: b.x + Math.random() * b.w, y: b.y + b.h * 0.25 + Math.random() * b.h * 0.7,
            vx: 0, vy: 0, born: now, life: (0.74 - t) * REACT_MS.bath });
        }
        if (t > 0.74 && t < 0.9 && now - this.lastFx > 70) { // goncang badan: percikan ke tepi
          this.lastFx = now;
          for (const side of [-1, 1]) this.particles.push({ kind: "drop", x: b.x + b.w / 2 + side * b.w / 2, y: b.y + b.h * 0.4,
            vx: side * (30 + Math.random() * 25), vy: -20 - Math.random() * 20, born: now, life: 500 });
        }
      }
    }
    // Partikel
    this.hops = this.hops.filter((h) => now - h < 500);
    this.particles = this.particles.filter((p) => now - p.born < p.life);
    for (const p of this.particles) if (now >= p.born) {
      if (p.kind === "foam") continue;
      if (p.kind === "crumb" || (p.kind === "drop" && p.vx !== 0)) p.vy += 90 * dt; // graviti
      p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.96;
    }
  }

  private hopOffset(now: number): number {
    let off = 0;
    for (const h of this.hops) {
      const f = (now - h) / 400;
      if (f >= 0 && f <= 1) off = Math.max(off, Math.sin(Math.PI * f) * 10);
    }
    return Math.round(off);
  }

  draw(g: CanvasRenderingContext2D, now: number, pet: PetState, L: SceneLayout,
    imgs: { front: HTMLImageElement; right: HTMLImageElement } | null, evolveReady: boolean, dark: boolean) {
    this.update(now, pet);
    if (!imgs) return;
    const P = this.scale;
    const img = this.walking ? imgs.right : imgs.front;
    const w = img.width * P, h = img.height * P;
    const hop = this.hopOffset(now);
    const cx = L.centerX + Math.round(this.x);

    // Gerak kecil: berjalan = langkah setiap 160ms, rehat = nafas setiap 600ms, makan = kunyah laju.
    let bob = 0;
    if (!pet.asleep) {
      if (this.walking) bob = Math.floor(now / 160) % 2 ? -P / 2 : 0;
      else if (this.react?.kind === "feed") bob = Math.floor(now / 140) % 2 ? P : 0;
      else if (this.react?.kind === "snack") bob = Math.floor(now / 220) % 2 ? P / 2 : 0;
      else bob = Math.floor(now / 600) % 2 ? -P / 2 : 0;
    }
    // Makan: condong ke mangkuk semasa mengunyah. Mandi: goncang badan selepas dibilas.
    let lean = 0;
    if (this.react) {
      const t = (now - this.react.start) / REACT_MS[this.react.kind];
      if (this.react.kind === "feed" && t > 0.18 && t < 0.92) lean = Math.floor(now / 140) % 2 ? P : 0;
      if (this.react.kind === "bath" && t > 0.74 && t < 0.92) lean = Math.floor(now / 45) % 2 ? P : -P;
    }
    const x = cx - Math.floor(w / 2) + lean;
    const y = L.feetY - h - hop + Math.round(bob);
    this.box = { x, y, w, h };

    // Cahaya evolve di belakang pet
    if (evolveReady) {
      const a = 0.18 + 0.12 * Math.sin(now / 250);
      g.globalAlpha = a; ellipseFill(g, "#FFD84A", cx, L.feetY - h / 2, w * 0.75, h * 0.7); g.globalAlpha = 1;
    }
    // Bayang (mengecil bila melompat)
    g.globalAlpha = 0.28;
    ellipseFill(g, INK, cx, L.feetY, Math.max(4, w * 0.36 - hop / 2), 2);
    g.globalAlpha = 1;

    if (dark) g.globalAlpha = 0.6;
    drawSprite(g, img, x, y, P, this.walking && this.facing < 0);
    g.globalAlpha = 1;

    // Prop reaksi
    if (this.react) {
      const t = (now - this.react.start) / REACT_MS[this.react.kind];
      const side = x + w + 2;
      if (this.react.kind === "feed") {
        // Mangkuk jatuh dari atas & melantun, kemudian nasi berkurang semasa dikunyah.
        const drop = t < 0.14 ? Math.round((1 - t / 0.14) ** 2 * 46) : t < 0.2 ? Math.round(Math.sin(((t - 0.14) / 0.06) * Math.PI) * 4) : 0;
        const eaten = Math.min(1, Math.max(0, (t - 0.2) / 0.65));
        const rice = Math.max(0, 5 - Math.floor(eaten * 6));
        const top = [...G_BOWL[0]].map((ch, i) => (ch === "w" && i - 1 >= rice ? "." : ch)).join("");
        if (rice > 0) drawGrid(g, [".".repeat(1) + "w".repeat(Math.min(5, rice)) + "."], side, L.feetY - 8 - P - drop, P); // timbunan nasi
        drawGrid(g, [top, ...G_BOWL.slice(1)], side, L.feetY - 8 - drop, P);
        if (t > 0.86) drawGrid(g, [".#.", "###", ".#."], side + 3 * P, L.feetY - 14 - Math.round((t - 0.86) * 40), 1, "#FFD84A");
      } else if (this.react.kind === "snack") {
        drawGrid(g, G_LOLLY, side, L.feetY - 13 - (Math.floor(now / 200) % 2), P);
      } else if (this.react.kind === "bath" && t < 0.72) {
        // Awan hujan kecil di atas kepala
        const cw = w + 10, cxl = cx - Math.floor(cw / 2), cy = y - 18 - (Math.floor(now / 300) % 2);
        g.fillStyle = INK; g.fillRect(cxl - 1, cy + 2, cw + 2, 7); g.fillRect(cxl + 3, cy - 1, cw - 6, 3);
        g.fillStyle = "#E9F5FC"; g.fillRect(cxl, cy + 3, cw, 5); g.fillRect(cxl + 4, cy, cw - 8, 4);
        g.fillStyle = "#BFDDEE"; g.fillRect(cxl, cy + 7, cw, 1);
      } else if (this.react.kind === "medicine") {
        drawGrid(g, G_PILL, cx - 6, y - 10 - Math.round(t * 6), P);
      }
    }

    // Gelembung mood (keutamaan: sakit > lapar > sedih)
    if (!this.react && !pet.asleep) {
      if (pet.sick) this.bubble(g, x + w - 2, y - 4, (bx, by) => drawGrid(g, G_CROSS, bx + 1, by, 1));
      else if (pet.hunger === 0 || pet.calls.hunger !== null) this.bubble(g, x + w - 2, y - 4, (bx, by) => drawGrid(g, G_BOWL, bx - 1, by, 1));
      else if (pet.happy === 0) this.bubble(g, x + w - 2, y - 4, (bx, by) => drawGrid(g, G_BROKEN, bx, by, 1));
    }

    // Partikel
    for (const p of this.particles) {
      if (now < p.born) continue;
      const f = (now - p.born) / p.life;
      g.globalAlpha = f > 0.7 ? (1 - f) / 0.3 : 1;
      if (p.kind === "heart") drawGrid(g, f < 0.15 ? G_HEART_S : G_HEART, p.x, p.y, 1);
      else if (p.kind === "sparkle") {
        const c = Math.floor(now / 100) % 2 ? "#FFFFFF" : "#FFD84A";
        drawGrid(g, [".#.", "###", ".#."], p.x, p.y, 1, c);
      } else if (p.kind === "plus") drawGrid(g, [".#.", "###", ".#."], p.x, p.y, P, "#5BBF5A");
      else if (p.kind === "bubble") drawGrid(g, [".##.", "#..#", "#..#", ".##."], p.x, p.y, 1, "#BFE6FA");
      else if (p.kind === "crumb") { g.fillStyle = "#FFFFFF"; g.fillRect(Math.round(p.x), Math.round(p.y), 1, 1); }
      else if (p.kind === "drop") { g.fillStyle = "#6EC1F0"; g.fillRect(Math.round(p.x), Math.round(p.y), 1, 2); }
      else if (p.kind === "foam") {
        g.globalAlpha = 1;
        const r = f < 0.15 ? 1 : f < 0.9 ? 2 : 1;
        g.fillStyle = "#FFFFFF"; g.fillRect(Math.round(p.x) - r, Math.round(p.y) - r + 1, r * 2 + 1, r * 2 - 1); g.fillRect(Math.round(p.x) - r + 1, Math.round(p.y) - r, r * 2 - 1, r * 2 + 1);
        g.fillStyle = "#BFE6FA"; g.fillRect(Math.round(p.x) + r - 1, Math.round(p.y) + r - 1, 1, 1);
      }
      else if (p.kind === "z") drawGrid(g, G_Z, p.x + Math.sin(f * 6) * 3, p.y, f < 0.3 ? 1 : P, dark ? "#FAF7F0" : "#9A7BD8");
      g.globalAlpha = 1;
    }
  }

  /** Gelembung fikiran putih dengan ekor bulatan; `icon` dilukis di dalamnya. */
  private bubble(g: CanvasRenderingContext2D, x: number, y: number, icon: (bx: number, by: number) => void) {
    const bw = 13, bh = 10;
    const by = y - bh - 4 + (Math.floor(performance.now() / 700) % 2);
    g.fillStyle = INK; g.fillRect(x - 1, by, bw + 2, bh); g.fillRect(x, by - 1, bw, bh + 2);
    g.fillStyle = "#FFFFFF"; g.fillRect(x, by, bw, bh);
    g.fillStyle = INK; g.fillRect(x - 1, by + bh + 2, 2, 2);
    g.fillRect(x - 3, by + bh + 5, 1, 1);
    icon(x + 3, by + 3);
  }
}

function ellipseFill(g: CanvasRenderingContext2D, c: string, cx: number, cy: number, rx: number, ry: number) {
  g.fillStyle = c;
  const RY = Math.max(1, Math.round(ry));
  for (let dy = -RY; dy <= RY; dy++) {
    const w = Math.round(rx * Math.sqrt(Math.max(0, 1 - (dy * dy) / ((RY + 0.5) * (RY + 0.5)))));
    g.fillRect(Math.round(cx) - w, Math.round(cy) + dy, 2 * w + 1, 1);
  }
}

