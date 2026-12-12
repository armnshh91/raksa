// Battle lawan CPU: side-view masa nyata, landskap 16:9. Logik dalam src/game/battle.ts (tulen);
// fail ini hanya input, lukisan, bunyi dan kesan visual.
import eggsData from "../../data/eggs.json";
import supersData from "../../data/supers.json";
import {
  ARENA_W, cpuInput, createBattle, ROUND_MS, stepBattle, timeLeft,
  type BattleEventType, type BattleState, type FighterSpec, type Side,
} from "../../game/battle";
import { creature, CREATURES, petName, type PetState } from "../../game/pet";
import { specFor } from "../../game/pvpCore";
import type { Stage } from "../../game/rules";
import { STAGE_RANGE } from "../../game/rules";
import { t } from "../../i18n";
import { h } from "../dom";
import { drawRunScene, PET_SCALE } from "../scene";
import { drawSprite, loadImage, silhouette } from "../sprites";
import { sfx } from "../sound";
import { createFightControls } from "./controls";
import { countdown, createShell, drawNumber, showResult } from "./shell";

const P = PET_SCALE;
const ELEM = eggsData.color as Record<string, string>;

export interface BattleOutcome { won: boolean; draw: boolean; ko: boolean; hits: number }

/** Keadaan padat dari server (lihat server/pvp.mjs pack()). */
type Snap = {
  ms: number; f: [number, number, number, number, number, number, number, number, string[]][];
  sh: [number, number, number, number, number][]; ev: [BattleEventType, number, number, number, number][];
};
/** Battle PvP: server jalankan battle; fail ini hantar butang dan lukis keadaan dari server. */
export interface RemoteBattle {
  /** Sisi aku di server (0 = pencipta bilik). Paparan sentiasa letak aku di kiri. */
  mySide: Side;
  self: FighterSpec;
  myName: string;
  foeName: string;
  send(m: { l: boolean; r: boolean; j: boolean; a: boolean; b: boolean; s: boolean }): void;
  quit(): void;
  /** Daftar penerima mesej pvp_s / pvp_end dari bandar. */
  listen(fn: (m: { t: string } & Record<string, any>) => void): void;
}

/** Pilih lawan CPU: tahap sama, telur yang sudah dibuka, bukan watak sendiri; level sama dengan pet. */
export function pickOpponent(pet: PetState, rng = Math.random): FighterSpec {
  const me = creature(pet.species);
  const open = new Set<string>(eggsData.available);
  const pool = CREATURES.filter((c) => c.stage === me.stage && open.has(c.egg) && c.id !== me.id);
  const c = pool.length ? pool[Math.floor(rng() * pool.length)] : me;
  const [lo, hi] = STAGE_RANGE[c.stage as Stage];
  return toSpec(c.id, Math.min(hi, Math.max(lo, pet.level)));
}
export const toSpec = specFor;

interface Pop { n: number; x: number; y: number; born: number; col: string; big: boolean; text?: "block" | "miss" }
interface Spark { x: number; y: number; vx: number; vy: number; born: number; col: string }

export function playBattle(o: {
  pet: PetState; hour: number; award: (won: boolean) => number | null; opponent?: FighterSpec; remote?: RemoteBattle;
}): Promise<BattleOutcome | null> {
  return new Promise((resolve) => {
    const R = o.remote;
    const mine = R?.self ?? toSpec(o.pet.species, o.pet.level);
    const foe = o.opponent ?? pickOpponent(o.pet);
    const s: BattleState = createBattle(mine, foe);
    const me = s.f[0];
    const myName = R?.myName ?? petName(o.pet), foeName = R?.foeName ?? foe.name;
    let forfeit = false;

    // --- PvP: keadaan dari server. Cermin bila aku sisi 1 supaya aku sentiasa di kiri. ---
    const tx = [s.f[0].x, s.f[1].x];
    let lastSent = "";
    if (R) {
      const mir = R.mySide === 1;
      const MX = (x: number) => (mir ? ARENA_W - x : x);
      const loc = (i: number) => (mir ? 1 - i : i) as Side;
      R.listen((m) => {
        if (phase === "done") return;
        if (m.t === "pvp_s") {
          const snap = m as unknown as Snap;
          s.ms = snap.ms;
          snap.f.forEach((src, si) => {
            const i = loc(si), f = s.f[i];
            tx[i] = MX(src[0]); f.y = src[1]; f.facing = (mir ? -src[2] : src[2]) as 1 | -1;
            f.hp = src[3]; f.meter = src[4]; f.stunMs = src[5]; f.invulnMs = src[6]; f.blockMs = src[7];
            f.statuses = src[8].map((kind) => ({ kind: kind as never, value: 0, ms: 0 }));
          });
          s.shots = snap.sh.map(([id, from, x, y, dir]) => ({ id, from: loc(from), x: MX(x), y, dir: (mir ? -dir : dir) as 1 | -1, travelled: 0 }));
          for (const [type, by, x, y, dmg] of snap.ev) s.events.push({ type, by: loc(by), x: MX(x), y, dmg });
          if (phase === "count") phase = "fight";
        } else if (m.t === "pvp_end") {
          s.over = true;
          s.winner = m.winner === "draw" || m.winner === null ? "draw" : loc(m.winner);
          forfeit = m.koBy === "forfeit";
          s.koBy = m.koBy === "time" ? "time" : "ko";
          if (phase !== "end") { phase = "end"; endAt = performance.now(); banner.textContent = forfeit ? t("pvp.forfeitBanner") : s.koBy === "ko" ? t("fight.ko") : t("battle.time"); }
        }
      });
    }

    const shell = createShell({ title: R ? t("pvp.title") : t("battle.title"), counterIcon: "⏱", hint: t("battle.hint", { name: foeName }), onQuit: () => finish(true), keepLandscape: !!R,
      ...(R ? { track: "pvp" as const, after: "town" as const } : {}) });
    const { root, g, banner, hint, timeFill } = shell;
    shell.counter.textContent = String(Math.ceil(ROUND_MS / 1000));

    // Bar HP kedua-dua pihak (DOM, di bawah HUD)
    const hpBar = (side: Side) => {
      const fill = h("div", { class: "fill" });
      const pct = h("span", { class: "pct" }, "100%");
      const el = h("div", { class: `fighter-bar side${side}` },
        h("div", { class: "row between" }, h("strong", {}, side === 0 ? myName : foeName), pct),
        h("div", { class: "bar hp" }, fill));
      return { el, fill, pct };
    };
    const bars = [hpBar(0), hpBar(1)] as const;
    root.querySelector(".run-hud")!.after(h("div", { class: "battle-bars" }, bars[0].el, h("span", { class: "vs" }, "VS"), bars[1].el));

    const ctl = createFightControls(shell.controls, { canBlock: me.canBlock, onQuit: () => finish(true) });

    // --- Aset ---
    const imgs: (HTMLImageElement | null)[] = [null, null];
    loadImage(creature(mine.id).sprite.right).then((im) => (imgs[0] = im));
    loadImage(creature(foe.id).sprite.right).then((im) => (imgs[1] = im));
    const fx: (HTMLImageElement | null)[] = [null, null];
    s.f.forEach((f, i) => { if (f.fullSuper && f.spec.superName) loadImage(supersData.supers[f.spec.superName as keyof typeof supersData.supers].fx).then((im) => (fx[i] = im)); });

    // --- State visual ---
    let phase: "count" | "fight" | "end" | "done" = "count";
    const t0 = performance.now();
    let last = t0, endAt = 0, hits = 0;
    const lungeAt = [-1e9, -1e9], flashAt = [-1e9, -1e9], superAt = [-1e9, -1e9], muzzleAt = [-1e9, -1e9];
    const pops: Pop[] = [];
    const sparks: Spark[] = [];
    let shake = 0;

    const burst = (x: number, y: number, col: string, now: number, n: number) => {
      for (let i = 0; i < n; i++) {
        const ang = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.5, sp = 30 + Math.random() * 50;
        sparks.push({ x, y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, born: now, col: i % 3 === 0 ? "#FFFFFF" : col });
      }
    };

    function finish(quit: boolean) {
      if (phase === "done") return;
      phase = "done";
      ctl.dispose();
      if (quit) { R?.quit(); shell.close(); resolve(null); return; }
      const won = s.winner === 0, draw = s.winner === "draw";
      const exp = o.award(won);
      const myPct = Math.ceil((100 * s.f[0].hp) / s.f[0].hpMax), foePct = Math.ceil((100 * s.f[1].hp) / s.f[1].hpMax);
      showResult(shell, {
        score: won ? 1 : 0, big: won ? t("battle.winBig") : draw ? t("battle.drawBig") : t("battle.loseBig"),
        title: won ? t("battle.win", { name: foeName }) : draw ? t("battle.draw") : t("battle.lose", { name: foeName }),
        exp,
        lines: [
          t("battle.hpLine", { me: myPct, foe: foePct }),
          t("fight.hitsLine", { n: hits }),
          s.koBy === "time" ? t("battle.timeUp") : "",
          forfeit ? (won ? t("pvp.foeLeft") : t("pvp.youLeft")) : "",
        ].filter(Boolean),
      }, () => { shell.close(); resolve({ won, draw, ko: s.koBy === "ko", hits }); });
    }

    // Peta arena (0..ARENA_W) ke dunia skrin (tengah)
    const ox = () => Math.round((shell.size.W - ARENA_W) / 2);

    function frame(now: number) {
      const dtMs = Math.min(50, now - last);
      last = now;
      if (phase === "count" && countdown(banner, t0, now)) phase = "fight";
      const inp = ctl.take();
      ctl.setEnabled(phase === "fight");
      if (R) {
        // PvP: hantar butang bila berubah; licinkan kedudukan antara keadaan server (20/s).
        if (phase === "fight") {
          hint.classList.toggle("fade", s.ms > 3500);
          const key = `${+inp.left}${+inp.right}`;
          if (key !== lastSent || inp.jump || inp.attack || inp.block || inp.super) {
            lastSent = key;
            const mir = R.mySide === 1; // paparan dicermin: kiri aku = kanan di server
            R.send({ l: mir ? inp.right : inp.left, r: mir ? inp.left : inp.right, j: inp.jump, a: inp.attack, b: inp.block, s: inp.super });
          }
        }
        const k = Math.min(1, dtMs / 60);
        s.f.forEach((f, i) => { f.x = Math.abs(tx[i] - f.x) > 40 ? tx[i] : f.x + (tx[i] - f.x) * k; });
      } else if (phase === "fight") {
        hint.classList.toggle("fade", s.ms > 3500);
        stepBattle(s, [inp, cpuInput(s, 1, dtMs, Math.random)], dtMs, Math.random);
        if (s.over) {
          phase = "end"; endAt = now;
          banner.textContent = s.koBy === "ko" ? t("fight.ko") : t("battle.time");
        }
      }
      if (phase === "end" && now - endAt > 1400) finish(false);
      ctl.setMeter(me.meter);
      timeFill.style.width = `${(100 * timeLeft(s)) / ROUND_MS}%`;
      shell.counter.textContent = String(Math.ceil(timeLeft(s) / 1000));
      s.f.forEach((f, i) => {
        const pct = Math.max(0, f.hp / f.hpMax);
        bars[i].fill.style.width = `${pct * 100}%`;
        bars[i].fill.classList.toggle("low", pct < 0.3);
        bars[i].pct.textContent = `${Math.ceil(pct * 100)}%`;
      });

      // --- Lukis ---
      const { W, H } = shell.size;
      const L = drawRunScene(g, { W, H, t: now, hour: o.hour, scroll: 0 });
      const track = L.trackY;
      const X = (x: number) => Math.round(ox() + x);
      const Y = (y: number) => Math.round(track - y);

      // Peristiwa → bunyi & kesan
      for (const e of s.events.splice(0)) {
        const att = s.f[e.by], col = ELEM[att.spec.egg] ?? "#FFD84A";
        const target = (1 - e.by) as Side;
        switch (e.type) {
          case "hit": case "crit":
            if (e.by === 0) hits++;
            lungeAt[e.by] = now; flashAt[target] = now;
            sfx(e.type === "crit" ? "crit" : "punch");
            burst(X(e.x), Y(e.y), col, now, e.type === "crit" ? 9 : 5);
            pops.push({ n: e.dmg ?? 0, x: X(e.x), y: Y(e.y) - 8, born: now, col: e.type === "crit" ? "#FFD84A" : "#FFFFFF", big: e.type === "crit" });
            if (e.type === "crit") shake = now;
            break;
          case "block":
            sfx("block"); burst(X(e.x), Y(e.y), "#6EC1F0", now, 4);
            pops.push({ n: e.dmg ?? 0, x: X(e.x), y: Y(e.y) - 8, born: now, col: "#6EC1F0", big: false, text: "block" });
            break;
          case "miss": sfx("whiff"); pops.push({ n: 0, x: X(e.x), y: Y(e.y) - 8, born: now, col: "#FFFFFF", big: false, text: "miss" }); break;
          case "whiff": lungeAt[e.by] = now; sfx("whiff"); break;
          case "shot": muzzleAt[e.by] = now; sfx("shot"); break;
          case "jump": if (e.by === 0) sfx("jump"); break;
          case "super": superAt[e.by] = now; sfx("super"); break;
          case "superHit":
            flashAt[target] = now; shake = now;
            burst(X(e.x), Y(e.y), col, now, 14);
            pops.push({ n: e.dmg ?? 0, x: X(e.x), y: Y(e.y) - 10, born: now, col: "#FFD84A", big: true });
            if (e.by === 0) hits++;
            break;
          case "superReady": if (e.by === 0) sfx("superReady"); break;
          case "ko": sfx("ko"); break;
          case "status": break;
        }
      }

      // Gegaran skrin kecil
      const sh = now - shake < 160 ? Math.round(Math.sin(now / 12) * 1.5) : 0;
      if (sh) g.translate(sh, 0);

      // Petarung
      s.f.forEach((f, i) => {
        const im = imgs[i];
        if (!im) return;
        const pw = im.width * P, ph = im.height * P;
        const lf = (now - lungeAt[i]) / 160;
        const lunge = lf >= 0 && lf < 1 ? Math.round(Math.sin(Math.PI * lf) * 8) * f.facing : 0;
        const bob = f.y === 0 && phase === "fight" && Math.floor((now + i * 150) / 300) % 2 ? -1 : 0;
        const px = X(f.x) - pw / 2 + lunge, py = Y(f.y) - ph + bob;
        // bayang
        const shW = Math.round(pw * 0.6 * Math.max(0.4, 1 - f.y / 60));
        g.globalAlpha = 0.28; g.fillStyle = "#1E1B16"; g.fillRect(X(f.x) - Math.round(shW / 2), track, shW, 2); g.globalAlpha = 1;
        // aura Super bermula
        const sa = now - superAt[i];
        if (sa >= 0 && sa < 260) {
          g.globalAlpha = 0.5; g.fillStyle = ELEM[f.spec.egg] ?? "#FFD84A";
          const r = 4 + sa / 20;
          for (let k = 0; k < 8; k++) g.fillRect(Math.round(X(f.x) + Math.cos(k * 0.785 + sa / 60) * (pw / 2 + r)), Math.round(py + ph / 2 + Math.sin(k * 0.785 + sa / 60) * (ph / 2 + r / 2)), 2, 2);
          g.globalAlpha = 1;
        }
        const fainted = s.over && f.hp <= 0;
        const blink = !fainted && ((f.stunMs > 0 && Math.floor(now / 90) % 2) || (f.invulnMs > 0 && Math.floor(now / 60) % 2));
        if (fainted) g.globalAlpha = Math.max(0.35, 1 - (now - endAt) / 800); // pengsan: pudar, tak hilang
        if (!blink) drawSprite(g, im, Math.round(px), Math.round(py + (fainted ? 2 : 0)), P, f.facing < 0);
        g.globalAlpha = 1;
        if (now - flashAt[i] < 70 && !blink) { // kilat putih bila kena
          g.globalAlpha = 0.7;
          drawSprite(g, silhouette(im, "#FFFFFF"), Math.round(px), Math.round(py), P, f.facing < 0);
          g.globalAlpha = 1;
        }
        if (f.blockMs > 0) {
          const shx = f.facing > 0 ? Math.round(px + pw + 1) : Math.round(px - 4);
          g.globalAlpha = 0.85; g.fillStyle = "#6EC1F0"; g.fillRect(shx, py + 6, 3, ph - 10);
          g.fillStyle = "#FFFFFF"; g.fillRect(f.facing > 0 ? shx : shx + 2, py + 8, 1, ph - 16); g.globalAlpha = 1;
        }
        if (f.stunMs > 0) {
          const a = now / 120; g.fillStyle = "#FFD84A";
          for (let k = 0; k < 3; k++) g.fillRect(Math.round(X(f.x) + Math.cos(a + k * 2.1) * 9), Math.round(py - 4 + Math.sin(a + k * 2.1) * 2), 2, 2);
        }
        // ikon status: titik warna di atas kepala
        f.statuses.forEach((st, k) => {
          const col = st.kind === "dot" ? "#9A4BD8" : st.kind === "slow" ? "#5BBF5A" : st.kind === "blind" ? "#C8C8C8" : st.kind === "thorns" ? "#FFD84A" : "#6EC1F0";
          g.fillStyle = "#1E1B16"; g.fillRect(X(f.x) - 8 + k * 6, py - 10, 5, 5);
          g.fillStyle = col; g.fillRect(X(f.x) - 7 + k * 6, py - 9, 3, 3);
          if (st.kind === "dot" && Math.random() < 0.15) burst(X(f.x), py + ph / 2, col, now, 1);
        });
        // kilat muncung (watak range)
        const mf = now - muzzleAt[i];
        if (mf < 90) {
          const mx = X(f.x) + f.facing * (pw / 2 + 2), my = Y(f.y + 14);
          g.fillStyle = mf < 45 ? "#FFFFFF" : ELEM[f.spec.egg]; g.fillRect(mx, my - 1, 1, 3); g.fillRect(mx - 1, my, 3, 1);
        }
        // kesan Super penuh pada lawan
        const fxIm = fx[i];
        const sf = (now - superAt[i] - 220) / 450;
        if (sf >= 0 && sf < 1) {
          const tg = s.f[1 - i];
          g.globalAlpha = 0.22 * (1 - sf); g.fillStyle = "#FFFFFF"; g.fillRect(0, 0, W, H); g.globalAlpha = 1;
          if (fxIm) g.drawImage(fxIm, Math.floor(sf * 4) * 16, 0, 16, 16, X(tg.x) - 16, Y(tg.y) - 34, 32, 32);
        }
      });

      // Peluru tenaga
      for (const shot of s.shots) {
        const col = ELEM[s.f[shot.from].spec.egg] ?? "#FFD84A";
        const sx = X(shot.x), sy = Y(shot.y);
        const t1 = shot.dir > 0 ? sx - 12 : sx + 10, t2 = shot.dir > 0 ? sx - 7 : sx + 5;
        g.globalAlpha = 0.3; g.fillStyle = col; g.fillRect(t1, sy, 4, 2);
        g.globalAlpha = 0.6; g.fillRect(t2, sy - 1, 4, 2);
        g.globalAlpha = 1; g.fillStyle = "#1E1B16"; g.fillRect(sx - 4, sy - 3, 8, 8);
        g.fillStyle = col; g.fillRect(sx - 3, sy - 2, 6, 6);
        g.fillStyle = "#FFFFFF"; g.fillRect(sx - 1, sy, 2, 2);
      }

      // Percikan & nombor
      for (let i = sparks.length - 1; i >= 0; i--) {
        const sp = sparks[i], age = (now - sp.born) / 1000;
        if (age > 0.35) { sparks.splice(i, 1); continue; }
        g.globalAlpha = age > 0.22 ? 0.5 : 1; g.fillStyle = sp.col;
        g.fillRect(Math.round(sp.x + sp.vx * age), Math.round(sp.y + sp.vy * age + 120 * age * age), 1, 1);
        g.globalAlpha = 1;
      }
      for (let i = pops.length - 1; i >= 0; i--) {
        const p = pops[i], age = now - p.born;
        if (age > 800) { pops.splice(i, 1); continue; }
        g.globalAlpha = age > 550 ? (800 - age) / 250 : 1;
        const y = Math.round(p.y - age / 25);
        if (p.text === "miss") { g.fillStyle = "#FFFFFF"; g.fillRect(p.x - 5, y, 10, 1); g.fillRect(p.x - 3, y + 2, 6, 1); }
        else drawNumber(g, p.n, p.x - 4, y, p.col, p.big ? 2 : 1);
        g.globalAlpha = 1;
      }
      if (sh) g.setTransform(1, 0, 0, 1, 0, 0);

      if (root.isConnected) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  });
}
