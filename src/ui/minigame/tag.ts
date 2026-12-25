// Kejar-kejar (tag): 2–4 pemain dalam arena bandar, 60 saat. Yang ada tanda "IT" bila masa tamat = kalah.
// Online: server jalankan src/game/tag.ts dan hantar keadaan; fail ini hantar butang & lukis.
// Latihan: lawan 3 CPU dalam peranti (enjin yang sama).
import { ARENA, ARENA_W, PLATS } from "../../game/arena";
import { creature, petName, type PetState } from "../../game/pet";
import { createTag, NO_TAG_INPUT, stepTag, TAG_ROUND_MS, tagCpuInput, type TagState } from "../../game/tag";
import { PREDICT_STEP_MS, Predictor, SnapBuffer } from "./netsync";
import { t } from "../../i18n";
import { h, setPct, setText } from "../dom";
import { sfx } from "../sound";
import { drawSprite, loadImage, silhouette } from "../sprites";
import { buildBackdrop, drawPlank, moodAt, PARALLAX, type Mood } from "../townArt";
import { createFightControls } from "./controls";
import { countdown, createShell, endCountdown, showResult } from "./shell";

const INK = "#1E1B16";
const FLOOR = 48;

export interface TagPlayerInfo { species: string; name: string; user: string }
export interface RemoteTag {
  me: number;
  players: TagPlayerInfo[];
  it: number;
  send(m: { l: boolean; r: boolean; j: boolean; d: boolean }): void;
  quit(): void;
  listen(fn: (m: { t: string } & Record<string, any>) => void): void;
  /** Masa pergi-balik ke server (ms), untuk ramalan pergerakan sendiri. */
  rtt?(): number;
}
export interface TagOutcome { lost: boolean; timesIt: number }

const CPU_SPECIES = ["bubbu", "sparkcik", "sproutcuk", "cetarzap"];

export function playTag(o: { pet: PetState; hour: number; award: () => number | null; remote?: RemoteTag }): Promise<TagOutcome | null> {
  return new Promise((resolve) => {
    const local = !o.remote;
    const R: RemoteTag = o.remote ?? (() => {
      const cpus = CPU_SPECIES.filter((sp) => sp !== o.pet.species).slice(0, 3);
      return {
        me: 0, it: -1,
        players: [{ species: o.pet.species, name: petName(o.pet), user: "" }, ...cpus.map((sp) => ({ species: sp, name: creature(sp).name, user: "CPU" }))],
        send: () => {}, quit: () => {}, listen: () => {},
      };
    })();
    const s: TagState = createTag(R.players.length, Math.random);
    if (R.it >= 0) { s.f[s.it].freezeMs = 0; s.it = R.it; s.tagged = s.f.map((_, i) => (i === R.it ? 1 : 0)); }
    let phase: "count" | "play" | "end" | "done" = "count";
    let forfeit = false, youLeft = false;

    // Online: pet sendiri diramal dalam peranti (salinan "ps", fizik sama), pemain lain diinterpolasi.
    const ps: TagState | null = local ? null : createTag(R.players.length, () => 0);
    if (ps) ps.f.forEach((f, i) => { f.x = s.f[i].x; f.facing = s.f[i].facing; f.freezeMs = 0; });
    const buf = new SnapBuffer(), pred = new Predictor();
    const lag = () => (R.rtt?.() ?? 100) + 25; // + separuh tick server (20/s)
    if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__tag = { s, ps }; // ujian dalam browser sahaja

    R.listen((m) => {
      if (phase === "done") return;
      if (m.t === "pvp_s") {
        const now = performance.now();
        s.ms = m.ms;
        if (m.it !== s.it) s.tagged[m.it] = (s.tagged[m.it] ?? 0) + 1;
        s.it = m.it;
        const fs = m.f as [number, number, number, number, number][];
        fs.forEach(([, y, facing, freeze, out], i) => {
          const f = s.f[i]; f.freezeMs = freeze; f.out = !!out;
          if (i !== R.me || !ps) { f.y = y; f.facing = facing as 1 | -1; }
        });
        buf.push(m.ms, fs.map(([x, y]) => ({ x, y })), now);
        if (ps) { // betulkan ramalan pet sendiri ikut server
          const pm = ps.f[R.me], [sx, sy] = fs[R.me];
          pred.reconcile(now, lag(), sx, sy, pm);
        }
        for (const [type, by, x, y, to] of m.ev as [string, number, number, number, number][]) s.events.push({ type: type as "tag", by, x, y, to: to >= 0 ? to : undefined });
        if (phase === "count") { phase = "play"; endCountdown(banner); } // server mula dulu: jangan tinggalkan "1" di skrin
      } else if (m.t === "pvp_end") {
        s.over = true; s.loser = m.loser ?? null;
        forfeit = m.koBy === "forfeit"; youLeft = m.you === "left";
        if (phase !== "end") { phase = "end"; endAt = performance.now(); banner.textContent = t("tag.timeUp"); }
      }
    });

    const shell = createShell({
      title: local ? t("tag.titleCpu") : t("tag.title"), counterIcon: "⏱", hint: t("tag.hint"),
      onQuit: () => finish(true), fit: [120, 164],
      ...(local ? {} : { keepLandscape: true, track: "pvp" as const, after: "town" as const }),
    });
    const { root, g, banner, hint, timeFill } = shell;
    shell.counter.textContent = String(Math.ceil(TAG_ROUND_MS / 1000));
    const itLine = h("div", { class: "card tag-it" });
    root.querySelector(".run-hud")!.after(itLine);

    const ctl = createFightControls(shell.controls, { canBlock: false, canDown: true, moveOnly: true, onQuit: () => finish(true) });
    shell.controls.classList.add("arena-controls");

    const imgs: (HTMLImageElement | null)[] = s.f.map(() => null);
    R.players.forEach((p, i) => { try { loadImage(creature(p.species).sprite.right).then((im) => (imgs[i] = im)); } catch { /* spesies tak dikenali */ } });

    const t0 = performance.now();
    let last = t0, endAt = 0, lastSent = "", cam = 0, flashAt = -1e9;
    const mood: Mood = moodAt(o.hour);
    let backdrop: HTMLCanvasElement | null = null, backKey = "";
    const me = s.f[R.me];
    const rings: { x: number; y: number; born: number }[] = [];

    function finish(quit: boolean) {
      if (phase === "done") return;
      phase = "done";
      ctl.dispose();
      if (quit) { R.quit(); shell.close(); resolve(null); return; }
      const lost = s.loser === R.me;
      const exp = o.award();
      const loserName = s.loser !== null ? R.players[s.loser]?.name ?? "?" : "?";
      showResult(shell, {
        score: lost ? 0 : 1,
        big: lost ? t("tag.loseBig") : t("tag.safeBig"),
        title: lost ? t("tag.lose") : t("tag.safe", { name: loserName }),
        exp,
        lines: [t("tag.timesIt", { n: s.tagged[R.me] ?? 0 }), t("tag.sameExp"), forfeit ? (youLeft ? t("pvp.youLeft") : t("tag.someoneLeft")) : ""].filter(Boolean),
      }, () => { shell.close(); resolve({ lost, timesIt: s.tagged[R.me] ?? 0 }); });
    }

    function frame(now: number) {
      const simMs = Math.min(250, now - last), dtMs = Math.min(50, simMs); // simMs: ramalan kekal ikut masa sebenar walau bingkai tersekat
      last = now;
      if (phase === "count" && countdown(banner, t0, now)) phase = "play";
      const inp = ctl.take();
      ctl.setEnabled(phase === "play" && !me.out);
      if (phase === "play") {
        hint.classList.toggle("fade", s.ms > 3500);
        if (local) {
          stepTag(s, s.f.map((_, i) => (i === R.me ? inp : tagCpuInput(s, i, dtMs, Math.random))), dtMs);
          if (s.over) { phase = "end"; endAt = now; banner.textContent = t("tag.timeUp"); }
        } else {
          const key = `${+inp.left}${+inp.right}`;
          if (key !== lastSent || inp.jump || inp.down) { lastSent = key; R.send({ l: inp.left, r: inp.right, j: inp.jump, d: inp.down }); }
        }
      }
      if (!local) {
        // Pemain lain (dan aku bila beku/keluar): interpolasi antara keadaan server
        s.f.forEach((f, i) => { const p = buf.sample(i, now); if (p) { f.x = p.x; f.y = p.y; } });
        if (ps && phase === "play" && !me.out) {
          // Ramal pet sendiri: langkah salinan kejar-kejar dengan input aku sahaja (sentuhan IT tetap diputuskan server)
          ps.it = s.it; ps.over = false;
          ps.f.forEach((f, i) => {
            f.out = s.f[i].out;
            if (i === R.me) { f.freezeMs = s.f[i].freezeMs; return; }
            f.x = s.f[i].x; f.y = s.f[i].y; f.vy = 0; f.freezeMs = 1e9; // yang lain tak digerakkan di sini
          });
          const n = Math.max(1, Math.round(simMs / PREDICT_STEP_MS));
          for (let k = 0; k < n; k++) {
            const step = { left: inp.left, right: inp.right, jump: !k && inp.jump, down: !k && inp.down };
            ps.over = false;
            stepTag(ps, ps.f.map((_, i) => (i === R.me ? step : NO_TAG_INPUT)), simMs / n);
          }
          for (const e of ps.events.splice(0)) if (e.type === "jump" && e.by === R.me) sfx("jump"); // bunyi terus
          const pm = ps.f[R.me], half = ARENA.combat.bodyWidth / 2;
          pm.x = Math.min(ARENA_W - half, Math.max(half, pm.x + pred.step(simMs)));
          pred.record(now, pm.x, pm.y);
          me.x = pm.x; me.y = pm.y; me.facing = pm.facing;
        }
      }
      if (phase === "end" && now - endAt > 1400) finish(false);
      const left = Math.max(0, TAG_ROUND_MS - s.ms);
      setPct(timeFill, (100 * left) / TAG_ROUND_MS);
      setText(shell.counter, String(Math.ceil(left / 1000)));
      const itName = R.players[s.it]?.name ?? "?";
      setText(itLine, s.it === R.me ? t("tag.youAreIt") : t("tag.isIt", { name: itName }));
      itLine.classList.toggle("me", s.it === R.me);

      for (const e of s.events.splice(0)) {
        if (e.type === "tag") {
          sfx(e.to === R.me || e.by === R.me ? "crit" : "punch");
          rings.push({ x: e.x, y: e.y, born: now });
          if (e.to === R.me) flashAt = now;
        } else if (e.type === "jump" && e.by === R.me && local) sfx("jump"); // online: dimainkan terus semasa ramalan
      }

      // --- Kamera & latar (sama gaya arena PvP) ---
      const { W, H } = shell.size;
      const GY = H - FLOOR;
      const target = W >= ARENA_W ? -(W - ARENA_W) / 2 : Math.min(ARENA_W - W, Math.max(0, me.x - W / 2));
      cam += (target - cam) * Math.min(1, dtMs / 120);
      if (Math.abs(target - cam) > 80) cam = target;
      const X = (x: number) => Math.round(x - cam);
      const Y = (y: number) => Math.round(GY - y);
      const bk = `${W}:${H}`;
      if (bk !== backKey) { backdrop = buildBackdrop(mood, W + 40, H - FLOOR + 14); backKey = bk; }
      g.clearRect(0, 0, W, H);
      g.drawImage(backdrop!, -Math.round(Math.max(0, cam) * PARALLAX) - 20, 0);
      const night = mood === "night";
      g.fillStyle = "#D9CBB0"; g.fillRect(0, GY, W, 4);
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
        drawPlank(g, X(p.x), Y(p.h), p.w, mood);
        g.fillStyle = "rgba(30,27,22,0.35)";
        g.fillRect(X(p.x) + 4, Y(p.h) + 7, 2, p.h - 7);
        g.fillRect(X(p.x) + p.w - 6, Y(p.h) + 7, 2, p.h - 7);
      }

      // --- Pemain ---
      const order = s.f.map((_, i) => i).sort((a, b) => (a === R.me ? 1 : b === R.me ? -1 : 0));
      for (const i of order) {
        const f = s.f[i], im = imgs[i];
        if (!im || f.out) continue;
        const pw = im.width, ph = im.height;
        const bob = phase === "play" && f.freezeMs <= 0 && Math.floor((now + i * 150) / 250) % 2 ? -1 : 0;
        const px = X(f.x) - Math.round(pw / 2), py = Y(f.y) - ph + bob;
        g.globalAlpha = 0.28; g.fillStyle = INK; g.fillRect(X(f.x) - 5, Y(f.y) - 1, 10, 2); g.globalAlpha = 1;
        const frozen = f.freezeMs > 0;
        if (frozen && Math.floor(now / 110) % 2) { g.globalAlpha = 0.55; drawSprite(g, silhouette(im, "#FFFFFF"), px, py, 1, f.facing < 0); g.globalAlpha = 1; }
        else drawSprite(g, im, px, py, 1, f.facing < 0);
        // Label nama kecil
        const nameY = py - 4;
        if (i === s.it) {
          // Tanda IT: anak panah merah berdenyut + "IT" di atas kepala
          const pulse = Math.floor(now / 160) % 2;
          const ty = nameY - 10 - pulse;
          g.fillStyle = INK; g.fillRect(X(f.x) - 7, ty - 1, 15, 9);
          g.fillStyle = "#E0453A"; g.fillRect(X(f.x) - 6, ty, 13, 7);
          g.fillStyle = "#FFFFFF";
          // huruf "IT" 3x5 piksel
          g.fillRect(X(f.x) - 4, ty + 1, 3, 1); g.fillRect(X(f.x) - 3, ty + 2, 1, 3); g.fillRect(X(f.x) - 4, ty + 5, 3, 1);
          g.fillRect(X(f.x) + 1, ty + 1, 3, 1); g.fillRect(X(f.x) + 2, ty + 2, 1, 4);
          g.fillStyle = INK; g.fillRect(X(f.x) - 2, ty + 8, 5, 1); g.fillRect(X(f.x) - 1, ty + 9, 3, 1);
          g.fillStyle = "#E0453A"; g.fillRect(X(f.x) - 1, ty + 8, 3, 1); g.fillRect(X(f.x), ty + 9, 1, 1);
          if (frozen) { // kiraan beku
            const n = Math.ceil(f.freezeMs / 500);
            g.fillStyle = "#FFD84A"; for (let q = 0; q < n; q++) g.fillRect(X(f.x) - 4 + q * 3, py - 2, 2, 2);
          }
        } else if (i === R.me) {
          g.fillStyle = INK; g.fillRect(X(f.x) - 3, nameY - 3, 7, 1); g.fillRect(X(f.x) - 2, nameY - 2, 5, 1); g.fillRect(X(f.x) - 1, nameY - 1, 3, 1);
          g.fillStyle = "#FFD84A"; g.fillRect(X(f.x) - 2, nameY - 3, 5, 1); g.fillRect(X(f.x) - 1, nameY - 2, 3, 1);
        }
      }
      // Gelang bila tanda berpindah
      for (let i = rings.length - 1; i >= 0; i--) {
        const r = rings[i], a = (now - r.born) / 400;
        if (a >= 1) { rings.splice(i, 1); continue; }
        const rad = 4 + 18 * Math.sqrt(a), pts = Math.round(rad * 3);
        g.globalAlpha = 1 - a; g.fillStyle = "#E0453A";
        for (let k = 0; k < pts; k++) { const an = (k / pts) * Math.PI * 2; g.fillRect(Math.round(X(r.x) + Math.cos(an) * rad), Math.round(Y(r.y) - 8 + Math.sin(an) * rad * 0.8), 2, 2); }
        g.globalAlpha = 1;
      }
      const fl = (now - flashAt) / 200;
      if (fl >= 0 && fl < 1) { g.globalAlpha = 0.35 * (1 - fl); g.fillStyle = "#E0453A"; g.fillRect(0, 0, W, H); g.globalAlpha = 1; }

      if (root.isConnected) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  });
}
