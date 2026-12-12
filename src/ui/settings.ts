// Tetapan: bunyi, bahasa, privasi, padam akaun / set semula peranti, log keluar. Panel penuh di atas rumah.
import { LANG, setLang, t } from "../i18n";
import { app, h, toast } from "./dom";
import { iconSvg } from "./icons";
import { installCard } from "./install";
import { isMuted, onMuteChange, setMuted, sfx } from "./sound";

export interface SettingsHooks {
  /** Log keluar (tiada dalam mod dev). */
  logout?(): void;
  /** Padam akaun di server + data peranti. Tiada = mod dev (padam peranti sahaja). */
  deleteAccount?(): Promise<void>;
  /** Padam save peranti (mod dev). */
  resetDevice(): Promise<void>;
  /** Kandungan tambahan (contoh Mod Taska) di atas bahagian akaun. */
  extra?: HTMLElement[];
}

const VERSION = "0.4.0";

export function showSettings(o: SettingsHooks) {
  const close = h("button", { class: "btn icon small-icon", "aria-label": t("common.close"), title: t("common.close") });
  close.innerHTML = iconSvg("close");

  const seg = <T extends string>(opts: [T, string][], cur: T, pick: (v: T) => void) => {
    const wrap = h("div", { class: "seg" });
    const paint = (v: T) => wrap.replaceChildren(...opts.map(([val, label]) => {
      const b = h("button", { class: `tab${val === v ? " on" : ""}`, "aria-pressed": String(val === v) }, label);
      b.onclick = () => { sfx("tap"); pick(val); };
      return b;
    }));
    paint(cur);
    return { wrap, paint };
  };

  const sound = seg<"on" | "off">([["on", t("set.on")], ["off", t("set.off")]], isMuted() ? "off" : "on", (v) => setMuted(v === "off"));
  const offMute = onMuteChange((m) => sound.paint(m ? "off" : "on"));
  const lang = seg<"en" | "ms" | "id">([["en", "English"], ["ms", "Melayu"], ["id", "Indonesia"]], LANG, (v) => { if (v !== LANG) setLang(v); });

  // Padam: tekan dua kali (pilihan kekal)
  let armed = false;
  const del = h("button", { class: "btn danger" }, o.deleteAccount ? t("set.delete") : t("set.deleteLocal"));
  del.onclick = async () => {
    sfx(armed ? "error" : "tap");
    if (!armed) { armed = true; del.textContent = t("set.deleteConfirm"); return; }
    del.disabled = true;
    try {
      if (o.deleteAccount) { await o.deleteAccount(); toast(t("set.deleted")); }
      else { await o.resetDevice(); location.reload(); }
      panel.remove();
    } catch (e) {
      del.disabled = false; armed = false; del.textContent = o.deleteAccount ? t("set.delete") : t("set.deleteLocal");
      toast(t("err.generic", { msg: (e as Error).message ?? String(e) }));
    }
  };

  const logout = o.logout ? h("button", { class: "btn ghost" }, t("auth.logout")) : null;
  if (logout) logout.onclick = () => { sfx("tap"); panel.remove(); o.logout!(); };

  const row = (label: string, ctl: HTMLElement) => h("div", { class: "set-row" }, h("strong", {}, label), ctl);
  const panel = h("div", { class: "panel settings" },
    h("header", { class: "row between" }, h("h2", {}, t("set.title")), close),
    h("section", { class: "card stack" }, row(t("set.sound"), sound.wrap), row(t("set.lang"), lang.wrap)),
    ...(o.extra ?? []),
    ...[installCard()].filter((x): x is HTMLElement => !!x),
    h("section", { class: "card stack" }, h("strong", {}, t("set.privacy")), h("p", { class: "small" }, t("set.privacyText"))),
    h("section", { class: "card stack" },
      h("p", { class: "small muted" }, o.deleteAccount ? t("set.deleteHint") : t("set.deleteLocalHint")),
      del, logout),
    h("p", { class: "small muted center" }, t("set.version", { v: VERSION })));
  close.onclick = () => { sfx("tap"); offMute(); panel.remove(); };
  app().append(panel);
}
