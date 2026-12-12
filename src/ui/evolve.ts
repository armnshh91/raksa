// Skrin pilih evolve A/B. Siluet + jenis watak; nama hanya dipapar jika sudah ada dalam Ensiklopedia.
import { creature, evolveOptions, type Creature, type PetState } from "../game/pet";
import { t, type TextKey } from "../i18n";
import { h, mount } from "./dom";
import { drawSprite, loadImage, pixelCanvas, silhouette } from "./sprites";
import { music, sfx } from "./sound";

const S = 4;

export function showEvolve(pet: PetState, dex: string[], onChoose: (c: "A" | "B") => void, onLater: () => void) {
  const opts = evolveOptions(pet)!;
  const from = creature(pet.species);
  let armed: "A" | "B" | null = null;
  const buttons: Record<"A" | "B", HTMLButtonElement> = {} as never;

  const card = (choice: "A" | "B", c: Creature) => {
    const known = dex.includes(c.id);
    const [cv, g] = pixelCanvas(24 * S, 24 * S, "evo-sprite");
    loadImage(c.sprite.front).then((im) => {
      const off = (24 - c.sprite.size) * S;
      drawSprite(g, known ? im : silhouette(im), off / 2, off, S);
    });
    const btn = h("button", { class: "btn primary" }, t("evo.pick"));
    btn.onclick = () => {
      sfx("select");
      if (armed !== choice) { // tekan dua kali untuk sahkan, sebab pilihan kekal
        armed = choice;
        buttons.A.textContent = buttons.B.textContent = t("evo.pick");
        btn.textContent = t("evo.sure");
        return;
      }
      buttons.A.disabled = buttons.B.disabled = true;
      onChoose(choice);
    };
    buttons[choice] = btn;
    return h("div", { class: `card evo-card ${choice === "A" ? "serang" : "tahan"}` },
      h("strong", {}, t(choice === "A" ? "evo.A" : "evo.B")), cv,
      h("span", {}, known ? c.name : t("evo.unknown")),
      h("span", { class: "chip" }, t(`arch.${c.archetype}` as TextKey)), btn);
  };

  mount(h("main", { class: "screen" },
    h("h2", {}, t("evo.title", { name: from.name })),
    h("p", { class: "small" }, t("evo.hint")),
    h("div", { class: "evo-grid" }, card("A", opts.A), card("B", opts.B)),
    h("button", { class: "btn ghost", onclick: onLater }, t("evo.later"))));
}

export async function showEvolveResult(fromId: string, toId: string, done: () => void) {
  const from = creature(fromId), to = creature(toId);
  const [cv, g] = pixelCanvas(32 * S, 28 * S, "stage");
  const label = h("p", { class: "tagline" }, "…");
  const ok = h("button", { class: "btn primary", onclick: () => { sfx("tap"); done(); }, hidden: true }, t("evo.ok"));
  mount(h("main", { class: "screen" }, cv, label, ok));
  const [a, b] = await Promise.all([loadImage(from.sprite.front), loadImage(to.sprite.front)]);
  music(null);
  sfx("evolve");
  const place = (im: HTMLImageElement) => [((32 - im.width) / 2) * S, (28 - im.height) * S] as const;
  const start = performance.now();
  const frame = (tm: number) => {
    const e = tm - start;
    g.clearRect(0, 0, cv.width, cv.height);
    if (e < 1600) { // berkelip antara bentuk lama dan siluet baru, makin laju
      const flip = Math.floor(e / Math.max(60, 300 - e / 6)) % 2;
      const im = flip ? silhouette(b, "#FFFFFF") : a;
      const [x, y] = place(flip ? b : a);
      if (flip) { g.fillStyle = "#FFD84A"; g.fillRect(0, 0, cv.width, cv.height); }
      drawSprite(g, im, x, y, S);
      requestAnimationFrame(frame);
    } else {
      const [x, y] = place(b);
      drawSprite(g, b, x, y, S);
      label.textContent = t("evo.result", { from: from.name, to: to.name });
      ok.hidden = false;
      ok.focus();
    }
  };
  requestAnimationFrame(frame);
}
