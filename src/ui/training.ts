// Training: pemain pilih mini-game (Kampung Run atau Dummy Fight). Skor 0..1 → EXP melalui train() dalam pet.ts.
import type { FighterSpec } from "../game/battle";
import { creature, CREATURES, petName, type PetState } from "../game/pet";
import type { TextKey } from "../i18n";
import { t } from "../i18n";
import { app, h } from "./dom";
import { iconSvg } from "./icons";
import { pickOpponent } from "./minigame/battle";
import { playArena } from "./minigame/arena";
import { playFight } from "./minigame/fight";
import { playRun } from "./minigame/run";
import { drawObstacle } from "./scene";
import { sfx } from "./sound";
import { drawSprite, loadImage, pixelCanvas } from "./sprites";

export type TrainingGame = "run" | "fight";

/** Kad pilihan dengan pratonton pixel kecil. Pulangkan pilihan, atau null jika batal. */
export function chooseTraining(pet: PetState): Promise<TrainingGame | null> {
  return new Promise((resolve) => {
    const c = creature(pet.species);
    const preview = (kind: TrainingGame) => {
      const [cv, g] = pixelCanvas(64, 36, "train-preview");
      g.fillStyle = kind === "run" ? "#9BD5F4" : "#F4D9A8"; g.fillRect(0, 0, 64, 36);
      g.fillStyle = "#86CC6C"; g.fillRect(0, 26, 64, 10);
      g.fillStyle = "#E3C58E"; g.fillRect(0, 29, 64, 4);
      loadImage(c.sprite.right).then((im) => {
        drawSprite(g, im, kind === "run" ? 6 : 10, (kind === "run" ? 14 : 30) - im.height, 1);
        if (kind === "run") drawObstacle(g, "rock", 38, 30, 0);
        else drawDummyMini(g, 40, 30);
      });
      return cv;
    };
    const card = (kind: TrainingGame) => {
      const b = h("button", { class: `card train-card ${kind}` },
        preview(kind),
        h("strong", {}, t(kind === "run" ? "run.title" : "fight.title")),
        h("span", { class: "small" }, t(kind === "run" ? "train.runDesc" : "train.fightDesc")),
        h("span", { class: "btn primary play" }, t("train.play")));
      b.onclick = () => { sfx("select"); overlay.remove(); resolve(kind); };
      return b;
    };
    const cancel = h("button", { class: "btn icon small-icon", "aria-label": t("train.cancel"), title: t("train.cancel") });
    cancel.innerHTML = iconSvg("close");
    cancel.onclick = () => { sfx("tap"); overlay.remove(); resolve(null); };
    const overlay = h("div", { class: "overlay" },
      h("div", { class: "card stack train-pick" },
        h("div", { class: "row between" }, h("h2", {}, t("train.pick")), cancel),
        card("run"), card("fight")));
    app().append(overlay);
  });
}

function drawDummyMini(g: CanvasRenderingContext2D, x: number, track: number) {
  const k = "#1E1B16";
  g.fillStyle = "#8F5E32"; g.fillRect(x + 6, track - 14, 2, 14);   // tiang
  g.fillStyle = "#B07A45"; g.fillRect(x, track - 16, 14, 2);       // tangan
  g.fillStyle = k; g.fillRect(x + 3, track - 26, 8, 8);            // kepala
  g.fillStyle = "#E8C872"; g.fillRect(x + 4, track - 25, 6, 6);
  g.fillStyle = "#E0453A"; g.fillRect(x + 5, track - 24, 4, 4);
  g.fillStyle = "#FFFFFF"; g.fillRect(x + 6, track - 23, 2, 2);
  g.fillStyle = "#E8C872"; g.fillRect(x + 4, track - 13, 6, 7);    // badan
}

/** Pilih dan main. Pulangkan true jika permainan dimainkan hingga habis. */
export async function startTraining(o: { pet: PetState; hour: number; award: (score: number) => number | null }): Promise<boolean> {
  o = { ...o, pet: devStandIn(o.pet) };
  const game = await chooseTraining(o.pet);
  if (!game) return false;
  const res = game === "run"
    ? await playRun({ species: o.pet.species, hour: o.hour, award: o.award })
    : await playFight({ pet: o.pet, hour: o.hour, award: o.award });
  return res !== null;
}

/**
 * Dev sahaja: `?as=<id watak>` (contoh `?as=kadalfire`) main training sebagai watak lain untuk cuba gaya serangan.
 * Hanya rupa & stat dalam mini-game berubah; EXP tetap masuk ke pet sebenar dan save tidak diusik.
 */
function devStandIn(pet: PetState): PetState {
  if (!import.meta.env.DEV) return pet;
  const id = new URLSearchParams(location.search).get("as");
  const c = id ? CREATURES.find((x) => x.id === id) : undefined;
  if (!c) return pet;
  const minLevel: Record<string, number> = { Bayi: 1, Kecil: 6, Remaja: 20, Dewasa: 35 };
  return { ...pet, species: c.id, egg: c.egg as PetState["egg"], level: Math.max(pet.level, (minLevel[c.stage] ?? 1) + 7) };
}

/** Pratonton lawan CPU: kau vs lawan, boleh tukar lawan. Pulangkan lawan dipilih, atau null jika batal. */
export function chooseOpponent(pet: PetState): Promise<FighterSpec | null> {
  return new Promise((resolve) => {
    let foe = pickOpponent(pet);
    const sideCard = (id: string, level: number, cls: string, label?: string) => {
      const c = creature(id);
      const [cv, g] = pixelCanvas(24, 24, "vs-sprite");
      loadImage(c.sprite.front).then((im) => drawSprite(g, im, Math.round((24 - im.width) / 2), 24 - im.height, 1));
      return h("div", { class: `vs-card ${cls}` }, cv, h("strong", {}, label ?? c.name),
        h("span", { class: "small" }, `Lv${level}`), h("span", { class: "chip" }, t(`arch.${c.archetype}` as TextKey)));
    };
    const foeSlot = h("div", { class: "vs-slot" });
    const paintFoe = () => foeSlot.replaceChildren(sideCard(foe.id, foe.level, "foe"));
    paintFoe();
    const fight = h("button", { class: "btn primary" }, t("battle.fight"));
    const reroll = h("button", { class: "btn ghost" }, t("battle.reroll"));
    const cancel = h("button", { class: "btn icon small-icon", "aria-label": t("train.cancel"), title: t("train.cancel") });
    cancel.innerHTML = iconSvg("close");
    const overlay = h("div", { class: "overlay" },
      h("div", { class: "card stack vs-pick" },
        h("div", { class: "row between" }, h("h2", {}, t("battle.vs")), cancel),
        h("div", { class: "vs-row" }, sideCard(pet.species, pet.level, "me", petName(pet)), h("span", { class: "vs" }, "VS"), foeSlot),
        h("p", { class: "small muted" }, t("battle.record", { w: pet.counters.wins, b: pet.counters.battles })),
        fight, reroll));
    fight.onclick = () => { sfx("select"); overlay.remove(); resolve(foe); };
    reroll.onclick = () => {
      sfx("tap");
      let next = pickOpponent(pet);
      for (let i = 0; i < 5 && next.id === foe.id; i++) next = pickOpponent(pet);
      foe = next; paintFoe();
    };
    cancel.onclick = () => { sfx("tap"); overlay.remove(); resolve(null); };
    app().append(overlay);
  });
}

/** Battle CPU penuh: pratonton lawan → battle. Pulangkan true jika battle dimainkan hingga habis. */
export async function startBattle(o: { pet: PetState; hour: number; award: (won: boolean) => number | null }): Promise<boolean> {
  const pet = devStandIn(o.pet);
  const foe = await chooseOpponent(pet);
  if (!foe) return false;
  const res = await playArena({ pet, hour: o.hour, award: o.award, opponent: foe });
  return res !== null;
}
