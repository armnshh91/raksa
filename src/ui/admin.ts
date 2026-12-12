// Panel admin: luluskan pendaftaran, urus pemain, semak report bandar, tetapan permainan.
// Akaun admin tak boleh main (server pun tolak laluan pet/bandar untuk admin).
import { creature } from "../game/pet";
import { t, type TextKey } from "../i18n";
import { admin, type AdminReport, type AdminSettings, type AdminSummary, type AdminUser } from "../net/api";
import { h, mount, toast } from "./dom";
import { errText } from "./errors";
import { music } from "./sound";

type Tab = "pending" | "active" | "suspended" | "reports" | "settings";

export function showAdmin(o: { username: string; logout: () => void }) {
  music(null);
  let tab: Tab = "pending";
  let summary: AdminSummary | null = null;
  const chips = h("div", { class: "adm-chips" });
  const list = h("div", { class: "stack adm-list", "aria-live": "polite" });
  const tabBtns = new Map<Tab, HTMLButtonElement>();
  const tabs = h("div", { class: "seg adm-tabs", role: "tablist" },
    ...(["pending", "active", "suspended", "reports", "settings"] as Tab[]).map((k) => {
      const b = h("button", { type: "button", class: "tab", role: "tab", onclick: () => { tab = k; void load(); } });
      tabBtns.set(k, b);
      return b;
    }));
  const refresh = h("button", { class: "btn small", onclick: () => void load() }, t("adm.refresh"));
  mount(h("main", { class: "screen admin" },
    h("header", { class: "card row between adm-head" },
      h("div", {}, h("strong", {}, "RAKSA Admin"), h("p", { class: "small muted" }, t("adm.hello", { name: o.username }))),
      h("div", { class: "row" }, refresh, h("button", { class: "btn small", onclick: o.logout }, t("auth.logout")))),
    chips, tabs, list));

  const fmt = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  /** Butang yang perlu ditekan dua kali (tindakan susah diundur). */
  const twoTap = (label: string, sure: string, cls: string, run: () => Promise<void>) => {
    let armed = false;
    const b = h("button", { class: `btn small ${cls}` }, label);
    b.onclick = async () => {
      if (!armed) { armed = true; b.textContent = sure; setTimeout(() => { armed = false; b.textContent = label; }, 4000); return; }
      await act(b, run);
    };
    return b;
  };
  const act = async (b: HTMLButtonElement, run: () => Promise<void>, ok?: string) => {
    b.disabled = true;
    try { await run(); if (ok) toast(ok); await load(); } catch (e) { toast(errText(e)); b.disabled = false; }
  };

  function paintChips() {
    if (!summary) return;
    const online = summary.town.reduce((n, c) => n + c.players, 0);
    const chip = (n: number, key: TextKey, to?: Tab) => h("button", { class: `chip adm-chip${n && (key === "adm.pending" || key === "adm.reportsN") ? " hot" : ""}`, onclick: () => { if (to) { tab = to; void load(); } } },
      h("b", {}, String(n)), " ", t(key));
    chips.replaceChildren(
      chip(summary.pending, "adm.pending", "pending"), chip(summary.active, "adm.players", "active"),
      chip(summary.suspended, "adm.suspendedN", "suspended"), chip(summary.reports, "adm.reportsN", "reports"),
      chip(online, "adm.online"));
    for (const [k, b] of tabBtns) {
      const n = k === "pending" ? summary.pending : k === "reports" ? summary.reports : 0;
      b.textContent = t(`adm.tab.${k}` as TextKey) + (n ? ` (${n})` : "");
      b.classList.toggle("on", k === tab);
      b.setAttribute("aria-selected", String(k === tab));
    }
  }

  function userCard(u: AdminUser) {
    const pet = u.pet ? `${u.pet} · ${(() => { try { return creature(u.species!).name; } catch { return u.species; } })()} · Lv${u.level}` : t("adm.noPet");
    const actions = h("div", { class: "row adm-actions" });
    if (tab === "pending") {
      const ok = h("button", { class: "btn small primary" }, t("adm.approve"));
      ok.onclick = () => act(ok, () => admin.userAction(u.id, "approve"), t("adm.approved", { name: u.username }));
      actions.append(ok, twoTap(t("adm.reject"), t("adm.sure"), "danger", () => admin.userAction(u.id, "reject")));
    } else if (tab === "active") {
      const pwBtn = h("button", { class: "btn small" }, t("adm.resetPw"));
      pwBtn.onclick = () => {
        const input = h("input", { type: "text", minlength: 6, maxlength: 60, placeholder: t("adm.newPw"), autocomplete: "off" });
        const save = h("button", { class: "btn small primary" }, t("adm.save"));
        save.onclick = () => {
          if (input.value.length < 6) { toast(t("err.weak_password")); return; }
          void act(save, () => admin.userAction(u.id, "password", input.value), t("adm.pwChanged", { name: u.username }));
        };
        actions.replaceChildren(input, save);
        input.focus();
      };
      actions.append(pwBtn,
        twoTap(t("adm.suspend"), t("adm.sure"), "danger", () => admin.userAction(u.id, "suspend")),
        twoTap(t("adm.delete"), t("adm.sure"), "danger", () => admin.userAction(u.id, "delete")));
    } else {
      const un = h("button", { class: "btn small primary" }, t("adm.unsuspend"));
      un.onclick = () => act(un, () => admin.userAction(u.id, "unsuspend"));
      actions.append(un, twoTap(t("adm.delete"), t("adm.sure"), "danger", () => admin.userAction(u.id, "delete")));
    }
    const year = new Date().getFullYear();
    return h("section", { class: "card stack adm-item" },
      h("div", { class: "row between" },
        h("strong", {}, u.username, u.online ? h("span", { class: "adm-dot", title: t("adm.online") }) : null),
        h("span", { class: "small muted" }, fmt(u.created_at))),
      h("p", { class: "small" }, u.email),
      tab !== "pending" ? h("p", { class: "small" }, pet,
        u.birth_year ? ` · ${t("adm.age", { n: year - u.birth_year })}` : "",
        u.reports ? h("span", { class: "chip adm-warn" }, t("adm.reportCount", { n: u.reports })) : null) : null,
      actions);
  }

  function reportCard(r: AdminReport) {
    const dismiss = h("button", { class: "btn small" }, t("adm.dismiss"));
    dismiss.onclick = () => act(dismiss, () => admin.reportAction(r.id, "dismiss"));
    const recent = r.context.recent ?? [];
    return h("section", { class: "card stack adm-item" },
      h("div", { class: "row between" }, h("strong", {}, t("adm.reported", { target: r.target })), h("span", { class: "small muted" }, fmt(r.created_at))),
      h("p", { class: "small muted" }, t("adm.by", { name: r.reporter }), r.context.pet ? ` · ${r.context.pet}` : "", r.suspended_at ? ` · ${t("adm.alreadySuspended")}` : ""),
      recent.length
        ? h("ul", { class: "adm-msgs" }, ...recent.slice(-10).map((m) => h("li", {},
          h("span", { class: "muted" }, new Date(m.at).toLocaleTimeString(undefined, { timeStyle: "short" }), " "), m.text,
          m.flags?.length ? h("span", { class: "chip adm-warn" }, m.flags.join(", ")) : null)))
        : h("p", { class: "small muted" }, t("adm.noMsgs")),
      h("div", { class: "row adm-actions" }, dismiss,
        r.suspended_at ? null : twoTap(t("adm.suspendPlayer"), t("adm.sure"), "danger", () => admin.reportAction(r.id, "suspend"))));
  }

  function settingsCard(s: AdminSettings) {
    const toggle = (key: keyof AdminSettings, label: TextKey, hint: TextKey) => {
      const on = h("button", { type: "button", class: `tab${s[key] ? " on" : ""}` }, t("set.on"));
      const off = h("button", { type: "button", class: `tab${s[key] ? "" : " on"}` }, t("set.off"));
      const set = (v: boolean) => async () => {
        try { const next = await admin.settings({ [key]: v }); on.classList.toggle("on", next[key]); off.classList.toggle("on", !next[key]); toast(t("adm.saved")); }
        catch (e) { toast(errText(e)); }
      };
      on.onclick = set(true); off.onclick = set(false);
      return h("div", { class: "stack" }, h("div", { class: "row between" }, h("strong", {}, t(label)), h("div", { class: "seg" }, on, off)),
        h("p", { class: "small muted" }, t(hint)));
    };
    return h("section", { class: "card stack adm-item" },
      toggle("registration_open", "adm.set.reg", "adm.set.regHint"),
      toggle("town_chat", "adm.set.chat", "adm.set.chatHint"),
      h("p", { class: "small muted" }, t("adm.set.mode", { mode: summary?.signupMode ?? "approval" })),
      h("p", { class: "small muted" }, t("adm.set.town", { list: (summary?.town ?? []).map((c) => `#${c.channel}: ${c.players}`).join(" · ") || "0" })));
  }

  let loading = 0;
  async function load() {
    const my = ++loading;
    list.replaceChildren(h("p", { class: "small muted" }, "…"));
    try {
      summary = await admin.summary();
      paintChips();
      let items: HTMLElement[];
      if (tab === "reports") items = (await admin.reports()).map(reportCard);
      else if (tab === "settings") items = [settingsCard(summary.settings)];
      else items = (await admin.users(tab)).map(userCard);
      if (my !== loading) return;
      list.replaceChildren(...(items.length ? items : [h("p", { class: "small muted adm-empty" }, t(`adm.empty.${tab}` as TextKey))]));
    } catch (e) {
      if (my === loading) list.replaceChildren(h("p", { class: "note" }, errText(e)));
    }
  }
  void load();
  // Kemas kini automatik (pendaftaran baru, pemain dalam talian).
  const timer = window.setInterval(() => { if (!document.body.contains(list)) clearInterval(timer); else if (tab !== "settings") void load(); }, 30_000);
}
