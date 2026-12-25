// Rangka bersama mini-game training: kanvas dunia penuh bingkai, HUD (tajuk, pembilang, masa, keluar),
// sepanduk kiraan undur, ruang kawalan bawah, dan kad keputusan.
import { t } from "../../i18n";
import { app, h, setText } from "../dom";
import { iconSvg } from "../icons";
import { SCENE_W } from "../scene";
import { frameRotated, setOrientation } from "../orientation";
import { music, sfx, type MusicName } from "../sound";
import { soundButton } from "../soundButton";
import { fitWorldCanvas, pixelCanvas } from "../sprites";

export interface Shell {
  root: HTMLDivElement;
  cv: HTMLCanvasElement;
  g: CanvasRenderingContext2D;
  size: { W: number; H: number; k: number };
  timeFill: HTMLDivElement;
  counter: HTMLSpanElement;
  banner: HTMLDivElement;
  hint: HTMLParagraphElement;
  controls: HTMLDivElement;
  /** Tukar koordinat skrin ke piksel seni dunia. */
  toWorld(clientX: number, clientY: number): { x: number; y: number };
  close(): void;
}

export function createShell(o: {
  title: string; counterIcon: string; hint: string; onQuit: () => void; keepLandscape?: boolean;
  /** Lagu semasa main, dan lagu selepas tutup (lalai: training → rumah). */
  track?: MusicName; after?: MusicName;
  /** Zum dunia: [sisi pendek sasaran, sisi pendek minimum] (lalai: scene mini-game). */
  fit?: [number, number?];
}): Shell {
  void setOrientation("landscape"); // mini-game = 16:9
  music(o.track ?? "train");
  const [cv, g] = pixelCanvas(213, SCENE_W, "scene");
  const timeFill = h("div", { class: "fill" });
  const counter = h("span", { class: "run-count" }, "0");
  const quit = h("button", { class: "btn icon small-icon quit", "aria-label": t("run.quit"), title: t("run.quit"), onclick: o.onQuit });
  quit.innerHTML = iconSvg("close");
  const banner = h("div", { class: "run-banner", "aria-live": "assertive" });
  const hint = h("p", { class: "run-hint" }, o.hint);
  const controls = h("div", { class: "mg-controls" });
  const root = h("div", { class: "runner" }, cv,
    h("header", { class: "hud card run-hud", "data-title": o.title },
      h("div", { class: "row between" },
        h("strong", {}, o.title),
        h("div", { class: "row" }, h("span", { class: "run-star" }, o.counterIcon), counter, soundButton(), quit)),
      h("div", { class: "bar exp time" }, timeFill)),
    banner, h("div", { class: "spacer" }), hint, controls);
  app().append(root);
  const world = fitWorldCanvas(cv, g, app(), o.fit?.[0] ?? SCENE_W, o.fit?.[1]);
  return {
    root, cv, g, size: world.size, timeFill, counter, banner, hint, controls,
    toWorld(cx, cy) {
      const r = cv.getBoundingClientRect();
      if (frameRotated()) // bingkai diputar 90° ikut jam: paksi skrin bertukar
        return { x: ((cy - r.top) / r.height) * world.size.W, y: ((r.right - cx) / r.width) * world.size.H };
      return { x: ((cx - r.left) / r.width) * world.size.W, y: ((cy - r.top) / r.height) * world.size.H };
    },
    close() { world.stop(); root.remove(); if (!o.keepLandscape) void setOrientation("portrait"); music(o.after ?? "home"); },
  };
}

/** Kiraan undur 3-2-1-GO (700ms setiap satu). Pulangkan true bila permainan patut bermula. */
export function countdown(banner: HTMLElement, t0: number, now: number): boolean {
  const n = 3 - Math.floor((now - t0) / 700);
  const text = n > 0 ? String(n) : t("run.go");
  if (banner.dataset.n !== text) { banner.dataset.n = text; sfx(n > 0 ? "count" : "go"); }
  setText(banner, text);
  if (n <= 0) { clearGo(banner); return true; }
  return false;
}
const clearGo = (banner: HTMLElement) => setTimeout(() => { if (banner.textContent === t("run.go")) banner.textContent = ""; }, 500);

/** Tamatkan kiraan undur sekarang (keadaan pertama dari server tiba sebelum kiraan di peranti habis). */
export function endCountdown(banner: HTMLElement) {
  if (banner.dataset.n !== t("run.go")) { banner.dataset.n = t("run.go"); sfx("go"); }
  setText(banner, t("run.go"));
  clearGo(banner);
}

/** Kad keputusan di atas permainan. `onDone` dipanggil bila pemain tekan Done. */
export function showResult(s: Shell, r: { score: number; lines: string[]; exp: number | null; title?: string; big?: string }, onDone: () => void) {
  const pct = Math.round(r.score * 100);
  const title = r.title ?? (pct >= 85 ? t("run.great") : pct >= 50 ? t("run.good") : t("run.ok"));
  const done = h("button", { class: "btn primary" }, t("run.done"));
  const card = h("div", { class: "card stack run-result" },
    h("h2", {}, title),
    h("div", { class: "run-score" }, r.big ?? `${pct}%`),
    ...r.lines.map((l) => h("p", { class: "small" }, l)),
    r.exp !== null ? h("p", { class: "run-exp" }, t("msg.exp", { exp: r.exp })) : null,
    done);
  s.root.append(h("div", { class: "overlay" }, card));
  music(null);
  sfx("result");
  done.onclick = onDone;
  done.focus();
}

// Fon digit pixel 3×5 untuk nombor damage.
const DIGITS: Record<string, string[]> = {
  "0": ["###", "#.#", "#.#", "#.#", "###"], "1": [".#.", "##.", ".#.", ".#.", "###"],
  "2": ["###", "..#", "###", "#..", "###"], "3": ["###", "..#", ".##", "..#", "###"],
  "4": ["#.#", "#.#", "###", "..#", "..#"], "5": ["###", "#..", "###", "..#", "###"],
  "6": ["###", "#..", "###", "#.#", "###"], "7": ["###", "..#", ".#.", ".#.", ".#."],
  "8": ["###", "#.#", "###", "#.#", "###"], "9": ["###", "#.#", "###", "..#", "###"],
};
/** Lukis nombor pixel dengan garis luar gelap. Pulangkan lebar. */
export function drawNumber(g: CanvasRenderingContext2D, n: number, x: number, y: number, color: string, scale = 1): number {
  const s = String(Math.max(0, Math.round(n)));
  const put = (dx: number, dy: number, c: string) => {
    g.fillStyle = c;
    [...s].forEach((ch, k) => DIGITS[ch].forEach((row, j) => [...row].forEach((p, i) => {
      if (p === "#") g.fillRect(Math.round(x + (k * 4 + i) * scale + dx), Math.round(y + j * scale + dy), scale, scale);
    })));
  };
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) put(dx, dy, "#1E1B16");
  put(0, 0, color);
  return s.length * 4 * scale;
}
