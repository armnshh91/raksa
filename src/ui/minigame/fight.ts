// Training 2: "Dummy Fight": serang patung latihan guna gerak battle. Habiskan nyawa patung dalam 20 saat.
// Damage guna formula battle sebenar (rules.ts: damage, crit ikut jenis watak, Super dari supers.json).
// Gerak macam battle: kiri/kanan, lompat, serang (kena hanya bila cukup dekat). Patung menghayun bila
// pet dekat: elak dengan undur, lompat, atau Tahan (Remaja ke atas).
// Setiap pukulan kena isi meter Super (supers.json: penuh pada 5). Semua tahap boleh guna Super:
// Bayi/Kecil/Remaja = Super asas (×1.5); Dewasa = Super penuh watak itu dengan FX elemen. Tahan dibuka pada Remaja.
import supersData from "../../data/supers.json";
import { creature, type PetState } from "../../game/pet";
import { damage, statsAt, type Archetype } from "../../game/rules";
import archetypes from "../../data/archetypes.json";
import eggsData from "../../data/eggs.json";
import { t } from "../../i18n";
import { drawRunScene, PET_SCALE } from "../scene";
import { drawSprite, loadImage } from "../sprites";
import { sfx } from "../sound";
import { createFightControls } from "./controls";
import { countdown, createShell, drawNumber, showResult } from "./shell";

const DURATION = 20_000;
const DUMMY_DEF = 10;
const ATTACK_CD = 320;      // ms antara pukulan
const COMBO_WINDOW = 650;   // pukulan seterusnya dalam tempoh ini = kombo
const COMBO_MULT = 1.4;     // pukulan ke-3 kombo
const BLOCK_MS = 450, BLOCK_CD = 700;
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
    const stats = statsAt(c.base, o.pet.level);
    const arch = c.archetype as Archetype;
    const a = archetypes[arch] as { passive: string; value: number; attack?: string };
    const ranged = (c.attack ?? a.attack) === "range";
    const reach = ranged ? RANGE_REACH : REACH;
    const elem = (eggsData.color as Record<string, string>)[c.egg] ?? "#FFD84A";
    const critP = a.passive === "crit" ? a.value : 0.1;
    const canBlock = c.stage === "Remaja" || c.stage === "Dewasa";
    const fullSuper = c.stage === "Dewasa" && !!c.super;
    const superKey = c.super as keyof typeof supersData.supers | null;

    const expected = stats.atk * 50 / (50 + DUMMY_DEF) * (1 + 0.5 * critP);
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

    function landHit(dmg: number, crit: boolean, now: number, strength = 1) {
      hp = Math.max(0, hp - dmg);
      hits++; shell.counter.textContent = String(hits);
      flashUntil = now + 70;
      leanV += 60 * strength;
      pops.push({ n: dmg, x: dummyX() + 10 + (Math.random() * 10 - 5), y: 0, born: now, crit });
      if (hp <= 0 && phase === "fight") { phase = "ko"; koAt = now; banner.textContent = t("fight.ko"); sfx("ko"); }
      else sfx(crit ? "crit" : "punch");
    }

    function attack(now: number) {
      if (phase !== "fight" || now < stunUntil || now - lastAttack < ATTACK_CD) return;
      lastAttack = now; lungeAt = now;
      // Melee: kena hanya bila menghadap patung dan cukup dekat. Range: peluru ikut arah berpaling.
      if (!ranged && (facing < 0 || gap() > reach)) { whiffAt = now; combo = 0; sfx("whiff"); return; } // tumbukan angin
      if (ranged && facing < 0) { sfx("shot"); muzzleAt = now; shots.push({ x: petX - petW() / 2 - 2, hy: petY + (petImg ? petImg.height * P : 32) * 0.45, dmg: 0, crit: false, strength: 0, dir: -1 }); combo = 0; return; }
      if (ranged && gap() > reach) { whiffAt = now; combo = 0; sfx("whiff"); return; }
      combo = now - lastHit < COMBO_WINDOW ? combo + 1 : 1;
      lastHit = now;
      const crit = Math.random() < critP;
      let dmg = damage({ atk: stats.atk, def: DUMMY_DEF, attEgg: c.egg, defEgg: c.egg, attArch: arch, defArch: "Seimbang", attHpRatio: 1, crit });
      if (combo >= 3) { dmg = Math.round(dmg * COMBO_MULT); combo = 0; }
      const wasReady = meter >= SUPER_MAX;
      meter = Math.min(SUPER_MAX, meter + supersData.meter.perLandedHit);
      if (!wasReady && meter >= SUPER_MAX) setTimeout(() => sfx("superReady"), 120);
      const strength = combo === 0 ? 1.6 : 1;
      const hy = petY + (petImg ? petImg.height * P : 32) * 0.45;
      if (ranged) { // peluru tenaga elemen + kilat muncung
        muzzleAt = now; sfx("shot");
        shots.push({ x: petX + petW() / 2 + 2, hy, dmg, crit, strength, dir: 1 });
      } else {
        landHit(dmg, crit, now, strength);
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
      const crit = superKey === "Bayang" && fullSuper ? true : Math.random() < critP;
      let dmg = damage({
        atk: stats.atk, def: DUMMY_DEF, attEgg: c.egg, defEgg: c.egg, attArch: arch, defArch: "Seimbang", attHpRatio: 1, crit,
        superName: fullSuper && superKey ? superKey : undefined,
      });
      if (!fullSuper) dmg = Math.round(dmg * 1.5); // Super asas Remaja
      // Super kena sedikit selepas animasi bermula
      setTimeout(() => landHit(dmg, true, performance.now(), 3), 220);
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
            if (phase === "fight") { landHit(sh.dmg, sh.crit, now, sh.strength); burst(dummyX() + 2, trackY - sh.hy, now, sh.crit ? 9 : 6); }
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
        if (!(stunned && Math.floor(now / 90) % 2)) drawSprite(g, petImg, Math.round(px), Math.round(py), P, facing < 0);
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

      if (root.isConnected) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  });
}
