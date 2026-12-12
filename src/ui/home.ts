// Skrin rumah: seluruh skrin ialah dunia pet (latar kampung + sprite depan), HUD dan butang ikon terapung di atasnya.
import {
  canTrain, catchUp, clean, creature, evolveExpDone, evolveReady, evolveWaitMs, expMultiplier, feed, HEARTS_MAX, localHour, medicine, mistakesInWindow,
  snack, canTag, tagGame, sleepingInMin, toggleLights, train, wakeUp, wokeLeftMs, battleCpu, canBattle, type ActionResult, type PetState,
  DAYCARE_MAX_MS, daycareLeftMs, petName, inDaycare, pickUpFromDaycare, sendToDaycare,
} from "../game/pet";
import { ENERGY_MAX, expToNext } from "../game/rules";
import { t, type TextKey } from "../i18n";
import { app, h, mount, toast } from "./dom";
import { heartSvg, iconSvg, type IconName } from "./icons";
import { PetActor, REACT_MS, type Reaction } from "./petActor";
import { drawScene, PET_SCALE, SCENE_W, type SceneLayout } from "./scene";
import { loadImage, pixelCanvas } from "./sprites";
import { music, sfx, type Sfx } from "./sound";
import { soundButton } from "./soundButton";
import { showDex } from "./dex";
import { enterTown } from "./town";
import { townOnline } from "../net/api";
import { showSettings } from "./settings";
import { startBattle, startTraining } from "./training";

/** Lebar sasaran dunia dalam piksel seni. Saiz piksel = gandaan integer piksel CSS (tiada herot). */
const TARGET_W = SCENE_W;
const P = PET_SCALE; // sprite & ikon kecil dilukis 2× dalam dunia

export interface HomeHooks {
  getPet(): PetState;
  getDex(): Promise<string[]>;
  /** Padam akaun di server (tiada dalam mod dev). */
  deleteAccount?(): Promise<void>;
  resetDevice(): Promise<void>;
  /** Reset pet dengan kata laluan (tiada dalam mod dev). */
  resetPet?(password: string): Promise<void>;
  /** Simpan state baru (peranti + jadual sync). */
  setPet(pet: PetState): void;
  openEvolve(): void;
  logout?(): void;
  status(): string;
}

export function showHome(hooks: HomeHooks) {
  let pet = hooks.getPet();
  let promptedEvolve = evolveReady(pet); // jangan buka skrin evolve automatik jika pemain pernah tekan "Nanti"
  const [cv, g] = pixelCanvas(TARGET_W, 213, "scene");
  let W = TARGET_W, H = 213;

  // --- Elemen ---
  const nameEl = h("strong");
  const lvEl = h("span", { class: "chip" });
  const expFill = h("div", { class: "fill" });
  const evoWaitEl = h("p", { class: "evo-wait", hidden: true });
  const hungerEl = h("span", { class: "hearts" });
  const happyEl = h("span", { class: "hearts" });
  const energyFill = h("div", { class: "fill energy" });
  const energyNum = h("span", { class: "small" });
  const statusEl = h("p", { class: "status small", "aria-live": "polite" });
  const syncEl = h("p", { class: "small muted status" });

  /** Butang ikon sahaja; teks kekal sebagai aria-label & title untuk pembaca skrin dan hover. */
  const btn = (icon: IconName, key: TextKey, fn: () => void, cls = "") => {
    const b = h("button", { class: `btn icon ${cls}`, onclick: fn, "aria-label": t(key), title: t(key) });
    b.innerHTML = iconSvg(icon);
    return b;
  };
  const setIcon = (b: HTMLButtonElement, icon: IconName, key: TextKey) => {
    b.innerHTML = iconSvg(icon);
    b.setAttribute("aria-label", t(key));
    b.title = t(key);
  };
  const now = () => Date.now();
  const actor = new PetActor(P);
  let layout: SceneLayout | null = null;
  const result = (r: ActionResult, react?: Reaction, okMsg?: string, sound?: Sfx) => {
    const name = petName(r.state);
    if (!r.ok) { sfx("error"); toast(t(`msg.${r.fail!}` as TextKey, { name })); return; }
    if (r.state.level > pet.level) sfx("levelUp");
    else if (sound) sfx(sound);
    else if (r.overfeed) sfx("error");
    else if (react && react !== "train" && react !== "feed") sfx(react as Sfx);
    if (react) playReaction(react);
    hooks.setPet(r.state);
    pet = r.state;
    if (r.overfeed) toast(t("msg.overfeed"));
    else if (okMsg) toast(okMsg);
    else if (r.exp) toast(t("msg.exp", { exp: r.exp }));
    render();
  };

  /** Main reaksi penuh dengan bunyi mengikut masa, dan kunci butang aksi sepanjang reaksi. */
  const timers: number[] = [];
  const later = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, ms));
  function playReaction(react: Reaction) {
    actor.trigger(react, performance.now());
    if (react === "feed") { later(330, () => sfx("plop")); for (const at of [650, 1250, 1850]) later(at, () => sfx("feed")); }
    if (react === "bath") { sfx("rain"); later(2250, () => sfx("shake")); later(2700, () => sfx("clean")); }
    if (actor.busy(performance.now())) { render(); later(REACT_MS[react] + 30, () => render()); }
  }

  const bFeed = btn("feed", "btn.feed", () => {
    const r = feed(pet, now());
    result(r, r.overfeed ? undefined : "feed");
  });
  const bSnack = btn("snack", "btn.snack", () => result(snack(pet, now()), "snack"));
  const bTrain = btn("train", "btn.train", async () => {
    pet = catchUp(pet, now());
    const fail = canTrain(pet);
    if (fail) { sfx("error"); toast(t(`msg.${fail}` as TextKey, { name: petName(pet) })); return; }
    sfx("tap");
    await startTraining({
      pet,
      hour: localHour(Date.now(), pet.tzOffsetMin),
      award: (score: number) => {
        const r = train(hooks.getPet(), score, now());
        result(r, "train");
        return r.ok ? r.exp ?? 0 : null;
      },
    });
  });
  const bBattle = btn("battle", "btn.battle", async () => {
    pet = catchUp(pet, now());
    const fail = canBattle(pet);
    const name = petName(pet);
    if (fail) { sfx("error"); toast(fail === "penat" ? t("battle.tired", { name }) : t(`msg.${fail}` as TextKey, { name })); return; }
    sfx("tap");
    await startBattle({
      pet,
      hour: localHour(Date.now(), pet.tzOffsetMin),
      award: (won: boolean) => {
        const r = battleCpu(hooks.getPet(), won, now());
        result(r, won ? "train" : undefined);
        return r.ok ? r.exp ?? 0 : null;
      },
    });
  });
  const bClean = btn("clean", "btn.clean", () => {
    const before = pet.poop;
    const r = clean(pet, now());
    if (r.ok && layout) for (const pos of poopSpots(layout).slice(0, before)) actor.burst("bubble", 0, 0, 5, performance.now(), pos);
    if (!r.ok && r.fail === "takPerlu" && !pet.asleep) {
      // Dah bersih: masih boleh mandi (kosmetik sahaja, tiada kesan pada state).
      playReaction("bath");
      toast(t("msg.bath", { name: petName(pet) }));
      return;
    }
    result(r, r.ok ? "bath" : undefined, undefined, "tap");
  });
  const bLight = btn("lightOn", "btn.lightsOff", () => {
    const r = toggleLights(pet, now());
    result(r, undefined, undefined, r.state.lightsOn ? "lightOn" : "lightOff");
  });
  const bWake = btn("lightOn", "btn.wake", () => {
    const r = wakeUp(pet, now());
    result(r, undefined, r.ok ? t("msg.woke", { name: petName(pet) }) : undefined, "lightOn");
  }, "primary");
  const bMed = btn("medicine", "btn.medicine", () => result(medicine(pet, now()), "medicine", t("msg.cured", { name: petName(pet) })), "warn");
  const bEvo = btn("evolve", "btn.evolve", () => hooks.openEvolve(), "primary pulse");
  const bPickUp = h("button", { class: "btn primary pickup", onclick: () => pickUp() });

  // --- Mod Taska ---
  const hm = (ms: number) => { const m = Math.round(ms / 60000); return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`; };
  function pickUp() {
    const r = pickUpFromDaycare(pet, now());
    if (!r.ok) return;
    hooks.setPet(r.state); pet = r.state;
    sfx("select"); toast(t("taska.back", { name: petName(pet) }));
    actor.trigger("pet", performance.now());
    render();
  }
  function sendAway(): boolean {
    const r = sendToDaycare(pet, now());
    if (!r.ok) { sfx("error"); toast(t(`msg.${r.fail!}` as TextKey, { name: petName(pet) })); return false; }
    hooks.setPet(r.state); pet = r.state;
    sfx("tap"); toast(t("taska.sent", { name: petName(pet), left: hm(daycareLeftMs(pet, now())) }));
    render();
    return true;
  }
  let announcedAuto = Number(sessionStorage.getItem("raksa:taskaAuto") ?? 0);

  /** Bahagian tambahan dalam Settings (Mod Taska). */
  const settingsExtra = (): HTMLElement[] => {
    const name = petName(pet);
    const away = inDaycare(pet);
    const left = daycareLeftMs(pet, now());
    const go = h("button", { class: `btn ${away ? "primary" : ""}` },
      away ? t("taska.pickup", { name }) : t("taska.send", { name }));
    go.disabled = !away && left < 60000;
    go.onclick = () => { if (away) pickUp(); else if (!sendAway()) return; go.closest(".panel")?.remove(); };
    return [h("section", { class: "card stack" },
      h("strong", {}, t("taska.title")),
      h("p", { class: "small" }, t("taska.hint", { name, max: Math.round(DAYCARE_MAX_MS / 3600000) })),
      h("p", { class: "small muted" }, t("taska.left", { left: hm(left) })),
      go)];
  };

  const meter = (key: TextKey, value: Node) => h("div", { class: "meter" }, h("span", { class: "label" }, t(key)), value);
  const screen = h("main", { class: "home" },
    cv,
    h("header", { class: "hud card" },
      h("div", { class: "row between" }, h("div", { class: "row" }, nameEl, lvEl),
        h("div", { class: "row" }, soundButton(),
          btn("town", "town.enter", async () => {
            if (pet.asleep) { sfx("error"); toast(t("town.asleep", { name: petName(pet) })); return; }
            if (inDaycare(pet)) { sfx("error"); toast(t("town.away", { name: petName(pet) })); return; }
            // Bandar perlukan internet: semak server dulu, jangan buka mod solo.
            if (townChecking) return;
            townChecking = true;
            const slow = setTimeout(() => toast(t("town.connecting")), 800);
            const ok = await serverReachable();
            clearTimeout(slow);
            townChecking = false;
            if (!ok) { sfx("error"); toast(t("town.needNet")); return; }
            sfx("select");
            enterTown(pet, {
              onExit: () => render(),
              battle: {
                check: () => {
                  const p = catchUp(hooks.getPet(), now()), fail = canBattle(p), name = petName(p);
                  return fail ? (fail === "penat" ? t("battle.tired", { name }) : t(`msg.${fail}` as TextKey, { name })) : null;
                },
                award: (won: boolean) => {
                  const r = battleCpu(hooks.getPet(), won, now());
                  result(r);
                  return r.ok ? r.exp ?? 0 : null;
                },
              },
              tag: {
                check: () => {
                  const p = catchUp(hooks.getPet(), now()), fail = canTag(p), name = petName(p);
                  return fail ? (fail === "penat" ? t("tag.tired", { name }) : t(`msg.${fail}` as TextKey, { name })) : null;
                },
                award: () => {
                  const r = tagGame(hooks.getPet(), now());
                  result(r);
                  return r.ok ? r.exp ?? 0 : null;
                },
              },
            });
          }, "small-icon"),
          btn("dex", "menu.dex", async () => { sfx("tap"); showDex({ dex: await hooks.getDex(), current: pet.species }); }, "small-icon"),
          btn("settings", "menu.settings", () => {
            sfx("tap");
            showSettings({ logout: hooks.logout, deleteAccount: hooks.deleteAccount, resetDevice: hooks.resetDevice, resetPet: hooks.resetPet, extra: settingsExtra() });
          }, "small-icon"))),
      h("div", { class: "bar exp", title: "EXP" }, expFill),
      evoWaitEl,
      h("div", { class: "meters" },
        meter("home.hunger", hungerEl),
        meter("home.happy", happyEl),
        meter("home.energy", h("div", { class: "row" }, h("div", { class: "bar" }, energyFill), energyNum)))),
    h("div", { class: "spacer" }),
    statusEl,
    h("div", { class: "hud actions" }, bFeed, bSnack, bTrain, bBattle, bClean, bLight, bWake, bMed, bEvo, bPickUp),
    syncEl,
  );

  // --- Render DOM ---
  const hearts = (el: HTMLElement, n: number) => {
    if (el.dataset.n === String(n)) return;
    el.dataset.n = String(n);
    el.innerHTML = Array.from({ length: HEARTS_MAX }, (_, i) => heartSvg(i < n)).join("");
    el.setAttribute("aria-label", `${n}/${HEARTS_MAX}`);
  };
  function render() {
    const c = creature(pet.species);
    nameEl.textContent = petName(pet);
    lvEl.textContent = `${pet.nickname ? `${c.name} · ` : ""}${t(`stage.${c.stage}` as TextKey)} · ${t("home.level", { lv: pet.level })}`;
    const need = expToNext(pet.level);
    expFill.style.width = `${Number.isFinite(need) ? Math.min(100, (pet.exp / need) * 100) : 100}%`;
    // EXP penuh tapi tahap ini belum cukup lama: tunjuk baki masa
    const wait = evolveExpDone(pet) ? evolveWaitMs(pet) : 0;
    evoWaitEl.hidden = wait <= 0;
    if (wait > 0) {
      const hrs = Math.floor(wait / 3600_000), mins = Math.ceil((wait % 3600_000) / 60_000);
      evoWaitEl.textContent = t("home.evoWait", { time: hrs ? `${hrs}h ${mins}m` : `${mins}m` });
    }
    hearts(hungerEl, pet.hunger);
    hearts(happyEl, pet.happy);
    energyFill.style.width = `${(pet.energy / ENERGY_MAX) * 100}%`;
    energyNum.textContent = String(Math.floor(pet.energy));
    if (bLight.dataset.on !== String(pet.lightsOn)) {
      bLight.dataset.on = String(pet.lightsOn);
      setIcon(bLight, pet.lightsOn ? "lightOn" : "lightOff", pet.lightsOn ? "btn.lightsOff" : "btn.lightsOn");
      bLight.classList.toggle("dark", !pet.lightsOn);
    }
    bMed.hidden = !pet.sick;
    const ready = evolveReady(pet);
    bEvo.hidden = !ready;
    const busy = actor.busy(performance.now());
    for (const b of [bFeed, bSnack, bTrain, bBattle, bClean, bLight]) b.disabled = pet.asleep || busy;
    bLight.disabled = busy;
    const away = inDaycare(pet);
    screen.classList.toggle("away", away);
    bPickUp.hidden = !away;
    for (const b of [bFeed, bSnack, bTrain, bBattle, bClean, bLight]) b.hidden = away;
    bWake.hidden = !pet.asleep || away;
    if (away) { bMed.hidden = true; bEvo.hidden = true; }
    bPickUp.textContent = t("taska.pickup", { name: petName(pet) });
    const auto = pet.daycare?.autoReturnedAt ?? 0;
    if (auto && auto !== announcedAuto) {
      announcedAuto = auto; sessionStorage.setItem("raksa:taskaAuto", String(auto));
      toast(t("taska.autoBack", { name: petName(pet) }));
    }

    const lines: string[] = [];
    if (away) lines.push(t("taska.status", { name: petName(pet), left: hm(daycareLeftMs(pet, now())) }));
    const sleepIn = away ? 0 : sleepingInMin(pet, now());
    if (sleepIn > 0) lines.push(t("msg.sleepingIn", { name: petName(pet), left: hm(sleepIn * 60_000) }));
    else if (pet.asleep && !away) lines.push(t("msg.sleepingWake"));
    const woke = away ? 0 : wokeLeftMs(pet, now());
    if (woke > 0) lines.push(t("msg.wokeLeft", { name: petName(pet), left: hm(woke) }) + ((pet.sleepDebtMin ?? 0) > 0 ? ` ${t("msg.wokeDebt", { left: hm((pet.sleepDebtMin ?? 0) * 60_000) })}` : ""));
    if (pet.sick) lines.push(t("msg.sick", { name: petName(pet) }));
    const m = mistakesInWindow(pet);
    if (m > 0 && !pet.sick) lines.push(t("msg.mistakes", { n: m, mult: expMultiplier(pet).toFixed(1) }));
    if (ready) lines.push(t("msg.ready", { name: petName(pet) }));
    statusEl.textContent = lines.join(" · ");
    statusEl.hidden = !lines.length;
    syncEl.textContent = hooks.status();
    syncEl.hidden = !syncEl.textContent;

    if (ready && !promptedEvolve) { promptedEvolve = true; hooks.openEvolve(); }
    if (!ready) promptedEvolve = false;
  }

  // --- Saiz dunia: penuhi bingkai, piksel seni = k piksel CSS (integer) ---
  function fit() {
    const el = app();
    if (!el?.isConnected) return; // bingkai dibuang (contoh semasa ujian / log keluar)
    const r = { width: el.clientWidth, height: el.clientHeight };
    if (!r.width) return;
    const k = Math.max(1, Math.round(Math.min(r.width, r.height) / TARGET_W));
    W = Math.ceil(r.width / k); H = Math.ceil(r.height / k);
    cv.width = W; cv.height = H;
    g.imageSmoothingEnabled = false;
    cv.style.width = `${W * k}px`;
    cv.style.height = `${H * k}px`;
    cv.style.left = `${Math.floor((r.width - W * k) / 2)}px`;
  }
  const ro = new ResizeObserver(fit);
  ro.observe(app());

  // --- Lukis dunia ---
  let raf = 0;
  let imgs: { front: HTMLImageElement; right: HTMLImageElement } | null = null;
  let spriteId = "";
  function draw(tm: number) {
    if (spriteId !== pet.species) {
      spriteId = pet.species;
      imgs = null;
      const c = creature(pet.species);
      Promise.all([loadImage(c.sprite.front), loadImage(c.sprite.right)])
        .then(([front, right]) => { if (spriteId === c.id) imgs = { front, right }; });
    }
    const dark = pet.asleep && !pet.lightsOn;
    const L = drawScene(g, {
      W, H, t: tm, hour: localHour(Date.now(), pet.tzOffsetMin), asleep: pet.asleep, lightsOn: pet.lightsOn,
    });
    layout = L;
    if (dark) { g.fillStyle = "rgba(10, 8, 30, 0.5)"; g.fillRect(0, 0, W, H); }
    poopSpots(L).slice(0, pet.poop).forEach((p, i) => drawPoop(g, p.x, p.y, tm + i * 300));
    if (inDaycare(pet)) drawDaycareSign(g, L.centerX, L.feetY, tm);
    else actor.draw(g, tm, pet, L, imgs, evolveReady(pet), dark);
    raf = requestAnimationFrame(draw);
  }

  // Tekan pet = usap (hanya animasi, tiada kesan pada state).
  cv.addEventListener("pointerdown", (e) => {
    const r = cv.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W, y = ((e.clientY - r.top) / r.height) * H;
    if (inDaycare(pet) || !actor.hitTest(x, y)) return;
    if (pet.asleep) toast(t("msg.tidur", { name: petName(pet) }));
    else { actor.trigger("pet", performance.now()); sfx("pet"); }
  });

  // --- Gelung masa: catch-up setiap saat (fungsi step yang sama dengan offline) ---
  const timer = window.setInterval(() => {
    const next = catchUp(hooks.getPet(), now());
    if (next !== hooks.getPet()) hooks.setPet(next);
    pet = next;
    render();
  }, 1000);

  music("home");
  mount(screen, () => { cancelAnimationFrame(raf); clearInterval(timer); ro.disconnect(); });
  fit();
  render();
  raf = requestAnimationFrame(draw);
}

// --- Najis: tempat tetap di tepi laman, dengan garis bau beralun ---
function poopSpots(L: SceneLayout): { x: number; y: number }[] {
  return [[22, -2], [-30, 1], [32, 4], [-20, 5]].map(([dx, dy]) => ({ x: L.centerX + dx, y: L.feetY + dy - 6 }));
}
function drawPoop(g: CanvasRenderingContext2D, x: number, y: number, tm: number) {
  const rows = ["...k...", "..kbk..", ".kbbbk.", "kbhbbbk", "kbbbbbk", ".kkkkk."];
  const col: Record<string, string> = { k: "#3A2614", b: "#7A5230", h: "#A0703F" };
  rows.forEach((r, j) => [...r].forEach((ch, i) => { if (col[ch]) { g.fillStyle = col[ch]; g.fillRect(x + i, y + j, 1, 1); } }));
  g.globalAlpha = 0.7;
  g.fillStyle = "#9DB86A";
  for (const ox of [1, 5]) for (let k = 0; k < 4; k++) {
    const yy = y - 3 - k - (Math.floor(tm / 250) % 2);
    g.fillRect(x + ox + ((k + Math.floor(tm / 250)) % 2), yy, 1, 1);
  }
  g.globalAlpha = 1;
}

/** Papan tanda "Taska" di tempat pet berdiri semasa pet di taska. */
function drawDaycareSign(g: CanvasRenderingContext2D, cx: number, feetY: number, t: number) {
  const x = Math.round(cx - 14), y = Math.round(feetY - 26);
  g.fillStyle = "#6B4A2A"; g.fillRect(x + 13, y + 14, 2, 12);                 // tiang
  g.fillStyle = "#1E1B16"; g.fillRect(x, y, 28, 15);                           // bingkai
  g.fillStyle = "#F4E3BE"; g.fillRect(x + 1, y + 1, 26, 13);
  g.fillStyle = "#E0453A";                                                     // hati
  const by = y + 4 + (Math.floor(t / 600) % 2);
  g.fillRect(x + 4, by, 2, 1); g.fillRect(x + 7, by, 2, 1); g.fillRect(x + 3, by + 1, 7, 2);
  g.fillRect(x + 4, by + 3, 5, 1); g.fillRect(x + 5, by + 4, 3, 1); g.fillRect(x + 6, by + 5, 1, 1);
  g.fillStyle = "#1E1B16"; for (let i = 0; i < 3; i++) g.fillRect(x + 13 + i * 4, y + 5 + (i % 2), 3, 1); // "zzz" kecil
  g.fillRect(x + 13, y + 9, 11, 1);
}

/** Server bandar boleh dihubungi? (offline / server tidur lama → false) */
let townChecking = false;
async function serverReachable(): Promise<boolean> {
  if (!navigator.onLine) return false;
  if (!townOnline) return true; // mod Supabase: tiada server bandar sendiri
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 60_000); // Render percuma mungkin ambil ~50s untuk bangun
  try {
    const r = await fetch("/api/health", { cache: "no-store", signal: ctl.signal });
    return r.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
