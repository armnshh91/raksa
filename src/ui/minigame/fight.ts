// Training 2: "Dummy Fight": serang patung latihan guna gerak battle. Habiskan nyawa patung dalam 20 saat.
// Damage guna formula battle sebenar (rules.ts: damage, crit ikut jenis watak, Super dari supers.json).
// Gerak macam battle: kiri/kanan, lompat, serang (kena hanya bila cukup dekat). Patung menghayun bila
// pet dekat: elak dengan undur, lompat, atau Tahan (Remaja ke atas).
// Setiap pukulan kena isi meter Super (supers.json: penuh pada 5). Semua tahap boleh guna Super:
// Bayi/Kecil/Remaja = Super asas (×1.5); Dewasa = Super penuh watak itu dengan FX elemen. Tahan dibuka pada Remaja.
// Kuasa & kesan sama dengan arena PvP (src/game/arena.ts, src/ui/minigame/arena.ts): formula damage, crit,
// pengganda peluru ikut tahap, kombo, Super asas ×basicSuperMult; libasan, bintang hentaman, gelang & garisan Super.
import supersData from "../../data/supers.json";
import battleCfg from "../../data/battle.json";
import arenaData from "../../data/arena.json";
import { creature, type PetState } from "../../game/pet";
import { makeFighter } from "../../game/battle";
import { specFor } from "../../game/pvpCore";
import { damage } from "../../game/rules";
import eggsData from "../../data/eggs.json";
import { t } from "../../i18n";
import { drawRunScene, PET_SCALE } from "../scene";
import { drawSprite, loadImage, silhouette } from "../sprites";
import { sfx } from "../sound";
import { createFightControls } from "./controls";
import { countdown, createShell, drawNumber, showResult } from "./shell";

const DURATION = 20_000;
const ATTACK_CD = battleCfg.attackCdMs;       // sama dengan PvP
const COMBO_WINDOW = battleCfg.comboWindowMs;
const COMBO_MULT = battleCfg.comboMult;       // pukulan ke-3 kombo
const RANGED_MULT = arenaData.combat.rangedDamageByStage as Record<string, number>;
const BLOCK_MS = battleCfg.blockMs, BLOCK_CD = battleCfg.blockCdMs;
const INK = "#1E1B16";
const STUN_MS = 800;
const MOVE_SPEED = 72;      // piksel seni / s
const GRAVITY = 640, JUMP_V = 235;
const REACH = 9;            // jarak depan pet ke patung untuk pukulan kena
const SWING_REACH = 14;     // hayunan patung kena jika pet sedekat ini (dan di tanah)
const KNOCKBACK = 18;
const RANGE_REACH = 80;     // jenis watak "range" (archetypes.json → attack) boleh serang dari jauh
const SHOT_SPEED = 230;     // laju peluru tenaga, piksel seni / s
const P = PET_SCALE;
const SUPER_MAX = supersData.meter.max;

export interface FightStats { score: number; ko: boolean; timeMs: number; dealt: number; hpMax: number; hits: number }

// Patung latihan 14×26, dilukis 2×.
const DUMMY = [
  "....kkkkkk....", "...kSSSSSSk...", "..kSSrrrrSSk..", "..kSrwwwwrSk..", "..kSrwrrwrSk..",
  "..kSrwwwwrSk..", "..kSSrrrrSSk..", "...kSSSSSSk...", "....kkkkkk....", ".....kTTk.....",
  "kkkkkkTTkkkkkk", "kWWWWWTTWWWWWk", "kkkkkkTTkkkkkk", "...kSSSSSSk...", "..kSSsSSsSSk..",
  "..kSSSSSSSSk..", "..kRRRRRRRRk..", "..kSSsSSsSSk..", "..kSSSSSSSSk..", "...kSSSSSSk...",
  "....kkTTkk....", ".....kTTk.....", ".....kTTk.....", ".....kTTk.....", "...kkkkkkkk...",
  "..kBBBBBBBBk..",
];
const DUMMY_COL: Record<string, string> = {
  k: "#1E1B16", S: "#E8C872", s: "#C9A24E", r: "#E0453A", w: "#FFFFFF",
  T: "#8F5E32", W: "#B07A45", R: "#7A5230", B: "#6B4A2A",
};
const DS = 2; // skala patung

interface Pop { n: number; x: number; y: number; born: number; crit: boolean }
interface Shot { x: number; hy: number; dmg: number; crit: boolean; strength: number; dir: 1 | -1 }
interface Spark { x: number; y: number; vx: number; vy: number; born: number; col: string }

export function playFight(o: { pet: PetState; hour: number; award: (score: number) => number | null }): Promise<FightStats | null> {
  return new Promise((resolve) => {
    const c = creature(o.pet.species);
    // Petarung yang sama seperti dalam PvP: crit, jenis jauh, Tahan & Super penuh ikut makeFighter.
    const me = makeFighter(specFor(o.pet.species, o.pet.level), 0);
    const stats = me.stats;
    const arch = me.spec.archetype;
    const ranged = me.ranged;
    const reach = ranged ? RANGE_REACH : REACH;
    const elem = (eggsData.color as Record<string, string>)[c.egg] ?? "#FFD84A";
    const critP = me.critChance;
    const canBlock = me.canBlock;
    const fullSuper = me.fullSuper;
    const superKey = c.super as keyof typeof supersData.supers | null;
    // Patung sekuat pet sendiri (cermin PvP): DEF sama, jadi angka damage sama macam lawan sama level dalam PvP.
    const dummyDef = stats.def;
    const shotMult = ranged ? (RANGED_MULT[c.stage] ?? battleCfg.rangedDamage) : 1;
    const hitDmg = (crit: boolean) =>
      damage({ atk: stats.atk, def: dummyDef, attEgg: me.spec.egg, defEgg: me.spec.egg, attArch: arch, defArch: "Seimbang", attHpRatio: 1, crit }) * shotMult;

    const expected = stats.atk * 50 / (50 + dummyDef) * shotMult * (1 + 0.5 * critP);
    // Nyawa = ~38 pukulan biasa (~2 tekan sesaat selama 20s, termasuk kombo). Tahap boleh Tahan: 34 (hayunan patung makan masa).
    // Nyawa ≈ 28–30 pukulan biasa: masa bergerak & mengelak dikira, tapi masih boleh K.O. dalam 20s kalau aktif.
    const hpMax = Math.max(40, Math.round(expected * (canBlock ? 28 : 30)));
    let hp = hpMax;

    const shell = createShell({ title: t("fight.title"), counterIcon: t("fight.hits"), hint: t(canBlock ? "fight.hintBlock" : "fight.hint"), onQuit: () => finish(true) });
    const { root, g, banner, hint, timeFill } = shell;

    // --- Kawalan (bersama dengan battle) ---
    const ctl = createFightControls(shell.controls, { canBlock, onQuit: () => finish(true) });

    // --- Aset ---
    let petImg: HTMLImageElement | null = null;
    let fxImg: HTMLImageElement | null = null;
    loadImage(c.sprite.right).then((im) => (petImg = im));
    if (fullSuper && superKey) loadImage(supersData.supers[superKey].fx).then((im) => (fxImg = im));

    // --- State ---
    let phase: "count" | "fight" | "ko" | "end" = "count";
    const t0 = performance.now();
    let start = 0, koAt = 0, last = t0;
    let lastAttack = -1e9, lastHit = -1e9, combo = 0, hits = 0, meter = 0;
    let lungeAt = -1e9, blockUntil = 0, lastBlock = -1e9, stunUntil = 0;
    let lean = 0, leanV = 0, flashUntil = 0;
    let nextSwing = 0, swingAt = 0; // swingAt > 0 = sedang beri amaran
    let superAt = -1e9;
    const pops: Pop[] = [];
    // Pet: x = tengah (piksel seni), y = tinggi dari tanah
    let petX = -1, petY = 0, petVy = 0, grounded = true, moving = 0, whiffAt = -1e9;
    let facing: 1 | -1 = 1; // 1 = pandang kanan (ke patung), -1 = kiri. Kiri/kanan tukar arah berpaling.
    const shots: Shot[] = [];
    const sparks: Spark[] = [];
    let muzzleAt = -1e9;
    let trackY = 0; // dikemas kini setiap bingkai
    // Kesan PvP (koordinat skrin): libasan melee, bintang hentaman, gelang tenaga, garisan Super, gegaran & kilat skrin
    type Slash = { x: number; y: number; dir: number; born: number; big: boolean; miss: boolean };
    type Star = { x: number; y: number; born: number; col: string; size: number };
    type Ring = { x: number; y: number; born: number; col: string; max: number; ms: number };
    type Beam = { x1: number; y1: number; x2: number; y2: number; born: number };
    const slashes: Slash[] = [], stars: Star[] = [], rings: Ring[] = [], beams: Beam[] = [];
    let shake = -1e9, shakeAmp = 1, shakeMs = 160, flashScreen = -1e9;
    const quake = (now: number, amp: number, ms: number) => { shake = now; shakeAmp = amp; shakeMs = ms; };
    const petH = () => (petImg ? petImg.height * P : 32);
    /** Tengah badan pet (skrin). */
    const petBody = () => ({ x: petCX(), y: Math.round(trackY - petY - petH() / 2) });
    /** Percikan elemen di titik kena (pixel kecil yang terpercik). */
    function burst(x: number, y: number, now: number, n: number) {
      for (let i = 0; i < n; i++) {
        const ang = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.4;
        const sp = 30 + Math.random() * 50;
        sparks.push({ x, y, vx: -Math.abs(Math.cos(ang)) * sp * 0.6 + Math.cos(ang) * sp * 0.4, vy: Math.sin(ang) * sp, born: now, col: i % 3 === 0 ? "#FFFFFF" : elem });
      }
    }

    const W = () => shell.size.W;
    // Kedudukan dari tengah, supaya jarak pet–patung sama dalam potret atau landskap.
    const dummyX = () => Math.round(W() / 2 + 14);
    const petW = () => (petImg ? petImg.width * P : 32);
    const petCX = () => Math.round(petX);
    /** Jarak dari depan pet ke tepi kiri patung. */
    const gap = () => dummyX() - (petX + petW() / 2);

    function landHit(dmg: number, crit: boolean, now: number, strength = 1, hy?: number) {
      hp = Math.max(0, hp - dmg);
      hits++; shell.counter.textContent = String(hits);
      flashUntil = now + 70;
      leanV += 60 * strength;
      pops.push({ n: dmg, x: dummyX() + 10 + (Math.random() * 10 - 5), y: 0, born: now, crit });
      if (hy !== undefined && strength < 3) { // bintang hentaman macam PvP (Super ada kesan sendiri)
        stars.push({ x: dummyX() + 2, y: Math.round(trackY - hy), born: now, col: crit ? "#FFD84A" : "#FFFFFF", size: (crit ? 9 : 6) * P });
        if (crit) quake(now, 2, 180);
      }
      if (hp <= 0 && phase === "fight") { phase = "ko"; koAt = now; banner.textContent = t("fight.ko"); sfx("ko"); }
      else sfx(crit ? "crit" : "punch");
    }

    function attack(now: number) {
      if (phase !== "fight" || now < stunUntil || now - lastAttack < ATTACK_CD) return;
      lastAttack = now; lungeAt = now;
      // Melee: kena hanya bila menghadap patung dan cukup dekat. Range: peluru ikut arah berpaling.
      if (!ranged && (facing < 0 || gap() > reach)) { // tumbukan angin
        whiffAt = now; combo = 0; sfx("whiff");
        const b = petBody(); slashes.push({ x: b.x + facing * (petW() / 2 - 6), y: b.y, dir: facing, born: now, big: false, miss: true });
        return;
      }
      if (ranged && facing < 0) { sfx("shot"); muzzleAt = now; shots.push({ x: petX - petW() / 2 - 2, hy: petY + (petImg ? petImg.height * P : 32) * 0.45, dmg: 0, crit: false, strength: 0, dir: -1 }); combo = 0; return; }
      if (ranged && gap() > reach) { whiffAt = now; combo = 0; sfx("whiff"); return; }
      combo = now - lastHit < COMBO_WINDOW ? combo + 1 : 1;
      lastHit = now;
      const crit = Math.random() < critP;
      let dmg = hitDmg(crit);
      if (combo >= 3) { dmg *= COMBO_MULT; combo = 0; }
      dmg = Math.max(1, Math.round(dmg));
      const wasReady = meter >= SUPER_MAX;
      meter = Math.min(SUPER_MAX, meter + supersData.meter.perLandedHit);
      if (!wasReady && meter >= SUPER_MAX) setTimeout(() => sfx("superReady"), 120);
      const strength = combo === 0 ? 1.6 : 1;
      const hy = petY + (petImg ? petImg.height * P : 32) * 0.45;
      if (ranged) { // peluru tenaga elemen + kilat muncung
        muzzleAt = now; sfx("shot");
        shots.push({ x: petX + petW() / 2 + 2, hy, dmg, crit, strength, dir: 1 });
      } else {
        const b = petBody();
        slashes.push({ x: b.x + facing * (petW() / 2 - 6), y: b.y, dir: facing, born: now, big: crit || strength > 1, miss: false });
        landHit(dmg, crit, now, strength, hy);
        burst(dummyX() + 1, trackY - hy, now, crit ? 9 : 5);
      }
    }

    function block(now: number) {
      if (!canBlock || phase !== "fight" || now < stunUntil || now - lastBlock < BLOCK_CD) return;
      lastBlock = now; blockUntil = now + BLOCK_MS;
    }

    function jump(now: number) {
      if (phase !== "fight" || now < stunUntil || !grounded) return;
      petVy = JUMP_V; grounded = false; sfx("jump");
    }

    function useSuper(now: number) {
      // Super ialah serangan jarak jauh (tenaga elemen), jadi tak perlu dekat
      if (phase !== "fight" || meter < SUPER_MAX || now < stunUntil) return;
      meter = 0; superAt = now; lungeAt = now; sfx("super");
      const b = petBody();
      rings.push({ x: b.x, y: b.y, born: now, col: elem, max: 22 * P, ms: 380 }, { x: b.x, y: b.y, born: now + 120, col: "#FFFFFF", max: 14 * P, ms: 300 });
      const name = fullSuper && superKey ? superKey : undefined;
      const params = name ? (supersData.supers[name].params as Record<string, number | boolean>) : {};
      const crit = params.autocrit === true || Math.random() < critP;
      let dmg = damage({
        atk: stats.atk, def: dummyDef, attEgg: me.spec.egg, defEgg: me.spec.egg, attArch: arch, defArch: "Seimbang", attHpRatio: 1, crit,
        superName: name,
      });
      if (!name) dmg *= battleCfg.basicSuperMult; // Super asas (sama dengan PvP)
      dmg = Math.max(1, Math.round(dmg));
      // Super kena selepas windup, macam PvP
      setTimeout(() => {
        if (phase !== "fight") return;
        const t2 = performance.now(), src = petBody();
        const hx = dummyX() + DUMMY[0].length * DS / 2, hyS = Math.round(trackY - DUMMY.length * DS * 0.55);
        quake(t2, 2 * P, 380); flashScreen = t2;
        beams.push({ x1: src.x, y1: src.y, x2: hx, y2: hyS, born: t2 });
        rings.push({ x: hx, y: hyS, born: t2, col: elem, max: 28 * P, ms: 420 }, { x: hx, y: hyS, born: t2 + 90, col: "#FFFFFF", max: 18 * P, ms: 320 });
        stars.push({ x: hx, y: hyS, born: t2, col: "#FFFFFF", size: 13 * P });
        burst(hx, hyS, t2, 16);
        landHit(dmg, true, t2, 3);
      }, battleCfg.superWindupMs);
    }

    function finish(quitEarly: boolean) {
      if (phase === "end") return;
      const ko = hp <= 0;
      phase = "end";
      ctl.dispose();
      if (quitEarly) { shell.close(); resolve(null); return; }
      const timeMs = ko ? koAt - start : DURATION;
      const dealt = hpMax - hp;
      const score = ko ? 1 : 0.9 * dealt / hpMax;
      const exp = o.award(score);
      const res: FightStats = { score, ko, timeMs, dealt, hpMax, hits };
      showResult(shell, {
        score, exp, title: ko ? t("fight.won") : undefined,
        lines: [
          ko ? t("fight.koIn", { s: (timeMs / 1000).toFixed(1) }) : t("fight.hpLeft", { hp, max: hpMax }),
          t("fight.hitsLine", { n: hits }),
        ],
      }, () => { shell.close(); resolve(res); });
    }

    // --- Gelung ---
    function frame(now: number) {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (phase === "count" && countdown(banner, t0, now)) { phase = "fight"; start = now; nextSwing = now + 3500; }
      const inp = ctl.take();
      if (phase === "fight" && now >= stunUntil) { // kiri/kanan = berpaling
        if (inp.left && !inp.right) facing = -1;
        if (inp.right && !inp.left) facing = 1;
        if (inp.jump) jump(now);
        if (inp.block) block(now);
        if (inp.super) useSuper(now);
        else if (inp.attack) attack(now);
      }
      const elapsed = phase === "count" ? 0 : Math.min(DURATION, (phase === "fight" ? now : koAt || now) - start);
      if (phase === "fight") {
        hint.classList.toggle("fade", elapsed > 3500);
        if (elapsed >= DURATION) finish(false);
        // Patung menghayun bila pet dekat. Elak: undur, lompat, atau Tahan.
        if (phase === "fight") {
          if (!swingAt && now >= nextSwing && gap() < SWING_REACH + 16) { swingAt = now + 700; sfx("warn"); } // amaran 700ms
          if (swingAt && now >= swingAt) {
            swingAt = 0; nextSwing = now + 2200 + Math.random() * 2000;
            leanV -= 140;                                                    // hayun ke arah pet
            const inReach = gap() < SWING_REACH && petY < 10;
            // Tahan hanya lindungi bahagian depan
            if (inReach && now < blockUntil && facing > 0) { sfx("block"); meter = Math.min(SUPER_MAX, meter + supersData.meter.perHitTaken); pops.push({ n: -1, x: petCX(), y: 0, born: now, crit: false }); }
            else if (inReach) { stunUntil = now + STUN_MS; petX -= KNOCKBACK; combo = 0; sfx("stun"); }
          }
        }
        // Peluru bergerak; kena bila sampai patung
        for (let i = shots.length - 1; i >= 0; i--) {
          const sh = shots[i];
          sh.x += SHOT_SPEED * sh.dir * dt;
          if (sh.dir < 0) { if (sh.x < -10) shots.splice(i, 1); continue; } // tembak ke kiri: terbang keluar skrin
          if (sh.x >= dummyX() + 2) {
            shots.splice(i, 1);
            if (phase === "fight") { landHit(sh.dmg, sh.crit, now, sh.strength, sh.hy); burst(dummyX() + 2, trackY - sh.hy, now, sh.crit ? 9 : 6); }
          }
        }
        // Gerak & lompat
        moving = now < stunUntil ? 0 : (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
        petX += moving * MOVE_SPEED * dt;
        if (!grounded) {
          petVy -= GRAVITY * dt; petY += petVy * dt;
          if (petY <= 0) { petY = 0; petVy = 0; grounded = true; }
        }
      }
      if (phase === "ko" && now - koAt > 1300) finish(false);
      timeFill.style.width = `${Math.max(0, 100 - (elapsed / DURATION) * 100)}%`;
      // butang
      ctl.setMeter(meter);
      ctl.setEnabled(phase === "fight");

      // Fizik goyang patung (spring)
      leanV += (-lean * 90 - leanV * 7) * dt;
      lean += leanV * dt;
      if (phase === "ko") lean = Math.min(30, lean + 40 * dt);

      // --- Lukis ---
      const { W: Wd, H: Hd } = shell.size;
      const L = drawRunScene(g, { W: Wd, H: Hd, t: now, hour: o.hour, scroll: 0 });
      const track = L.trackY;
      trackY = track;
      const sh = now - shake < shakeMs ? Math.round(Math.sin(now / 12) * shakeAmp) : 0;
      if (sh) g.translate(sh, 0);
      // Had gerak: tepi kiri skrin hingga rapat patung (tak boleh tembus)
      if (petX < 0) petX = dummyX() - 40;
      petX = Math.max(petW() / 2 + 2, Math.min(dummyX() - petW() / 2 + 3, petX));

      // Patung
      const dx = dummyX(), dh = DUMMY.length * DS;
      const dTop = track - dh + 1;
      const white = now < flashUntil;
      g.globalAlpha = 0.28; g.fillStyle = "#1E1B16"; g.fillRect(dx - 2, track, DUMMY[0].length * DS + 4, 2); g.globalAlpha = 1;
      if (phase === "ko") g.globalAlpha = Math.max(0, 1 - (now - koAt) / 1300);
      DUMMY.forEach((row, j) => {
        const shear = Math.round(-lean * (1 - j / DUMMY.length) * 0.5); // atas bergoyang lebih
        [...row].forEach((ch, i) => {
          const col = DUMMY_COL[ch];
          if (!col) return;
          g.fillStyle = white && ch !== "k" ? "#FFFFFF" : col;
          g.fillRect(dx + i * DS + shear, dTop + j * DS, DS, DS);
        });
      });
      g.globalAlpha = 1;
      // Bar nyawa patung
      const bw = 34, bx = dx + DUMMY[0].length * DS / 2 - bw / 2, by = dTop - 9;
      g.fillStyle = "#1E1B16"; g.fillRect(bx - 1, by - 1, bw + 2, 5);
      g.fillStyle = "#5A1E1E"; g.fillRect(bx, by, bw, 3);
      g.fillStyle = hp / hpMax > 0.3 ? "#5BBF5A" : "#E0453A"; g.fillRect(bx, by, Math.round(bw * hp / hpMax), 3);
      // Amaran hayunan
      if (swingAt && Math.floor(now / 100) % 2) {
        g.fillStyle = "#E0453A";
        g.fillRect(dx - 6, dTop + 2, 2, 6); g.fillRect(dx - 6, dTop + 10, 2, 2);
        // kawasan bahaya di tanah
        g.globalAlpha = 0.35; g.fillRect(dx - SWING_REACH - 2, track - 1, SWING_REACH + 2, 2); g.globalAlpha = 1;
      }

      // Pet
      if (petImg) {
        const pw = petImg.width * P, ph = petImg.height * P;
        const lungeF = (now - lungeAt) / 160;
        const lunge = (lungeF >= 0 && lungeF < 1 ? Math.round(Math.sin(Math.PI * lungeF) * 10) : 0) * facing;
        const stunned = now < stunUntil;
        const knock = stunned ? -Math.round(6 * (stunUntil - now) / STUN_MS) : 0;
        const bob = grounded && phase === "fight" && Math.floor(now / (moving ? 120 : 300)) % 2 ? -1 : 0;
        const px = petCX() - pw / 2 + lunge + knock;
        const py = Math.round(track - ph + bob - petY);
        const shW = Math.round(pw * 0.6 * Math.max(0.4, 1 - petY / 60));
        g.globalAlpha = 0.28; g.fillStyle = "#1E1B16"; g.fillRect(Math.round(petCX() - shW / 2), track, shW, 2); g.globalAlpha = 1;
        const sa = now - superAt; // aura Super bermula (macam PvP)
        if (sa >= 0 && sa < 260) {
          g.globalAlpha = 0.5; g.fillStyle = elem;
          const r = 4 + sa / 20;
          for (let q = 0; q < 8; q++) g.fillRect(Math.round(petCX() + Math.cos(q * 0.785 + sa / 60) * (pw / 2 + r)), Math.round(py + ph / 2 + Math.sin(q * 0.785 + sa / 60) * (ph / 2 + r / 2)), 2, 2);
          g.globalAlpha = 1;
        }
        if (!(stunned && Math.floor(now / 90) % 2)) drawSprite(g, petImg, Math.round(px), Math.round(py), P, facing < 0);
        if (now - superAt < 120) { g.globalAlpha = 0.6; drawSprite(g, silhouette(petImg, "#FFFFFF"), Math.round(px), Math.round(py), P, facing < 0); g.globalAlpha = 1; }
        if (now < blockUntil) { // perisai di depan pet
          g.globalAlpha = 0.85;
          const shx = facing > 0 ? Math.round(px + pw + 1) : Math.round(px - 4);
          g.fillStyle = "#6EC1F0"; g.fillRect(shx, py + 6, 3, ph - 10);
          g.fillStyle = "#FFFFFF"; g.fillRect(facing > 0 ? shx : shx + 2, py + 8, 1, ph - 16);
          g.globalAlpha = 1;
        }
        const wf = (now - whiffAt) / 180;
        if (wf >= 0 && wf < 1) { // tumbukan angin: garis hayunan kecil di depan
          g.globalAlpha = 1 - wf; g.fillStyle = "#FFFFFF";
          const sx0 = facing > 0 ? Math.round(px + pw + 2 + wf * 6) : Math.round(px - 5 - wf * 6);
          g.fillRect(sx0, py + 8, 1, 3); g.fillRect(sx0 + 2, py + 12, 1, 4); g.fillRect(sx0, py + 17, 1, 3);
          g.globalAlpha = 1;
        }
        if (stunned) {
          const a2 = now / 120;
          g.fillStyle = "#FFD84A";
          for (let i = 0; i < 3; i++) g.fillRect(Math.round(px + pw / 2 + Math.cos(a2 + i * 2.1) * 9), Math.round(py - 4 + Math.sin(a2 + i * 2.1) * 2), 2, 2);
        }
        // Kesan Super
        const sf = (now - superAt) / 450;
        if (sf >= 0 && sf < 1) {
          g.globalAlpha = 0.25 * (1 - sf); g.fillStyle = "#FFFFFF"; g.fillRect(0, 0, Wd, Hd); g.globalAlpha = 1;
          const fx = dx + DUMMY[0].length * DS / 2 - 16, fy = dTop + 10;
          if (fxImg) g.drawImage(fxImg, Math.floor(sf * 4) * 16, 0, 16, 16, fx, fy, 32, 32);
          else { // Super asas: kilauan
            g.fillStyle = "#FFD84A";
            for (let i = 0; i < 8; i++) {
              const ang = i * Math.PI / 4, r = 4 + sf * 18;
              g.fillRect(Math.round(fx + 16 + Math.cos(ang) * r), Math.round(fy + 16 + Math.sin(ang) * r), 2, 2);
            }
          }
        }
      }

      // Peluru tenaga: teras elemen 2×2 + titik putih + ekor yang pudar
      for (const sh of shots) {
        const sx = Math.round(sh.x), sy = Math.round(track - sh.hy);
        // dilukis pada skala pet (2×) supaya sepadan dengan sprite
        const flick = Math.floor(performance.now() / 60) % 2;
        const t1 = sh.dir > 0 ? sx - 12 : sx + 14, t2 = sh.dir > 0 ? sx - 7 : sx + 9; // ekor di belakang peluru
        g.globalAlpha = 0.3; g.fillStyle = elem; g.fillRect(t1, sy, 4, 2);
        g.globalAlpha = 0.6; g.fillRect(t2, sy - 1 + flick, 4, 2);
        g.globalAlpha = 1; g.fillStyle = "#1E1B16"; g.fillRect(sx - 1, sy - 3, 8, 8);
        g.fillStyle = elem; g.fillRect(sx, sy - 2, 6, 6);
        g.fillStyle = "#FFFFFF"; g.fillRect(sx + 2, sy, 2, 2);
      }
      // Kilat muncung (2 bingkai)
      const mf = now - muzzleAt;
      if (mf < 90 && petImg) {
        const mx = Math.round(petX + facing * (petW() / 2 + 2)), my = Math.round(track - petY - petImg.height * P * 0.45);
        g.fillStyle = mf < 45 ? "#FFFFFF" : elem;
        g.fillRect(mx, my - 1, 1, 3); g.fillRect(mx - 1, my, 3, 1);
        if (mf < 45) { g.fillStyle = elem; g.fillRect(mx + 2 * facing, my, 1, 1); g.fillRect(mx, my - 2, 1, 1); g.fillRect(mx, my + 2, 1, 1); }
      }
      // Garisan tenaga Super (pet → patung)
      for (let i = beams.length - 1; i >= 0; i--) {
        const b = beams[i], a = (now - b.born) / 260;
        if (a >= 1) { beams.splice(i, 1); continue; }
        const n = Math.max(1, Math.round(Math.hypot(b.x2 - b.x1, b.y2 - b.y1)));
        g.globalAlpha = 1 - a;
        for (let k = 0; k <= n; k++) {
          const px = Math.round(b.x1 + (b.x2 - b.x1) * k / n), py = Math.round(b.y1 + (b.y2 - b.y1) * k / n);
          g.fillStyle = elem; g.fillRect(px, py - 2 * P, 1, 5 * P);
          g.fillStyle = "#FFFFFF"; g.fillRect(px, py - P, 1, 3 * P);
        }
        g.globalAlpha = 1;
      }
      // Gelang tenaga mengembang
      for (let i = rings.length - 1; i >= 0; i--) {
        const r = rings[i], a = (now - r.born) / r.ms;
        if (a >= 1) { rings.splice(i, 1); continue; }
        if (a < 0) continue;
        const rad = 3 * P + (r.max - 3 * P) * Math.sqrt(a), pts = Math.round(rad * 2);
        const sz = a < 0.5 ? 2 * P : P;
        g.globalAlpha = 1 - a; g.fillStyle = r.col;
        for (let k = 0; k < pts; k++) {
          const ang = (k / pts) * Math.PI * 2;
          g.fillRect(Math.round(r.x + Math.cos(ang) * rad), Math.round(r.y + Math.sin(ang) * rad * 0.8), sz, sz);
        }
        g.globalAlpha = 1;
      }
      // Libasan melee: lengkok bulan sabit (warna elemen, teras putih, garis gelap)
      for (let i = slashes.length - 1; i >= 0; i--) {
        const sl = slashes[i], a = (now - sl.born) / 200;
        if (a >= 1) { slashes.splice(i, 1); continue; }
        const rad = (sl.big ? 14 : 11) * P, sweep = Math.min(1, a * 2.5);
        const from = -1.2, to = -1.2 + 2.4 * sweep;
        const fade = a < 0.45 ? 1 : 1 - (a - 0.45) / 0.55;
        for (let ang = from; ang <= to; ang += 0.04) {
          const mid = Math.sin(((ang - from) / 2.4) * Math.PI);
          const th = Math.max(1, Math.round((sl.big ? 4 : 3) * mid));
          for (let k = 0; k < th; k++) {
            const r = rad - k * P;
            const px = Math.round(sl.x + sl.dir * (3 * P + Math.cos(ang) * r)), py = Math.round(sl.y + Math.sin(ang) * r);
            g.globalAlpha = (sl.miss ? 0.55 : 1) * fade;
            g.fillStyle = k === 0 ? (sl.miss ? elem : INK) : k === 1 && th > 2 ? "#FFFFFF" : elem;
            g.fillRect(px, py, P, P);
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
        g.fillRect(st.x - r - 1, st.y - 2, 2 * r + 3, 5); g.fillRect(st.x - 2, st.y - r - 1, 5, 2 * r + 3);
        g.fillStyle = st.col;
        g.fillRect(st.x - r, st.y - 1, 2 * r + 1, 3); g.fillRect(st.x - 1, st.y - r, 3, 2 * r + 1);
        for (let k = 2; k <= d; k += 2) { g.fillRect(st.x - k, st.y - k, 2, 2); g.fillRect(st.x + k - 1, st.y - k, 2, 2); g.fillRect(st.x - k, st.y + k - 1, 2, 2); g.fillRect(st.x + k - 1, st.y + k - 1, 2, 2); }
        g.fillStyle = "#FFFFFF"; g.fillRect(st.x - 2, st.y - 2, 5, 5);
        g.globalAlpha = 1;
      }
      // Percikan elemen
      for (let i = sparks.length - 1; i >= 0; i--) {
        const sp = sparks[i], age = (now - sp.born) / 1000;
        if (age > 0.35) { sparks.splice(i, 1); continue; }
        const x = Math.round(sp.x + sp.vx * age), y = Math.round(sp.y + sp.vy * age + 120 * age * age);
        g.globalAlpha = age > 0.22 ? 0.5 : 1;
        g.fillStyle = sp.col; g.fillRect(x, y, 1, 1);
        g.globalAlpha = 1;
      }

      // Nombor damage
      for (const p of pops) {
        const age = now - p.born;
        if (age > 800) continue;
        const y = dTop + 6 - age / 25;
        g.globalAlpha = age > 550 ? (800 - age) / 250 : 1;
        if (p.n < 0) { // BLOCK!
          g.fillStyle = "#6EC1F0";
          g.fillRect(p.x - 6, track - 44 - age / 25, 12, 2);
        } else drawNumber(g, p.n, p.x, y, p.crit ? "#FFD84A" : "#FFFFFF", p.crit ? 2 : 1);
        g.globalAlpha = 1;
      }
      while (pops.length > 20) pops.shift();
      if (sh) g.setTransform(1, 0, 0, 1, 0, 0);
      // Kilat skrin semasa Super kena
      const fl = (now - flashScreen) / 160;
      if (fl >= 0 && fl < 1) { g.globalAlpha = 0.45 * (1 - fl); g.fillStyle = "#FFFFFF"; g.fillRect(0, 0, g.canvas.width, g.canvas.height); g.globalAlpha = 1; }

      if (root.isConnected) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  });
}
