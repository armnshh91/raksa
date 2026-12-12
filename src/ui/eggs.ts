// Skrin pilih telur. MVP: hanya telur dalam eggs.available boleh dipilih.
import eggsData from "../data/eggs.json";
import { music, sfx } from "./sound";
import { creature, hatch, PET_NAME_RE, type PetState } from "../game/pet";
import { checkPetName } from "../net/api";
import { errText } from "./errors";
import type { Egg } from "../game/rules";
import { t, type TextKey } from "../i18n";
import { h, mount } from "./dom";
import { drawSprite, loadImage, pixelCanvas } from "./sprites";

const S = 4;

/**
 * Pilih telur → menetas → beri nama (kekal, unik). `claim` simpan pet pertama ke server
 * (tuntut nama); jika ia gagal (contoh nama diambil), pemain cuba nama lain.
 */
export function showEggSelect(claim: (pet: PetState) => Promise<void>, onHatched: (pet: PetState) => void) {
  const available = new Set(eggsData.available as Egg[]);
  let chosen: Egg | null = null;
  const go = h("button", { class: "btn primary", disabled: true }, t("egg.hatch"));

  const cards = (eggsData.order as Egg[]).map((egg) => {
    const open = available.has(egg);
    const [cv, g] = pixelCanvas(16 * S, 16 * S, "egg-sprite");
    loadImage((eggsData.sprite as Record<Egg, string>)[egg]).then((im) => drawSprite(g, im, 0, 0, S));
    const lockText = egg === "Moonlit" ? t("egg.lockedMoonlit") : t("egg.locked");
    const card = h("button", {
      class: `card egg ${egg.toLowerCase()}`, disabled: !open, "aria-pressed": "false",
      onclick: () => {
        sfx("select");
        chosen = egg;
        for (const c of cards) c.setAttribute("aria-pressed", String(c === card));
        go.disabled = false;
      },
    }, cv, h("strong", {}, egg), h("span", { class: "small" }, open ? t(`egg.${egg}` as TextKey) : lockText));
    return card;
  });

  go.onclick = () => chosen && hatchAnimation(chosen, claim, onHatched);
  mount(h("main", { class: "screen" }, h("h2", {}, t("egg.title")), h("div", { class: "egg-grid" }, ...cards), go));
}

/** Telur bergoyang, retak, kemudian bayi muncul. */
async function hatchAnimation(egg: Egg, claim: (pet: PetState) => Promise<void>, onHatched: (pet: PetState) => void) {
  const now = Date.now();
  const pet = hatch(egg, crypto.randomUUID(), now, -new Date().getTimezoneOffset());
  const baby = creature(pet.species);
  const [cv, g] = pixelCanvas(48 * S, 32 * S, "stage");
  const label = h("p", { class: "tagline", "aria-live": "polite" }, t("egg.hatching"));
  const nameSlot = h("div", { class: "name-slot" });
  mount(h("main", { class: "screen" }, cv, label, nameSlot));

  const [eggIm, babyIm] = await Promise.all([
    loadImage((eggsData.sprite as Record<Egg, string>)[egg]), loadImage(baby.sprite.front),
  ]);
  const start = performance.now();
  music(null);
  let cracks = 0, hatchedSfx = false;
  const cx = (48 - 16) / 2 * S, cy = (32 - 16) * S;
  const frame = (tm: number) => {
    const e = tm - start;
    g.clearRect(0, 0, cv.width, cv.height);
    if (e < 1800) {
      const wobble = Math.round(Math.sin(e / (e > 1200 ? 40 : 90)) * 1.5) * S; // makin laju sebelum menetas
      drawSprite(g, eggIm, cx + wobble, cy, S);
      if (e > 500 + cracks * 450) { cracks++; sfx("crack"); }
      requestAnimationFrame(frame);
    } else if (e < 2100) {
      if (!hatchedSfx) { hatchedSfx = true; sfx("hatch"); }
      g.fillStyle = "#FFD84A"; // kilat menetas
      g.fillRect(0, 0, cv.width, cv.height);
      requestAnimationFrame(frame);
    } else {
      drawSprite(g, babyIm, cx, cy, S);
      label.textContent = t("egg.hatched", { name: baby.name });
      nameSlot.append(nameForm(pet, claim, onHatched));
    }
  };
  requestAnimationFrame(frame);
}

/** Beri nama bayi. Tekan dua kali untuk sahkan sebab nama tak boleh tukar. */
function nameForm(base: PetState, claim: (pet: PetState) => Promise<void>, onHatched: (pet: PetState) => void) {
  const input = h("input", { type: "text", maxlength: 12, autocomplete: "off", required: true, placeholder: t("pet.namePlaceholder") });
  const info = h("p", { class: "note", "aria-live": "polite" }, t("pet.nameHint"));
  const submit = h("button", { type: "submit", class: "btn primary" }, t("pet.nameSave"));
  let armed = "";
  let checkTimer = 0;
  const clean = () => input.value.trim().replace(/\s+/g, " ");
  input.oninput = () => {
    armed = ""; submit.textContent = t("pet.nameSave");
    clearTimeout(checkTimer);
    const name = clean();
    if (!name) { info.textContent = t("pet.nameHint"); return; }
    if (!PET_NAME_RE.test(name)) { info.textContent = t("pet.nameInvalid"); return; }
    checkTimer = window.setTimeout(async () => {
      try {
        const r = await checkPetName(name);
        if (clean() === name) info.textContent = r === "taken" ? t("err.name_taken") : t("pet.nameFree", { name });
      } catch { /* semakan awal sahaja */ }
    }, 350);
  };
  const form = h("form", { class: "card stack name-form" }, h("h2", {}, t("pet.nameTitle")), input, info, submit);
  form.onsubmit = async (e) => {
    e.preventDefault();
    const name = clean();
    if (!PET_NAME_RE.test(name)) { info.textContent = t("pet.nameInvalid"); return; }
    if (armed !== name) { armed = name; submit.textContent = t("pet.nameSure", { name }); sfx("tap"); return; }
    submit.disabled = true; input.disabled = true;
    const pet: PetState = { ...base, nickname: name };
    try {
      await claim(pet);
      sfx("levelUp");
      onHatched(pet);
    } catch (err) {
      sfx("error");
      info.textContent = errText(err);
      armed = ""; submit.textContent = t("pet.nameSave");
      submit.disabled = false; input.disabled = false; input.focus();
    }
  };
  setTimeout(() => input.focus(), 50);
  return form;
}
