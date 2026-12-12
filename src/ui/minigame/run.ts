// Training 1: "Kampung Run": pet berlari (sprite -kanan), lompat rintangan, kutip bintang. 30 saat.
// Skor 0..1 = (rintangan dilepasi + bintang dikutip) / (rintangan + bintang yang dilalui).
// Logik EXP tetap dalam pet.ts (train); fail ini hanya permainan & paparan.
import { creature } from "../../game/pet";
import { t } from "../../i18n";
import { drawObstacle, drawRunScene, drawStar, OBSTACLE_SIZE, PET_SCALE, STAR_SIZE, type ObstacleKind } from "../scene";
import { drawSprite, loadImage } from "../sprites";
import { sfx } from "../sound";
import { countdown, createShell, showResult } from "./shell";

const DURATION = 30_000;
const GRAVITY = 640;        // piksel seni / s²
const JUMP_V = 235;         // laju lompat awal (tinggi maks ~43 piksel seni)
const CUT_V = 110;          // lepas jari awal = lompatan rendah
const COYOTE_MS = 90;       // masih boleh lompat sekejap selepas tinggalkan tanah
const BUFFER_MS = 130;      // tekan sebelum mendarat tetap dikira
const PET_X = 22;           // kedudukan pet dari kiri skrin
const P = PET_SCALE;

export interface RunStats { score: number; cleared: number; obstacles: number; stars: number; starsTotal: number }

interface Obstacle { x: number; kind: ObstacleKind; done: boolean; hit: boolean }
interface Star { x: number; y: number; taken: boolean; done: boolean }
interface Dust { x: number; y: number; born: number }

/**
 * Main larian. `award(score)` dipanggil sekali di hujung (beri EXP melalui train) dan pulangkan EXP, atau null.
 * Promise selesai dengan statistik, atau null jika pemain keluar awal (tiada tenaga ditolak).
 */
export function playRun(o: { species: string; hour: number; award: (score: number) => number | null }): Promise<RunStats | null> {
  return new Promise((resolve) => {
    const c = creature(o.species);
    const shell = createShell({ title: t("run.title"), counterIcon: "★", hint: t("run.hint"), onQuit: () => finish(true) });
    const { root, g, timeFill, banner, hint } = shell;
    const starCount = shell.counter;
    const world = { size: shell.size };

    let imgs: { right: HTMLImageElement } | null = null;
    loadImage(c.sprite.right).then((right) => (imgs = { right }));

    // --- State permainan ---
    let phase: "count" | "run" | "end" = "count";
    const t0 = performance.now();
    let runStart = 0, last = t0, scroll = 0, speed = 62;
    let y = 0, vy = 0, grounded = true, lastGround = t0, bufferedAt = -1, hitUntil = 0;
    const obstacles: Obstacle[] = [];
    const stars: Star[] = [];
    const dust: Dust[] = [];
    const sparkles: Dust[] = []; // kilau bila kutip bintang (koordinat skrin)
    let nextSpawn = 150;
    let cleared = 0, obstaclesPassed = 0, taken = 0, starsPassed = 0;

    const jump = (now: number) => {
      if (phase !== "run") return;
      if (grounded || now - lastGround < COYOTE_MS) { vy = -JUMP_V; sfx("jump"); grounded = false; lastGround = -1e9; bufferedAt = -1; }
      else bufferedAt = now;
    };
    const release = () => { if (vy < -CUT_V) vy = -CUT_V; };
    const onDown = (e: Event) => { if ((e.target as Element).closest("button")) return; e.preventDefault(); jump(performance.now()); };
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (["Space", "ArrowUp", "KeyW"].includes(e.code)) { e.preventDefault(); if (e.type === "keydown") jump(performance.now()); else release(); }
      if (e.code === "Escape" && e.type === "keydown") finish(true);
    };
    root.addEventListener("pointerdown", onDown);
    root.addEventListener("pointerup", release);
    root.addEventListener("pointercancel", release);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);

    function spawn(atX: number, elapsed: number) {
      const kinds: ObstacleKind[] = elapsed < 6000 ? ["rock", "log"] : ["rock", "log", "coconut"];
      const kind = kinds[Math.floor(Math.random() * kinds.length)];
      obstacles.push({ x: atX, kind, done: false, hit: false });
      // Bintang: di atas rintangan (perlu lompat) atau di tanah antara rintangan
      const r = Math.random();
      if (r < 0.45) stars.push({ x: atX + OBSTACLE_SIZE[kind].w / 2 - 3, y: 30 + Math.round(Math.random() * 10), taken: false, done: false });
      else if (r < 0.75) stars.push({ x: atX + 40, y: 2, taken: false, done: false });
      const gap = 95 + Math.random() * 75 + speed * 0.35;
      nextSpawn = atX + gap;
    }

    function finish(quitEarly: boolean) {
      if (phase === "end") return;
      phase = "end";
      cleanup();
      if (quitEarly) { shell.close(); resolve(null); return; }
      const total = obstaclesPassed + starsPassed;
      const score = total ? (cleared + taken) / total : 0;
      const exp = o.award(score);
      const stats: RunStats = { score, cleared, obstacles: obstaclesPassed, stars: taken, starsTotal: starsPassed };
      showResult(shell, {
        score, exp,
        lines: [t("run.cleared", { n: cleared, total: obstaclesPassed }), t("run.stars", { n: taken, total: starsPassed })],
      }, () => { shell.close(); resolve(stats); });
    }

    function cleanup() {
      root.removeEventListener("pointerdown", onDown);
      root.removeEventListener("pointerup", release);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
    }

    // --- Gelung ---
    function frame(now: number) {
      const dt = Math.min(0.05, (now - last) / 1000); // tab tersembunyi: jangan lompat jauh
      last = now;
      const { W, H } = world.size;

      if (phase === "count" && countdown(banner, t0, now)) { phase = "run"; runStart = now; }
      const elapsed = phase === "run" ? now - runStart : phase === "end" ? DURATION : 0;
      if (phase === "run") {
        hint.classList.toggle("fade", elapsed > 3000);
        speed = 62 + 42 * (elapsed / DURATION);
        scroll += speed * dt;
        for (const ob of obstacles) if (ob.kind === "coconut" && !ob.done) ob.x -= 22 * dt; // kelapa bergolek ke arah pet
        while (scroll + W + 30 > nextSpawn && elapsed < DURATION - 2500) spawn(nextSpawn, elapsed);
        // fizik lompat
        if (!grounded) {
          vy += GRAVITY * dt;
          y -= vy * dt;
          if (y <= 0) {
            y = 0; vy = 0; grounded = true; lastGround = now;
            dust.push({ x: PET_X + 4, y: 0, born: now }, { x: PET_X + 14, y: 0, born: now });
            if (bufferedAt > 0 && now - bufferedAt < BUFFER_MS) jump(now);
          }
        } else lastGround = now;
        if (grounded && Math.floor(now / 140) !== Math.floor((now - dt * 1000) / 140) && Math.random() < 0.5) {
          dust.push({ x: PET_X + 2, y: 0, born: now });
        }
        if (elapsed >= DURATION) finish(false);
      }
      timeFill.style.width = `${Math.max(0, 100 - (elapsed / DURATION) * 100)}%`;

      // --- Lukis ---
      const L = drawRunScene(g, { W, H, t: now, hour: o.hour, scroll });
      const track = L.trackY;
      const pw = (imgs?.right.width ?? 16) * P, ph = (imgs?.right.height ?? 16) * P;
      const petTop = track - ph - Math.round(y);
      // kotak pet dikecilkan sedikit supaya terasa adil
      const box = { l: PET_X + 5, r: PET_X + pw - 5, t: petTop + 6, b: track - Math.round(y) };

      for (const ob of obstacles) {
        const sx = Math.round(ob.x - scroll);
        if (sx > W + 20 || sx < -30) { if (sx < -30) ob.done = true; continue; }
        const { w, h: oh } = OBSTACLE_SIZE[ob.kind];
        if (phase === "run" && !ob.hit && !ob.done) {
          const hitL = sx + 2, hitR = sx + w - 2, hitT = track - oh + 2;
          if (box.r > hitL && box.l < hitR && box.b > hitT && now > hitUntil) {
            ob.hit = true; ob.done = true; obstaclesPassed++; hitUntil = now + 900; sfx("bump");
          } else if (sx + w < PET_X + 4) { ob.done = true; cleared++; obstaclesPassed++; }
        }
        drawObstacle(g, ob.kind, sx, track, now);
      }
      for (const st of stars) {
        if (st.taken) continue;
        const sx = Math.round(st.x - scroll), sy = track - STAR_SIZE - st.y - Math.round(Math.sin(now / 200 + st.x) * 1.5);
        if (sx < -10) { if (!st.done) { st.done = true; starsPassed++; } continue; }
        if (sx > W + 10) continue;
        if (phase === "run" && box.r > sx && box.l < sx + STAR_SIZE && box.b > sy && box.t < sy + STAR_SIZE) {
          st.taken = true; st.done = true; taken++; starsPassed++; sfx("star");
          starCount.textContent = String(taken);
          sparkles.push({ x: sx + 3, y: sy + 3, born: now });
          continue;
        }
        drawStar(g, sx, sy, now);
      }

      // habuk & kilau
      for (const d of dust) {
        const age = now - d.born;
        if (age > 450) continue;
        g.globalAlpha = 1 - age / 450;
        g.fillStyle = "#E6D3A8";
        g.fillRect(Math.round(d.x - age / 30), Math.round(track - d.y - 1 - age / 90), 2, 2);
      }
      g.globalAlpha = 1;
      while (dust.length > 40) dust.shift();
      for (const s of sparkles) {
        const age = now - s.born;
        if (age > 400) continue;
        const r = 2 + Math.round(age / 60);
        g.fillStyle = age % 120 < 60 ? "#FFFFFF" : "#FFD84A";
        for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r]]) g.fillRect(s.x + dx, s.y + dy, 1, 1);
      }

      // pet: berkelip bila terlanggar; kaki "melangkah" ikut irama bila di tanah
      if (imgs && !(now < hitUntil && Math.floor(now / 90) % 2)) {
        const step = grounded && phase === "run" && Math.floor(now / 110) % 2 ? -P / 2 : 0;
        g.globalAlpha = 0.28; g.fillStyle = "#1E1B16";
        const sw = Math.max(4, Math.round(pw * 0.35 - y / 4));
        g.fillRect(PET_X + Math.round(pw / 2) - sw, track - 1, sw * 2, 2);
        g.globalAlpha = 1;
        drawSprite(g, imgs.right, PET_X, petTop + Math.round(step), P);
      }
      if (now < hitUntil) { // bintang pening atas kepala
        const a = now / 120;
        for (let i = 0; i < 3; i++) {
          g.fillStyle = "#FFD84A";
          g.fillRect(Math.round(PET_X + pw / 2 + Math.cos(a + i * 2.1) * 8), Math.round(petTop - 4 + Math.sin(a + i * 2.1) * 2), 2, 2);
        }
      }

      if (root.isConnected) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  });
}
