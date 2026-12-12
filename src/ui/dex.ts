// Ensiklopedia (Dex): semua watak ikut telur & tahap. Watak yang pernah dibela (dex) tunjuk rupa & butiran;
// yang belum = siluet "???". Telur yang belum dibuka = "Coming soon". Panel penuh di atas rumah (potret).
import archetypes from "../data/archetypes.json";
import eggsData from "../data/eggs.json";
import supersData from "../data/supers.json";
import { creature, CREATURES, type Creature } from "../game/pet";
import { EVOLVE_MIN_STAGE_MS, MAX_LEVEL, STAGE_RANGE, type Stage } from "../game/rules";
import { t, type TextKey } from "../i18n";
import { app, h } from "./dom";
import { iconSvg } from "./icons";
import { sfx } from "./sound";
import { drawSprite, loadImage, pixelCanvas, silhouette } from "./sprites";

const STAGES = ["Bayi", "Kecil", "Remaja", "Dewasa"] as const;
const EGGS = eggsData.order as string[];
const COLOR = eggsData.color as Record<string, string>;

/** "Lv6–19 · Evolve at Lv20 (min 1 day)" atau "Lv35–50 · Max Lv50". */
function stageLevels(st: Stage): string {
  const [lo, hi] = STAGE_RANGE[st];
  const range = t("dex.lvRange", { lo, hi });
  if (st === "Dewasa") return `${range} · ${t("dex.maxLv", { lv: MAX_LEVEL })}`;
  const days = Math.round(EVOLVE_MIN_STAGE_MS[st] / 86_400_000);
  return `${range} · ${t("dex.evolveAt", { lv: hi + 1 })}${days ? ` ${days === 1 ? t("dex.minDay1") : t("dex.minDays", { n: days })}` : ""}`;
}

function spriteCanvas(c: Creature, known: boolean, px: number, cls: string) {
  const [cv, g] = pixelCanvas(c.sprite.size, c.sprite.size, cls);
  cv.style.width = cv.style.height = `${px}px`;
  loadImage(c.sprite.front).then((im) => drawSprite(g, known ? im : silhouette(im), 0, 0, 1)).catch(() => {});
  return cv;
}

export function showDex(o: { dex: string[]; current: string }) {
  const known = new Set(o.dex);
  const open = new Set<string>(eggsData.available);
  let egg = creature(o.current).egg as string;

  const close = h("button", { class: "btn icon small-icon", "aria-label": t("common.close"), title: t("common.close") });
  close.innerHTML = iconSvg("close");
  const tabs = h("div", { class: "dex-tabs", role: "tablist" });
  const body = h("div", { class: "dex-body" });
  const count = h("span", { class: "small" });
  const panel = h("div", { class: "panel dex" },
    h("header", { class: "row between" }, h("h2", {}, t("dex.title")), close),
    count, tabs, body);
  app().append(panel);
  close.onclick = () => { sfx("tap"); panel.remove(); };

  const total = CREATURES.filter((c) => open.has(c.egg));
  count.textContent = t("dex.count", { n: total.filter((c) => known.has(c.id)).length, total: total.length });

  const paintTabs = () => tabs.replaceChildren(...EGGS.map((e) => {
    const b = h("button", { class: `tab${e === egg ? " on" : ""}`, role: "tab", "aria-selected": String(e === egg) }, e);
    b.style.borderBottomColor = COLOR[e];
    b.onclick = () => { sfx("tap"); egg = e; paintTabs(); paint(); };
    return b;
  }));

  const paint = () => {
    if (!open.has(egg)) {
      body.replaceChildren(h("p", { class: "dex-soon" }, t("dex.soon", { egg })));
      return;
    }
    body.replaceChildren(...STAGES.map((st) => {
      const list = CREATURES.filter((c) => c.egg === egg && c.stage === st);
      return h("section", {},
        h("h3", {}, t(`stage.${st}` as TextKey), h("span", { class: "dex-lv" }, stageLevels(st))),
        h("div", { class: "dex-grid" }, ...list.map((c) => {
          const k = known.has(c.id);
          const cell = h("button", { class: `dex-cell${k ? "" : " unknown"}${c.id === o.current ? " mine" : ""}`, "aria-label": k ? c.name : "???" },
            spriteCanvas(c, k, 48, "dex-sprite"), h("span", {}, k ? c.name : "???"), atkTag(c));
          cell.onclick = () => { sfx("tap"); if (k) detail(c); };
          return cell;
        })));
    }));
  };

  /** Watak serang jauh: ikut creatures.json (cth. Kecil laluan A) atau archetype. */
  const isRanged = (c: Creature) =>
    (c.attack ?? (archetypes[c.archetype as keyof typeof archetypes] as { attack?: string }).attack) === "range";
  const atkTag = (c: Creature) =>
    h("span", { class: `dex-atk${isRanged(c) ? " range" : ""}` }, t(isRanged(c) ? "dex.range" : "dex.melee"));

  const detail = (c: Creature) => {
    const a = archetypes[c.archetype as keyof typeof archetypes] as { text: string };
    const sup = c.super ? (supersData.supers as Record<string, { description: string }>)[c.super] : null;
    const nameOf = (id: string | null) => (id ? (known.has(id) ? creature(id).name : "???") : "—");
    const stat = (k: TextKey, v: number) => h("div", { class: "stat" }, h("span", { class: "small" }, t(k)), h("strong", {}, String(v)));
    const back = h("button", { class: "btn primary" }, t("common.back"));
    const card = h("div", { class: "card stack dex-detail" },
      h("div", { class: "row" }, spriteCanvas(c, true, 96, "dex-big"),
        h("div", { class: "stack tight" },
          h("strong", { class: "dex-name" }, c.name),
          h("span", { class: "small" }, `${c.egg} · ${t(`stage.${c.stage}` as TextKey)}${c.id === o.current ? ` · ${t("dex.yours")}` : ""}`),
          h("div", { class: "row tight" }, h("span", { class: "chip" }, t(`arch.${c.archetype}` as TextKey)), atkTag(c)),
          h("span", { class: "small" }, a.text),
          h("span", { class: "small dex-evo" }, stageLevels(c.stage as Stage)))),
      h("div", { class: "dex-stats" }, stat("dex.hp", c.base.hp), stat("dex.atk", c.base.atk), stat("dex.def", c.base.def), stat("dex.spd", c.base.spd)),
      sup && c.stage === "Dewasa" ? h("p", { class: "small" }, h("strong", {}, `${t("fight.super")}: `), sup.description) : null,
      h("p", { class: "small muted" }, t("dex.tree", { from: nameOf(c.parent), a: nameOf(c.evolvesTo?.A ?? null), b: nameOf(c.evolvesTo?.B ?? null) })),
      back);
    const ov = h("div", { class: "overlay" }, card);
    back.onclick = () => { sfx("tap"); ov.remove(); };
    panel.append(ov);
  };

  paintTabs(); paint();
}
