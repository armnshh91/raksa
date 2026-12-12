// Tetapan: bunyi, bahasa, privasi, padam akaun / set semula peranti, log keluar. Panel penuh di atas rumah.
import { LANG, setLang, t } from "../i18n";
import { app, h, toast } from "./dom";
import { errText } from "./errors";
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
  /** Reset pet: buang pet sekarang, pilih telur baru. Wajib kata laluan. */
  resetPet?(password: string): Promise<void>;
  /** Kandungan tambahan (contoh Mod Taska) di atas bahagian akaun. */
  extra?: HTMLElement[];
}

const VERSION = `0.5.0 (${__BUILD__})`;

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

  // Reset pet: tekan → masukkan kata laluan → sahkan.
  const resetBox = h("div", { class: "stack" });
  const showResetStart = () => {
    const start = h("button", { class: "btn" }, t("set.resetPet"));
    start.onclick = () => {
      sfx("tap");
      const pw = h("input", { type: "password", autocomplete: "current-password", placeholder: t("set.resetPetPw") });
      const go = h("button", { type: "submit", class: "btn danger" }, t("set.resetPetGo"));
      const cancel = h("button", { type: "button", class: "btn ghost" }, t("common.cancel"));
      const msg = h("p", { class: "note", "aria-live": "polite" });
      const form = h("form", { class: "stack" }, h("p", { class: "small" }, t("set.resetPetWarn")), pw, msg, h("div", { class: "row" }, cancel, go));
      cancel.onclick = () => { sfx("tap"); showResetStart(); };
      form.onsubmit = async (e) => {
        e.preventDefault();
        if (!pw.value) { pw.focus(); return; }
        go.disabled = true; msg.textContent = "";
        try {
          await o.resetPet!(pw.value);
          sfx("ok"); offMute(); panel.remove(); toast(t("set.resetPetDone"));
        } catch (err) {
          sfx("error"); go.disabled = false; msg.textContent = errText(err); pw.select();
        }
      };
      resetBox.replaceChildren(form);
      pw.focus();
    };
    resetBox.replaceChildren(start);
  };
  if (o.resetPet) showResetStart();

  const logout = o.logout ? h("button", { class: "btn ghost" }, t("auth.logout")) : null;
  if (logout) logout.onclick = () => { sfx("tap"); panel.remove(); o.logout!(); };

  const row = (label: string, ctl: HTMLElement) => h("div", { class: "set-row" }, h("strong", {}, label), ctl);
  const panel = h("div", { class: "panel settings" },
    h("header", { class: "row between" }, h("h2", {}, t("set.title")), close),
    h("section", { class: "card stack" }, row(t("set.sound"), sound.wrap), row(t("set.lang"), lang.wrap)),
    ...(o.extra ?? []),
    ...[installCard()].filter((x): x is HTMLElement => !!x),
    h("section", { class: "card stack" }, h("strong", {}, t("set.privacy")), h("p", { class: "small" }, t("set.privacyText"))),
    o.resetPet ? h("section", { class: "card stack" }, h("strong", {}, t("set.resetPetTitle")), h("p", { class: "small muted" }, t("set.resetPetHint")), resetBox) : null,
    h("section", { class: "card stack" },
      h("p", { class: "small muted" }, o.deleteAccount ? t("set.deleteHint") : t("set.deleteLocalHint")),
      del, logout),
    h("p", { class: "small muted center" }, t("set.version", { v: VERSION })));
  close.onclick = () => { sfx("tap"); offMute(); panel.remove(); };
  app().append(panel);
}
