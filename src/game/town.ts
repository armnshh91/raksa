// Bandar: dunia side-scroll 3 tingkat (jalan, balkoni, bumbung). Fungsi tulen: platform & fizik pejalan.
// Semua angka dalam src/data/town.json.
import townData from "../data/town.json";

export const TOWN = townData;
const P = townData.physics;

export interface Platform { x: number; y: number; w: number; solid: boolean }
export interface Walker { x: number; y: number; vy: number; face: 1 | -1; grounded: boolean; dropUntil: number; moving: boolean }
export interface WalkInput { left: boolean; right: boolean; jump: boolean; down: boolean }
export const NO_WALK: WalkInput = { left: false, right: false, jump: false, down: false };

/**
 * Platform dari data: jalan (pepejal, tak boleh turun), bumbung kedai 1 tingkat & balkoni kedai 2 tingkat (tier2),
 * bumbung kedai 2 tingkat (tier3), dan platform terapung di plaza. Semua kecuali jalan ialah satu hala.
 */
export function platforms(d = townData): Platform[] {
  const out: Platform[] = [{ x: 0, y: d.groundY, w: d.width, solid: true }];
  for (const b of d.buildings) {
    out.push({ x: b.x, y: d.tier2Y, w: b.w, solid: false });
    if (b.storeys >= 2) out.push({ x: b.x + 4, y: d.tier3Y, w: b.w - 8, solid: false });
  }
  for (const f of d.floating) out.push({ x: f.x, y: f.y, w: f.w, solid: false });
  return out;
}

export function spawn(d = townData): Walker {
  return { x: d.spawnX, y: d.groundY, vy: 0, face: 1, grounded: true, dropUntil: 0, moving: false };
}

/** Platform tempat kaki berdiri (x tengah badan, y kaki), atau null. */
function standingOn(w: Walker, plats: Platform[]): Platform | null {
  const half = P.bodyW / 2;
  return plats.find((p) => w.y === p.y && w.x + half > p.x && w.x - half < p.x + p.w) ?? null;
}

/**
 * Majukan pejalan `dt` saat. Lompat naik melalui platform dari bawah; ↓ di atas platform satu hala = turun.
 * `now` (ms) untuk tempoh turun. Mengubah `w` dan memulangkannya.
 */
export function stepWalker(w: Walker, input: WalkInput, dt: number, now: number, plats: Platform[], d = townData): Walker {
  const dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  if (dir) w.face = dir as 1 | -1;
  w.moving = dir !== 0;
  const half = P.bodyW / 2;
  w.x = Math.min(d.width - half, Math.max(half, w.x + dir * P.walkSpeed * dt));

  const under = w.grounded ? standingOn(w, plats) : null;
  if (w.grounded && input.down && under && !under.solid) {
    w.dropUntil = now + P.dropMs;          // turun melalui platform
    w.grounded = false;
    w.y += 1;
  } else if (w.grounded && input.jump) {
    w.vy = -P.jumpV;
    w.grounded = false;
  } else if (w.grounded && !under) {
    w.grounded = false;                     // berjalan keluar dari tepi
  }

  if (!w.grounded) {
    const prevY = w.y;
    w.vy = Math.min(P.maxFall, w.vy + P.gravity * dt);
    w.y += w.vy * dt;
    if (w.vy > 0) {
      // Mendarat: kaki melintasi permukaan dari atas. Abaikan platform satu hala semasa turun.
      const hit = plats
        .filter((p) => prevY <= p.y && w.y >= p.y && w.x + half > p.x && w.x - half < p.x + p.w)
        .filter((p) => p.solid || now >= w.dropUntil)
        .sort((a, b) => a.y - b.y)[0];
      if (hit) { w.y = hit.y; w.vy = 0; w.grounded = true; }
    }
    if (w.y < 0) { w.y = 0; w.vy = Math.max(0, w.vy); }
  }
  return w;
}

/** Tingkat (1 jalan, 2 balkoni, 3 bumbung) untuk kedudukan kaki y. */
export function tierOf(y: number, d = townData): 1 | 2 | 3 {
  return y <= d.tier3Y + 2 ? 3 : y <= d.tier2Y + 2 ? 2 : 1;
}

/** Kamera mengikut pemain, dikunci dalam dunia. */
export function cameraX(playerX: number, viewW: number, d = townData): number {
  return Math.round(Math.min(Math.max(0, playerX - viewW / 2), Math.max(0, d.width - viewW)));
}
