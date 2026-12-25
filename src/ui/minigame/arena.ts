// Arena PvP (1v1 & 2v2): server jalankan battle (src/game/arena.ts); fail ini hantar butang & lukis keadaan dari server.
// Arena lebar macam bandar, 3 tingkat papan; pet dilukis saiz asal (skala 1). Pasukan aku sentiasa di kiri (dicermin).
import eggsData from "../../data/eggs.json";
import supersData from "../../data/supers.json";
import { ARENA, ARENA_ROUND_MS, ARENA_W, arenaCpuInput, createArena, NO_ARENA_INPUT, PLATS, stepArena, teamHp, type ArenaState, type Team } from "../../game/arena";
import type { BattleEventType, FighterSpec } from "../../game/battle";
import { creature, petName, type PetState } from "../../game/pet";
import { specFor } from "../../game/pvpCore";
import { t } from "../../i18n";
import { h, setPct, setText } from "../dom";
import { sfx } from "../sound";
import { drawSprite, loadImage, silhouette } from "../sprites";
import { buildBackdrop, drawPlank, moodAt, PARALLAX, type Mood } from "../townArt";
import { createFightControls } from "./controls";
import { PREDICT_STEP_MS, Predictor, SnapBuffer } from "./netsync";
import { countdown, createShell, drawNumber, endCountdown, showResult } from "./shell";

/** Server: 20 tick/s. Input sampai server purata separuh tick sebelum diproses. */
const HALF_TICK_MS = 25;

const ELEM = eggsData.color as Record<string, string>;
const INK = "#1E1B16";
/** Kedalaman jalan di bawah tanah arena (ruang untuk butang). */
const FLOOR = 48;

export interface ArenaFighterInfo { spec: FighterSpec; name: string; user: string; team: Team }
type Snap = {
  ms: number; f: [number, number, number, number, number, number, number, number, string[], number?, number?][];
  sh: [number, number, number, number, number][]; ev: [BattleEventType, number, number, number, number, number][];
};
export interface RemoteArena {
  /** Indeks aku dalam `fighters`. */
  me: number;
  mode: "1v1" | "2v2";
  fighters: ArenaFighterInfo[];
  send(m: { l: boolean; r: boolean; j: boolean; a: boolean; b: boolean; s: boolean; d: boolean }): void;
  quit(): void;
  listen(fn: (m: { t: string } & Record<string, any>) => void): void;
  /** Masa pergi-balik ke server (ms), untuk ramalan pergerakan sendiri. */
  rtt?(): number;
}
export interface ArenaOutcome { won: boolean; draw: boolean; ko: boolean; hits: number }

interface Pop { n: number; x: number; y: number; born: number; col: string; big: boolean; text?: "miss" }
interface Spark { x: number; y: number; vx: number; vy: number; born: number; col: string }

/** Battle dalam arena: PvP (remote, server jadi pengadil) atau lawan CPU (opponent, dijalankan dalam peranti). */
export function playArena(o: { pet: PetState; hour: number; award: (won: boolean) => number | null; remote?: RemoteArena; opponent?: FighterSpec }): Promise<ArenaOutcome | null> {
  return new Promise((resolve) => {
    const local = !o.remote;
    const R: RemoteArena = o.remote ?? {
      me: 0, mode: "1v1",
      fighters: [
        { spec: specFor(o.pet.species, o.pet.level), name: petName(o.pet), user: "", team: 0 },
        { spec: o.opponent!, name: o.opponent!.name, user: "CPU", team: 1 },
      ],
      send: () => {}, quit: () => {}, listen: () => {},
    };
    const s: ArenaState = createArena(R.fighters.map((f) => f.spec), R.fighters.map((f) => f.team));
    const myTeam = R.fighters[R.me].team;
    const mir = myTeam === 1;                       // cermin supaya pasukan aku di kiri
    const MX = (x: number) => (mir ? ARENA_W - x : x);
    const mine = (i: number) => s.f[i].team === myTeam;
    const enemyNames = R.fighters.filter((f) => f.team !== myTeam).map((f) => f.name).join(" & ");
    s.f.forEach((f) => { f.x = MX(f.x); f.facing = (mir ? -f.facing : f.facing) as 1 | -1; });
    let forfeit = false, youLeft = false;
    let phase: "count" | "fight" | "end" | "done" = "count";
    // PvP: pet sendiri diramal dalam peranti (salinan arena "ps", fizik sama), pemain lain diinterpolasi.
    const ps: ArenaState | null = local ? null : createArena(R.fighters.map((f) => f.spec), R.fighters.map((f) => f.team));
    if (ps) ps.f.forEach((f, i) => { f.x = s.f[i].x; f.facing = s.f[i].facing; });
    const buf = new SnapBuffer(), pred = new Predictor();
    let mySlow = 0, mySuperMs = 0, shotsAt = 0; // dari server: untuk ramalan & peluru
    const lag = () => (R.rtt?.() ?? 100) + HALF_TICK_MS;
    if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__arena = { s, ps }; // ujian dalam browser sahaja

    R.listen((m) => {
      if (phase === "done") return;
      if (m.t === "pvp_s") {
        const snap = m as unknown as Snap;
        const now = performance.now();
        s.ms = snap.ms;
        snap.f.forEach((src, i) => {
          const f = s.f[i];
          if (i !== R.me || !ps) { f.y = src[1]; f.facing = (mir ? -src[2] : src[2]) as 1 | -1; }
          f.hp = src[3]; f.meter = src[4]; f.stunMs = src[5]; f.invulnMs = src[6]; f.blockMs = src[7];
          f.statuses = src[8].map((kind) => ({ kind: kind as never, value: 0, ms: 0 }));
        });
        buf.push(snap.ms, snap.f.map((src) => ({ x: MX(src[0]), y: src[1] })), now);
        if (ps) { // betulkan ramalan pet sendiri ikut server
          const pm = ps.f[R.me], src = snap.f[R.me];
          mySlow = src[9] ?? 0; mySuperMs = src[10] ?? 0;
          pred.reconcile(now, lag(), MX(src[0]), src[1], pm);
        }
        // Peluru bergerak setempat antara keadaan server (lihat frame); `base` = x asal dalam keadaan ini
        shotsAt = snap.ms;
        s.shots = snap.sh.map(([id, from, x, y, dir]) => ({ id, from, x: MX(x), y, base: MX(x), dir: (mir ? -dir : dir) as 1 | -1, travelled: 0 }));
        for (const [type, by, x, y, dmg, to] of snap.ev) s.events.push({ type, by, to: to >= 0 ? to : undefined, x: MX(x), y, dmg });
        if (phase === "count") { phase = "fight"; endCountdown(banner); } // server mula dulu: jangan tinggalkan "1" di skrin
      } else if (m.t === "pvp_end") {
        s.over = true;
        s.winner = m.winner === "draw" || m.winner === null ? "draw" : (m.winner as Team);
        forfeit = m.koBy === "forfeit"; youLeft = m.you === "left";
        s.koBy = m.koBy === "time" ? "time" : "ko";
        if (phase !== "end") {
          phase = "end"; endAt = performance.now();
          banner.textContent = s.winner === myTeam && forfeit ? t("pvp.forfeitBanner") : s.koBy === "ko" ? t("fight.ko") : t("battle.time");
        }
      }
    });

    const shell = createShell({
      title: local ? t("battle.title") : R.mode === "2v2" ? t("pvp.title2") : t("pvp.title"), counterIcon: "⏱",
      hint: local ? t("battle.arenaHint", { name: enemyNames }) : t("pvp.arenaHint"),
      onQuit: () => finish(true), fit: [120, 164],
      ...(local ? {} : { keepLandscape: true, track: "pvp" as const, after: "town" as const }),
    });
    const { root, g, banner, hint, timeFill } = shell;
    shell.counter.textContent = String(Math.ceil(ARENA_ROUND_MS / 1000));

    // Bar HP: pasukan aku di kiri, musuh di kanan
    const bar = (i: number) => {
      const fill = h("div", { class: "fill" });
      const el = h("div", { class: `fighter-bar${i === R.me ? " me" : ""}${mine(i) ? "" : " side1"}` },
        h("div", { class: "row between" }, h("strong", {}, R.fighters[i].name), h("span", { class: "pct" }, "")),
        h("div", { class: "bar hp" }, fill));
      return { el, fill, pct: el.querySelector(".pct") as HTMLElement };
    };
    const bars = s.f.map((_, i) => bar(i));
    const col = (ally: boolean) => h("div", { class: "team-col" }, ...s.f.map((_, i) => i).filter((i) => mine(i) === ally).map((i) => bars[i].el));
    root.querySelector(".run-hud")!.after(h("div", { class: `battle-bars${R.mode === "2v2" ? " duo" : ""}` }, col(true), h("span", { class: "vs" }, "VS"), col(false)));

    const me = s.f[R.me];
    const ctl = createFightControls(shell.controls, { canBlock: me.canBlock, canDown: true, onQuit: () => finish(true) });
    shell.controls.classList.add("arena-controls");

    // --- Aset ---
    const imgs: (HTMLImageElement | null)[] = s.f.map(() => null);
    const fx: (HTMLImageElement | null)[] = s.f.map(() => null);
    s.f.forEach((f, i) => {
      loadImage(creature(f.spec.id).sprite.right).then((im) => (imgs[i] = im));
      if (f.fullSuper && f.spec.superName) loadImage(supersData.supers[f.spec.superName as keyof typeof supersData.supers].fx).then((im) => (fx[i] = im));
    });

    // --- State visual ---
    const t0 = performance.now();
    let last = t0, endAt = 0, hits = 0, lastSent = "";
    const lungeAt = s.f.map(() => -1e9), flashAt = s.f.map(() => -1e9), superAt = s.f.map(() => -1e9), muzzleAt = s.f.map(() => -1e9);
    const superTo = s.f.map(() => -1);
    const pops: Pop[] = [];
    const sparks: Spark[] = [];
    let shake = 0, shakeAmp = 1, shakeMs = 160, flashScreen = -1e9, cam = 0;
    // Kesan tambahan: libasan melee, bintang hentaman, gelang tenaga (super), garisan super ke sasaran
    type Slash = { x: number; y: number; dir: number; born: number; col: string; big: boolean; miss: boolean };
    type Star = { x: number; y: number; born: number; col: string; size: number };
    type Ring = { x: number; y: number; born: number; col: string; max: number; ms: number };
    type Beam = { x1: number; y1: number; x2: number; y2: number; born: number; col: string };
    const slashes: Slash[] = [], stars: Star[] = [], rings: Ring[] = [], beams: Beam[] = [];
    const quake = (now: number, amp: number, ms: number) => { shake = now; shakeAmp = amp; shakeMs = ms; };
    const mood: Mood = moodAt(o.hour);
    let backdrop: HTMLCanvasElement | null = null, backKey = "";

    const burst = (x: number, y: number, c: string, now: number, n: number) => {
      for (let i = 0; i < n; i++) {
        const ang = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.5, sp = 20 + Math.random() * 35;
        sparks.push({ x, y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, born: now, col: i % 3 === 0 ? "#FFFFFF" : c });
      }
    };

    function finish(quit: boolean) {
      if (phase === "done") return;
      phase = "done";
      ctl.dispose();
      if (quit) { R.quit(); shell.close(); resolve(null); return; }
      const won = s.winner === myTeam, draw = s.winner === "draw";
      const exp = o.award(won);
      const myPct = Math.ceil(100 * teamHp(s, myTeam)), foePct = Math.ceil(100 * teamHp(s, (1 - myTeam) as Team));
      showResult(shell, {
        score: won ? 1 : 0, big: won ? t("battle.winBig") : draw ? t("battle.drawBig") : t("battle.loseBig"),
        title: won ? t("battle.win", { name: enemyNames }) : draw ? t("battle.draw") : t("battle.lose", { name: enemyNames }),
        exp,
        lines: [
          R.mode === "2v2" ? t("pvp.teamHpLine", { me: myPct, foe: foePct }) : t("battle.hpLine", { me: myPct, foe: foePct }),
          t("fight.hitsLine", { n: hits }),
          s.koBy === "time" ? t("battle.timeUp") : "",
          forfeit ? (youLeft ? t("pvp.youLeft") : won ? t("pvp.foeLeft") : "") : "",
        ].filter(Boolean),
      }, () => { shell.close(); resolve({ won, draw, ko: s.koBy === "ko", hits }); });
    }

    function frame(now: number) {
      const simMs = Math.min(250, now - last), dtMs = Math.min(50, simMs); // simMs: ramalan kekal ikut masa sebenar walau bingkai tersekat
      last = now;
      if (phase === "count" && countdown(banner, t0, now)) phase = "fight";
      const inp = ctl.take();
      const out = me.hp <= 0 && phase === "fight";
      ctl.setEnabled(phase === "fight" && !out);
      if (local && phase === "fight") {
        hint.classList.toggle("fade", s.ms > 3500);
        stepArena(s, [inp, arenaCpuInput(s, 1, dtMs, Math.random)], dtMs, Math.random);
        if (s.over) { phase = "end"; endAt = now; banner.textContent = s.koBy === "ko" ? t("fight.ko") : t("battle.time"); }
      } else if (phase === "fight" && !out) {
        hint.classList.toggle("fade", s.ms > 3500);
        const key = `${+inp.left}${+inp.right}`;
        if (key !== lastSent || inp.jump || inp.attack || inp.block || inp.super || inp.down) {
          lastSent = key;
          R.send({ l: mir ? inp.right : inp.left, r: mir ? inp.left : inp.right, j: inp.jump, a: inp.attack, b: inp.block, s: inp.super, d: inp.down });
        }
      }
      if (out) { setText(hint, t("pvp.youreOut")); hint.classList.remove("fade"); }
      if (!local) {
        // Pemain lain (dan aku bila tak boleh gerak): interpolasi antara keadaan server
        s.f.forEach((f, i) => { const p = buf.sample(i, now); if (p) { f.x = p.x; f.y = p.y; } });
        if (ps && phase === "fight" && !out) {
          // Ramal pet sendiri: langkah arena salinan dengan input gerak aku sahaja (serangan tetap diputuskan server)
          ps.f.forEach((f, i) => {
            const src = s.f[i];
            f.hp = src.hp;
            if (i === R.me) { f.stunMs = src.stunMs; f.superMs = mySuperMs > 0 ? 1e6 : 0; f.statuses = mySlow ? [{ kind: "slow", value: mySlow, ms: 1e6 }] : []; return; }
            f.x = src.x; f.y = src.y; f.vy = 0; f.stunMs = 0; f.statuses = [];
          });
          ps.over = false; ps.shots = [];
          const mv = { ...NO_ARENA_INPUT, left: inp.left, right: inp.right, jump: inp.jump, down: inp.down };
          const n = Math.max(1, Math.round(simMs / PREDICT_STEP_MS));
          for (let k = 0; k < n; k++) {
            const step = k ? { ...NO_ARENA_INPUT, left: inp.left, right: inp.right } : mv;
            ps.over = false;
            stepArena(ps, ps.f.map((_, i) => (i === R.me ? step : NO_ARENA_INPUT)), simMs / n, Math.random);
          }
          for (const e of ps.events.splice(0)) if (e.type === "jump" && e.by === R.me) sfx("jump"); // bunyi terus, tanpa tunggu server
          const pm = ps.f[R.me];
          pm.x = Math.min(ARENA_W - ARENA.combat.bodyWidth / 2, Math.max(ARENA.combat.bodyWidth / 2, pm.x + pred.step(simMs)));
          pred.record(now, pm.x, pm.y);
          me.x = pm.x; me.y = pm.y; me.facing = pm.facing;
        }
        // Peluru: gerak setempat antara keadaan server supaya tak tersentak
        const shotAge = Math.min(150, Math.max(0, buf.serverNow(now) - shotsAt));
        for (const shot of s.shots) shot.x = shot.base + shot.dir * ARENA.combat.shotSpeed * (shotAge / 1000);
      }
      if (phase === "end" && now - endAt > 1400) finish(false);
      ctl.setMeter(me.meter);
      const left = Math.max(0, ARENA_ROUND_MS - s.ms);
      setPct(timeFill, (100 * left) / ARENA_ROUND_MS);
      setText(shell.counter, String(Math.ceil(left / 1000)));
      s.f.forEach((f, i) => {
        const pct = Math.max(0, f.hp / f.hpMax);
        setPct(bars[i].fill, pct * 100);
        bars[i].fill.classList.toggle("low", pct < 0.3);
        setText(bars[i].pct, f.hp <= 0 ? "K.O." : `${Math.ceil(pct * 100)}%`);
        bars[i].el.classList.toggle("ko", f.hp <= 0);
      });

      // --- Kamera & latar ---
      const { W, H } = shell.size;
      const GY = H - FLOOR;
      const target = W >= ARENA_W ? -(W - ARENA_W) / 2 : Math.min(ARENA_W - W, Math.max(0, me.x - W / 2));
      cam += (target - cam) * Math.min(1, dtMs / 120);
      if (Math.abs(target - cam) > 80) cam = target;
      const X = (x: number) => Math.round(x - cam);
      const Y = (y: number) => Math.round(GY - y);
      const bodyY = (i: number) => Y(s.f[i].y) - Math.round((imgs[i]?.height ?? 16) / 2);
      const bk = `${W}:${H}`;
      if (bk !== backKey) { backdrop = buildBackdrop(mood, W + 40, H - FLOOR + 14); backKey = bk; }
      g.clearRect(0, 0, W, H);
      g.drawImage(backdrop!, -Math.round(Math.max(0, cam) * PARALLAX) - 20, 0);
      // Jalan & kaki lima (seperti bandar), tepi arena bertiang
      const night = mood === "night";
      g.fillStyle = "#D9CBB0"; g.fillRect(0, GY, W, 4);
      g.fillStyle = "#B8A88A"; for (let x = -((Math.round(cam) % 8) + 8) % 8; x < W; x += 8) g.fillRect(x, GY, 1, 4);
      g.fillStyle = INK; g.fillRect(0, GY, W, 1);
      g.fillStyle = night ? "#3A3742" : "#5A5560"; g.fillRect(0, GY + 4, W, H - GY - 4);
      g.fillStyle = "#F4E3BE"; for (let x = -((Math.round(cam) % 14) + 14) % 14 + 4; x < W; x += 14) g.fillRect(x, GY + 9, 6, 1);
      for (const ex of [0, ARENA_W]) {
        const px = X(ex) + (ex ? 0 : -4);
        g.fillStyle = INK; g.fillRect(px, GY - 40, 4, 40);
        g.fillStyle = "#E0453A"; g.fillRect(px + 1, GY - 39, 2, 38);
        for (let y = GY - 36; y < GY; y += 8) { g.fillStyle = "#FFFFFF"; g.fillRect(px + 1, y, 2, 3); }
      }
      for (const p of PLATS) {
        drawPlank(g, X(MX(p.x + (mir ? p.w : 0))), Y(p.h), p.w, mood);
        g.fillStyle = "rgba(30,27,22,0.35)"; // tiang sokongan
        g.fillRect(X(MX(p.x + (mir ? p.w : 0))) + 4, Y(p.h) + 7, 2, p.h - 7);
        g.fillRect(X(MX(p.x + (mir ? p.w : 0))) + p.w - 6, Y(p.h) + 7, 2, p.h - 7);
      }

      // Peristiwa → bunyi & kesan
      for (const e of s.events.splice(0)) {
        const att = s.f[e.by], c = ELEM[att?.spec.egg] ?? "#FFD84A";
        const mineHit = e.by === R.me;
        switch (e.type) {
          case "hit": case "crit":
            if (mineHit) hits++;
            lungeAt[e.by] = now; if (e.to !== undefined) flashAt[e.to] = now;
            if (att && !att.ranged) slashes.push({ x: X(att.x), y: bodyY(e.by), dir: att.facing, born: now, col: c, big: e.type === "crit", miss: false });
            stars.push({ x: X(e.x), y: Y(e.y), born: now, col: e.type === "crit" ? "#FFD84A" : "#FFFFFF", size: e.type === "crit" ? 9 : 6 });
            sfx(e.type === "crit" ? "crit" : "punch");
            burst(X(e.x), Y(e.y), c, now, e.type === "crit" ? 7 : 4);
            pops.push({ n: e.dmg ?? 0, x: X(e.x), y: Y(e.y) - 6, born: now, col: e.type === "crit" ? "#FFD84A" : "#FFFFFF", big: e.type === "crit" });
            if (e.type === "crit" && (mineHit || e.to === R.me)) quake(now, 1, 180);
            break;
          case "block": sfx("block"); burst(X(e.x), Y(e.y), "#6EC1F0", now, 3);
            pops.push({ n: e.dmg ?? 0, x: X(e.x), y: Y(e.y) - 6, born: now, col: "#6EC1F0", big: false }); break;
          case "miss": sfx("whiff"); pops.push({ n: 0, x: X(e.x), y: Y(e.y) - 6, born: now, col: "#FFFFFF", big: false, text: "miss" }); break;
          case "whiff":
            lungeAt[e.by] = now; if (mineHit) sfx("whiff");
            if (att) slashes.push({ x: X(att.x), y: bodyY(e.by), dir: att.facing, born: now, col: c, big: false, miss: true });
            break;
          case "shot": muzzleAt[e.by] = now; sfx("shot"); break;
          case "jump": if (mineHit && local) sfx("jump"); break; // PvP: bunyi lompat aku dimainkan terus semasa ramalan
          case "super":
            superAt[e.by] = now; sfx("super"); flashScreen = now;
            if (att) { rings.push({ x: X(att.x), y: bodyY(e.by), born: now, col: c, max: 22, ms: 380 }); rings.push({ x: X(att.x), y: bodyY(e.by), born: now + 120, col: "#FFFFFF", max: 14, ms: 300 }); }
            break;
          case "superHit":
            if (e.to !== undefined) { flashAt[e.to] = now; superTo[e.by] = e.to; }
            quake(now, 2, 380); flashScreen = now; burst(X(e.x), Y(e.y), c, now, 16);
            if (att) beams.push({ x1: X(att.x), y1: bodyY(e.by), x2: X(e.x), y2: Y(e.y), born: now, col: c });
            rings.push({ x: X(e.x), y: Y(e.y), born: now, col: c, max: 28, ms: 420 }, { x: X(e.x), y: Y(e.y), born: now + 90, col: "#FFFFFF", max: 18, ms: 320 });
            stars.push({ x: X(e.x), y: Y(e.y), born: now, col: "#FFFFFF", size: 13 });
            pops.push({ n: e.dmg ?? 0, x: X(e.x), y: Y(e.y) - 8, born: now, col: "#FFD84A", big: true });
            if (mineHit) hits++;
            break;
          case "superReady": if (mineHit) sfx("superReady"); break;
          case "ko": sfx("ko"); burst(X(e.x), Y(e.y) - 8, "#FFFFFF", now, 10); break;
          default: break;
        }
      }

      const sh = now - shake < shakeMs ? Math.round(Math.sin(now / 12) * shakeAmp) : 0;
      if (sh) g.translate(sh, 0);

      // Petarung (yang K.O. dilukis dahulu, pudar)
      const order = s.f.map((_, i) => i).sort((a, b) => (s.f[a].hp > 0 ? 1 : 0) - (s.f[b].hp > 0 ? 1 : 0) || (a === R.me ? 1 : b === R.me ? -1 : 0));
      for (const i of order) {
        const f = s.f[i], im = imgs[i];
        if (!im) continue;
        const pw = im.width, ph = im.height;
        const lf = (now - lungeAt[i]) / 160;
        const lunge = lf >= 0 && lf < 1 ? Math.round(Math.sin(Math.PI * lf) * 4) * f.facing : 0;
        const ko = f.hp <= 0;
        const bob = !ko && phase === "fight" && Math.floor((now + i * 150) / 300) % 2 ? -1 : 0;
        const px = X(f.x) - Math.round(pw / 2) + lunge, py = Y(f.y) - ph + bob;
        // bayang pada permukaan bawah
        const floorH = PLATS.filter((p) => p.h <= f.y + 0.5 && Math.abs(MX(p.x + p.w / 2) - f.x) < p.w / 2 + 4).reduce((a, p) => Math.max(a, p.h), 0);
        const shW = Math.max(4, Math.round(pw * 0.6 * Math.max(0.4, 1 - (f.y - floorH) / 50)));
        g.globalAlpha = 0.28; g.fillStyle = INK; g.fillRect(X(f.x) - Math.round(shW / 2), Y(floorH) - 1, shW, 2); g.globalAlpha = 1;
        if (ko) {
          g.globalAlpha = 0.4;
          drawSprite(g, silhouette(im, "#6A6460"), px, py + 2, 1, f.facing < 0);
          g.globalAlpha = 1;
          continue;
        }
        const sa = now - superAt[i];
        if (sa >= 0 && sa < 260) {
          g.globalAlpha = 0.5; g.fillStyle = ELEM[f.spec.egg] ?? "#FFD84A";
          const r = 2 + sa / 30;
          for (let q = 0; q < 8; q++) g.fillRect(Math.round(X(f.x) + Math.cos(q * 0.785 + sa / 60) * (pw / 2 + r)), Math.round(py + ph / 2 + Math.sin(q * 0.785 + sa / 60) * (ph / 2 + r / 2)), 1, 1);
          g.globalAlpha = 1;
        }
        const blink = (f.stunMs > 0 && Math.floor(now / 90) % 2) || (f.invulnMs > 0 && Math.floor(now / 60) % 2);
        if (!blink) drawSprite(g, im, px, py, 1, f.facing < 0);
        if (now - flashAt[i] < 70 && !blink) { g.globalAlpha = 0.7; drawSprite(g, silhouette(im, "#FFFFFF"), px, py, 1, f.facing < 0); g.globalAlpha = 1; }
        if (f.blockMs > 0) {
          const bx = f.facing > 0 ? px + pw + 1 : px - 3;
          g.globalAlpha = 0.85; g.fillStyle = "#6EC1F0"; g.fillRect(bx, py + 3, 2, ph - 5); g.globalAlpha = 1;
        }
        if (f.stunMs > 0) {
          const a = now / 120; g.fillStyle = "#FFD84A";
          for (let q = 0; q < 3; q++) g.fillRect(Math.round(X(f.x) + Math.cos(a + q * 2.1) * 6), Math.round(py - 3 + Math.sin(a + q * 2.1) * 1.5), 1, 1);
        }
        // HP kecil di atas kepala: hijau = pasukan aku, merah = musuh; anak panah kuning = aku
        const hpW = 14, hx = X(f.x) - hpW / 2, hy = py - 5;
        g.fillStyle = INK; g.fillRect(hx - 1, hy - 1, hpW + 2, 4);
        g.fillStyle = "#3A352D"; g.fillRect(hx, hy, hpW, 2);
        g.fillStyle = mine(i) ? "#5BBF5A" : "#E0453A"; g.fillRect(hx, hy, Math.max(1, Math.round(hpW * f.hp / f.hpMax)), 2);
        if (i === R.me) {
          g.fillStyle = INK; g.fillRect(X(f.x) - 3, hy - 6, 7, 1); g.fillRect(X(f.x) - 2, hy - 5, 5, 1); g.fillRect(X(f.x) - 1, hy - 4, 3, 1);
          g.fillStyle = "#FFD84A"; g.fillRect(X(f.x) - 2, hy - 6, 5, 1); g.fillRect(X(f.x) - 1, hy - 5, 3, 1);
        }
        f.statuses.forEach((st, q) => {
          const c = st.kind === "dot" ? "#9A4BD8" : st.kind === "slow" ? "#5BBF5A" : st.kind === "blind" ? "#C8C8C8" : st.kind === "thorns" ? "#FFD84A" : "#6EC1F0";
          g.fillStyle = INK; g.fillRect(hx + hpW + 2 + q * 4, hy - 1, 3, 3);
          g.fillStyle = c; g.fillRect(hx + hpW + 3 + q * 4, hy, 1, 1);
        });
        const mf = now - muzzleAt[i];
        if (mf < 90) {
          const mx = X(f.x) + f.facing * (pw / 2 + 1), my = Y(f.y + 7);
          g.fillStyle = mf < 45 ? "#FFFFFF" : ELEM[f.spec.egg]; g.fillRect(mx, my - 1, 1, 3); g.fillRect(mx - 1, my, 3, 1);
        }
        const fxIm = fx[i], sf = (now - superAt[i] - 220) / 450;
        if (sf >= 0 && sf < 1 && superTo[i] >= 0) {
          const tg = s.f[superTo[i]];
          if (fxIm) g.drawImage(fxIm, Math.floor(sf * 4) * 16, 0, 16, 16, X(tg.x) - 8, Y(tg.y) - 20, 16, 16);
        }
      }

      // Peluru tenaga
      for (const shot of s.shots) {
        const c = ELEM[s.f[shot.from]?.spec.egg] ?? "#FFD84A";
        const sx = X(shot.x), sy = Y(shot.y);
        g.globalAlpha = 0.6; g.fillStyle = c; g.fillRect(shot.dir > 0 ? sx - 10 : sx + 4, sy - 1, 7, 3);
        g.globalAlpha = 0.3; g.fillRect(shot.dir > 0 ? sx - 15 : sx + 11, sy, 5, 1); g.globalAlpha = 1;
        g.fillStyle = INK; g.fillRect(sx - 3, sy - 2, 7, 5); g.fillRect(sx - 2, sy - 3, 5, 7);
        g.fillStyle = c; g.fillRect(sx - 2, sy - 1, 5, 3); g.fillRect(sx - 1, sy - 2, 3, 5);
        g.fillStyle = "#FFFFFF"; g.fillRect(sx - 1, sy - 1, 2, 2);
      }

      // Garisan tenaga super (penyerang → sasaran)
      for (let i = beams.length - 1; i >= 0; i--) {
        const b = beams[i], a = (now - b.born) / 260;
        if (a >= 1) { beams.splice(i, 1); continue; }
        const n = Math.max(1, Math.round(Math.hypot(b.x2 - b.x1, b.y2 - b.y1)));
        for (let k = 0; k <= n; k++) {
          const px = Math.round(b.x1 + (b.x2 - b.x1) * k / n), py = Math.round(b.y1 + (b.y2 - b.y1) * k / n);
          g.globalAlpha = 1 - a; g.fillStyle = b.col; g.fillRect(px, py - 2, 1, 5);
          g.fillStyle = "#FFFFFF"; g.fillRect(px, py - 1, 1, 3);
        }
        g.globalAlpha = 1;
      }
      // Gelang tenaga (super) mengembang
      for (let i = rings.length - 1; i >= 0; i--) {
        const r = rings[i], a = (now - r.born) / r.ms;
        if (a >= 1) { rings.splice(i, 1); continue; }
        if (a < 0) continue;
        const rad = 3 + (r.max - 3) * Math.sqrt(a), pts = Math.round(rad * 3);
        g.globalAlpha = 1 - a; g.fillStyle = r.col;
        for (let k = 0; k < pts; k++) {
          const ang = (k / pts) * Math.PI * 2;
          g.fillRect(Math.round(r.x + Math.cos(ang) * rad), Math.round(r.y + Math.sin(ang) * rad * 0.8), a < 0.5 ? 2 : 1, a < 0.5 ? 2 : 1);
        }
        g.globalAlpha = 1;
      }
      // Libasan melee: lengkok bulan sabit tebal di depan penyerang (warna elemen, teras putih)
      for (let i = slashes.length - 1; i >= 0; i--) {
        const sl = slashes[i], a = (now - sl.born) / 200;
        if (a >= 1) { slashes.splice(i, 1); continue; }
        const rad = sl.big ? 14 : 11, sweep = Math.min(1, a * 2.5);
        const from = -1.2, to = -1.2 + 2.4 * sweep; // atas → bawah
        const fade = a < 0.45 ? 1 : 1 - (a - 0.45) / 0.55;
        for (let ang = from; ang <= to; ang += 0.07) {
          const mid = Math.sin(((ang - from) / 2.4) * Math.PI); // tebal di tengah, tirus di hujung
          const th = Math.max(1, Math.round((sl.big ? 4 : 3) * mid));
          for (let k = 0; k < th; k++) {
            const r = rad - k;
            const px = Math.round(sl.x + sl.dir * (3 + Math.cos(ang) * r)), py = Math.round(sl.y + Math.sin(ang) * r);
            g.globalAlpha = (sl.miss ? 0.55 : 1) * fade;
            g.fillStyle = k === 0 ? INK : k === 1 && th > 2 ? "#FFFFFF" : sl.col;
            if (k === 0 && sl.miss) g.fillStyle = sl.col;
            g.fillRect(px, py, 1, 1);
          }
        }
        g.globalAlpha = 1;
      }
      // Bintang hentaman
      for (let i = stars.length - 1; i >= 0; i--) {
        const st = stars[i], a = (now - st.born) / 150;
        if (a >= 1) { stars.splice(i, 1); continue; }
        const r = Math.round(st.size * (0.5 + a * 0.5)), d = Math.round(r * 0.6);
        g.globalAlpha = 1 - a * 0.6; g.fillStyle = INK;
        g.fillRect(st.x - r - 1, st.y - 1, 2 * r + 3, 3); g.fillRect(st.x - 1, st.y - r - 1, 3, 2 * r + 3);
        g.fillStyle = st.col;
        g.fillRect(st.x - r, st.y, 2 * r + 1, 1); g.fillRect(st.x, st.y - r, 1, 2 * r + 1);
        for (let k = 1; k <= d; k++) { g.fillRect(st.x - k, st.y - k, 1, 1); g.fillRect(st.x + k, st.y - k, 1, 1); g.fillRect(st.x - k, st.y + k, 1, 1); g.fillRect(st.x + k, st.y + k, 1, 1); }
        g.fillStyle = "#FFFFFF"; g.fillRect(st.x - 1, st.y - 1, 3, 3);
        g.globalAlpha = 1;
      }

      for (let i = sparks.length - 1; i >= 0; i--) {
        const sp = sparks[i], age = (now - sp.born) / 1000;
        if (age > 0.35) { sparks.splice(i, 1); continue; }
        g.globalAlpha = age > 0.22 ? 0.5 : 1; g.fillStyle = sp.col;
        g.fillRect(Math.round(sp.x + sp.vx * age), Math.round(sp.y + sp.vy * age + 100 * age * age), 1, 1);
        g.globalAlpha = 1;
      }
      for (let i = pops.length - 1; i >= 0; i--) {
        const p = pops[i], age = now - p.born;
        if (age > 800) { pops.splice(i, 1); continue; }
        g.globalAlpha = age > 550 ? (800 - age) / 250 : 1;
        const y = Math.round(p.y - age / 30);
        if (p.text === "miss") { g.fillStyle = "#FFFFFF"; g.fillRect(p.x - 4, y, 8, 1); g.fillRect(p.x - 2, y + 2, 4, 1); }
        else drawNumber(g, p.n, p.x - 3, y, p.col, 1);
        g.globalAlpha = 1;
      }
      if (sh) g.setTransform(1, 0, 0, 1, 0, 0);
      // Kilat skrin semasa super
      const fl = (now - flashScreen) / 160;
      if (fl >= 0 && fl < 1) { g.globalAlpha = 0.45 * (1 - fl); g.fillStyle = "#FFFFFF"; g.fillRect(0, 0, g.canvas.width, g.canvas.height); g.globalAlpha = 1; }

      if (root.isConnected) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  });
}
