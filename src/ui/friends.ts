// Kawan: cari pemain ikut username (ID), hantar/terima permintaan, dan jemput kawan ke PvP 1v1 / 2v2.
// Jemputan hanya sampai bila kawan berada dalam bandar (online). Server sahkan semua (kawan, block, bilik).
import { creature } from "../game/pet";
import { t, type TextKey } from "../i18n";
import { ApiError, friends as api, type FriendCard, type FriendRel } from "../net/api";
import { h, toast } from "./dom";
import { virtualKeyboard } from "./keyboard";
import { sfx } from "./sound";

export interface FriendsPanelOptions {
  /** Bilik PvP aku yang sedang menunggu (null = tiada). */
  room(): { code: string; mode: "1v1" | "2v2" | "tag" } | null;
  /** Jemput kawan: cipta bilik `mode` dulu jika belum ada bilik. */
  invite(user: string, mode: "1v1" | "2v2" | "tag"): void;
}

export interface FriendsPanel { refresh(): void; close(): void; isOpen(): boolean }

const KNOWN_ERR = new Set(["user_not_found", "friend_self", "friend_limit", "no_request", "bad_username", "offline"]);
const errText = (e: unknown) => {
  const code = e instanceof ApiError ? e.code : "offline";
  return KNOWN_ERR.has(code) ? t(`friends.err.${code}` as TextKey) : t("err.generic", { msg: code });
};

function petBits(c: FriendCard) {
  const img = h("img", { class: "fr-pet", alt: "" }) as HTMLImageElement;
  try { if (c.species) img.src = creature(c.species).sprite.right; } catch { /* spesies tak dikenali */ }
  const sub = [`@${c.user}`, c.level ? t("home.level", { lv: c.level }) : ""].filter(Boolean).join(" · ");
  return [img, h("div", { class: "fr-who" }, h("b", {}, c.name ?? c.user), h("span", { class: "small muted" }, sub))];
}

export function openFriends(root: HTMLElement, o: FriendsPanelOptions): FriendsPanel {
  root.querySelector(".friends-panel")?.closest(".overlay")?.remove();
  const close = h("button", { class: "btn" }, t("common.close"));
  const input = h("input", { type: "text", maxlength: 20, autocomplete: "off", autocapitalize: "off", spellcheck: "false", placeholder: t("friends.searchPh"), "aria-label": t("friends.searchPh") }) as HTMLInputElement;
  const go = h("button", { type: "submit", class: "btn primary" }, t("friends.search"));
  const form = h("form", { class: "row fr-search" }, input, go);
  const results = h("div", { class: "fr-list" });
  const lists = h("div", { class: "fr-list" });
  const kb = virtualKeyboard(input, { mode: "text", onEnter: () => form.requestSubmit(), onClose: () => kb.hide(), enterLabel: t("friends.search") });
  if (kb.on) input.addEventListener("pointerdown", () => kb.show());
  const card = h("div", { class: "card stack pvp-panel wide friends-panel" },
    h("div", { class: "pvp-cols" },
      h("div", { class: "stack" }, h("h2", {}, t("friends.title")), h("p", { class: "small muted" }, t("friends.intro")), form, kb.el, results),
      h("div", { class: "stack" }, lists, close)));
  const ov = h("div", { class: "overlay" }, card);
  close.onclick = () => ov.remove();
  root.append(ov);
  if (!kb.on) setTimeout(() => input.focus(), 50);

  const act = (label: string, fn: () => Promise<unknown> | void, cls = "") => {
    const b = h("button", { type: "button", class: `btn small ${cls}` }, label);
    b.onclick = async () => {
      sfx("tap"); b.disabled = true;
      try { await fn(); } catch (e) { sfx("error"); toast(errText(e)); } finally { b.disabled = false; }
    };
    return b;
  };
  const row = (c: FriendCard, ...right: (HTMLElement | null)[]) =>
    h("div", { class: "fr-row" }, ...petBits(c), h("div", { class: "fr-acts" }, ...right.filter(Boolean) as HTMLElement[]));
  const tag = (text: string) => h("span", { class: "small muted" }, text);

  // ---------- Carian ----------
  let lastQuery = "";
  async function search() {
    const q = input.value.trim().replace(/^@/, "");
    if (q.length < 2) { results.replaceChildren(tag(t("friends.min2"))); return; }
    lastQuery = q;
    results.replaceChildren(tag("…"));
    try {
      const { users } = await api.search(q);
      if (q !== lastQuery) return;
      results.replaceChildren(...(users.length ? users.map((u) => row(u, relAction(u.user, u.rel))) : [tag(t("friends.noResult"))]));
    } catch (e) { results.replaceChildren(tag(errText(e))); }
  }
  function relAction(user: string, rel: FriendRel): HTMLElement {
    if (rel === "friend") return tag(t("friends.isFriend"));
    if (rel === "sent") return tag(t("friends.sent"));
    if (rel === "incoming") return act(t("friends.accept"), async () => { await api.accept(user); toast(t("friends.nowFriends", { user })); refresh(); void search(); }, "primary");
    return act(t("friends.add"), async () => {
      const r = await api.add(user);
      sfx("select");
      toast(r.status === "friend" ? t("friends.nowFriends", { user }) : t("friends.requestSent", { user }));
      refresh(); void search();
    }, "primary");
  }
  form.onsubmit = (e) => { e.preventDefault(); kb.hide(); void search(); };

  // ---------- Senarai kawan & permintaan ----------
  async function refresh() {
    try {
      const d = await api.list();
      const r = o.room();
      const parts: HTMLElement[] = [];
      if (d.incoming.length) {
        parts.push(h("h3", {}, t("friends.requests")));
        for (const c of d.incoming) parts.push(row(c,
          act(t("friends.accept"), async () => { await api.accept(c.user); sfx("select"); toast(t("friends.nowFriends", { user: c.user })); refresh(); }, "primary"),
          act(t("friends.decline"), async () => { await api.remove(c.user); refresh(); })));
      }
      parts.push(h("h3", {}, t("friends.list", { n: d.friends.length })));
      if (!d.friends.length) parts.push(tag(t("friends.none")));
      const sorted = [...d.friends].sort((a, b) => Number(b.online) - Number(a.online));
      for (const c of sorted) {
        let armed = false;
        const rm = h("button", { type: "button", class: "btn small fr-rm", "aria-label": t("friends.remove"), title: t("friends.remove") }, "✕");
        rm.onclick = async () => {
          if (!armed) { armed = true; rm.textContent = t("friends.removeSure"); return; }
          try { await api.remove(c.user); refresh(); } catch (e) { toast(errText(e)); }
        };
        const acts: (HTMLElement | null)[] = !c.online ? [tag(t("friends.offline"))]
          : r ? [act(t("friends.inviteTo", { mode: r.mode === "tag" ? t("tag.title") : r.mode }), () => o.invite(c.user, r.mode), "primary")]
          : [act("1v1", () => { o.invite(c.user, "1v1"); ov.remove(); }, "primary"), act("2v2", () => { o.invite(c.user, "2v2"); ov.remove(); }, "primary"),
            act(t("tag.title"), () => { o.invite(c.user, "tag"); ov.remove(); }, "primary")];
        const el = row(c, ...acts, rm);
        el.classList.toggle("online", c.online);
        parts.push(el);
      }
      if (d.outgoing.length) {
        parts.push(h("h3", {}, t("friends.pending")));
        for (const c of d.outgoing) parts.push(row(c, tag(t("friends.sent")), act(t("common.cancel"), async () => { await api.remove(c.user); refresh(); })));
      }
      lists.replaceChildren(...parts);
    } catch (e) { lists.replaceChildren(tag(errText(e))); }
  }
  void refresh();
  return { refresh: () => void refresh(), close: () => ov.remove(), isOpen: () => ov.isConnected };
}
