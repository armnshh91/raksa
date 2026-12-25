// Bandar: lepak dengan pemain lain (landskap 16:9). Jalan, lompat ke balkoni & bumbung, chat gaya buih atas kepala.
// Pergerakan sendiri dikira di peranti (src/game/town.ts); kedudukan orang lain dari server, dilicinkan.
import { creature, localHour, petName, type PetState } from "../game/pet";
import { cameraX, NO_WALK, platforms, spawn, stepWalker, TOWN, type WalkInput } from "../game/town";
import { t, type TextKey } from "../i18n";
import { getMe, sessionToken, setBirthYear, townOnline } from "../net/api";
import { app, h, toast } from "./dom";
import { iconSvg, type IconName } from "./icons";
import { frameRotated, setOrientation } from "./orientation";
import { music, sfx } from "./sound";
import { soundButton } from "./soundButton";
import { drawSprite, fitWorldCanvas, loadImage, pixelCanvas } from "./sprites";
import { buildBackdrop, buildStatic, drawFountain, drawLampGlow, moodAt, PARALLAX, type Mood } from "./townArt";
import { toSpec } from "./minigame/battle";
import { virtualKeyboard } from "./keyboard";
import { playArena, type RemoteArena } from "./minigame/arena";
import { openFriends, type FriendsPanel } from "./friends";
import { playTag, type RemoteTag } from "./minigame/tag";
import { bindPress, createJoystick } from "./joystick";
import { roundBtn } from "./minigame/controls";

interface Avatar {
  id: string; name: string; user: string; species: string; level: number;
  x: number; y: number; tx: number; ty: number; face: 1 | -1; moving: boolean; blocked: boolean;
  im: HTMLImageElement | null; label: HTMLElement; bubble: HTMLElement; bubbleUntil: number; me?: boolean;
}
type Pub = { id: string; name: string; user: string; species: string; level: number; x: number; y: number; face: number; moving: boolean; blocked?: boolean };

const CHAT = TOWN.chat;
const KNOWN_ERR = new Set(["chat_age", "chat_rate", "chat_fast", "chat_empty", "no_pet", "chat_closed", "suspended", "admin_no_play",
  "pvp_busy", "pvp_bad_code", "pvp_self", "pvp_slow", "pvp_full", "pvp_team_full", "friend_offline", "pvp_no_room", "pvp_need2"]);

export interface TownOptions {
  onExit: () => void;
  /** PvP: semak boleh lawan (null = boleh, atau mesej sebab tak boleh), dan beri EXP selepas battle. */
  battle: { check: () => string | null; award: (won: boolean) => number | null };
  /** Kejar-kejar: semak tenaga (10) dan beri EXP sama rata selepas main. */
  tag: { check: () => string | null; award: () => number | null };
}

export function enterTown(pet: PetState, opts: TownOptions) {
  const onExit = opts.onExit;
  void setOrientation("landscape");
  music("town");
  const plats = platforms();

  // ---------- DOM ----------
  const [cv, g] = pixelCanvas(213, TOWN.height, "scene");
  const layer = h("div", { class: "town-layer" });
  const chanEl = h("span", { class: "chip" }, "…");
  const countEl = h("span", { class: "run-count" }, "1");
  const quit = h("button", { class: "btn icon small-icon quit", "aria-label": t("common.close"), title: t("common.close"), onclick: () => exit() });
  quit.innerHTML = iconSvg("close");
  const bFriends = h("button", { class: "btn icon small-icon fr-btn", "aria-label": t("friends.title"), title: t("friends.title") });
  bFriends.innerHTML = iconSvg("friends");
  const hud = h("header", { class: "hud card run-hud town-hud", "data-title": t("town.title") },
    h("div", { class: "row between" }, h("strong", {}, t("town.title")),
      h("div", { class: "row" }, chanEl, h("span", { class: "run-star", "aria-hidden": "true" }, "👥"), countEl, bFriends, soundButton(), quit)));
  const log = h("div", { class: "town-log", "aria-live": "polite" });
  const input = h("input", { type: "text", maxlength: CHAT.maxLen, enterkeyhint: "send", autocomplete: "off", placeholder: t("town.say") });
  const chatForm = h("form", { class: "town-chat", hidden: true }, input, h("button", { type: "submit", class: "btn primary" }, t("town.send")));
  const hint = h("p", { class: "run-hint" }, t("town.hint"));
  // Joystick analog di kiri, butang bulat di kanan (sama gaya dengan battle)
  const joy = createJoystick({ label: `${t("fight.left")} / ${t("fight.right")}` });
  const bDown = roundBtn("down", t("town.down"), "a-down"), bJump = roundBtn("jump", t("fight.jump"), "a-main primary");
  const bChat = roundBtn("chat", t("town.chat"), "a-chat"), bPvp = roundBtn("battle", t("pvp.btn"), "a-pvp");
  const controls = h("div", { class: "mg-controls fight-controls town-controls" },
    h("div", { class: "mg-group dpad" }, joy.el),
    h("div", { class: "mg-group acts cluster town-acts" }, bPvp, bChat, bDown, bJump));
  const root = h("div", { class: "runner town" }, cv, layer, hud, log, h("div", { class: "spacer" }), hint, chatForm, controls);
  app().append(root);
  // Zum supaya seluruh tinggi bandar + ruang HUD (atas) & butang (bawah) muat: tak rasa sempit.
  const world = fitWorldCanvas(cv, g, app(), TOWN.height, TOWN.height + 44);
  setTimeout(() => hint.classList.add("fade"), 5000);

  // ---------- Pemain ----------
  const avatars = new Map<string, Avatar>();
  const makeAvatar = (p: Pub, me = false): Avatar => {
    const label = h("div", { class: `town-name${me ? " me" : ""}` }, h("b", {}, p.name), h("span", {}, me ? t("town.you") : p.user));
    const bubble = h("div", { class: "town-bubble", hidden: true });
    layer.append(label, bubble);
    const a: Avatar = { ...p, face: p.face === -1 ? -1 : 1, tx: p.x, ty: p.y, blocked: !!p.blocked, im: null, label, bubble, bubbleUntil: 0, me };
    try { loadImage(creature(p.species).sprite.right).then((im) => (a.im = im)).catch(() => {}); } catch { /* spesies tak dikenali */ }
    return a;
  };
  const removeAvatar = (id: string) => { const a = avatars.get(id); if (!a) return; a.label.remove(); a.bubble.remove(); avatars.delete(id); };
  const walker = spawn();
  const meAv = makeAvatar({ id: "me", name: petName(pet), user: "", species: pet.species, level: pet.level, x: walker.x, y: walker.y, face: 1, moving: false }, true);

  // ---------- Log chat ----------
  const addLog = (who: string | null, text: string, mine = false) => {
    const line = h("p", { class: who ? (mine ? "mine" : "") : "sys" });
    if (who) line.append(h("b", {}, `${who}: `));
    line.append(text);
    log.append(line);
    while (log.childElementCount > CHAT.logLines) log.firstElementChild?.remove();
    return line;
  };
  const say = (a: Avatar, text: string) => {
    a.bubble.textContent = text; a.bubble.hidden = false;
    a.bubbleUntil = performance.now() + CHAT.bubbleMs;
  };

  // ---------- Rangkaian ----------
  let ws: WebSocket | null = null, myId = "", chatOk = false, closing = false, retry = 0, retryTimer = 0;
  let birthYear: number | null | undefined;
  if (townOnline) getMe().then((m) => (birthYear = m.birthYear)).catch(() => {});
  const updateCount = () => (countEl.textContent = String(avatars.size + 1));
  const send = (m: unknown) => { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); };
  // Masa pergi-balik ke server (ms), dilicinkan. PvP & kejar-kejar guna untuk ramalan pergerakan sendiri.
  let rttMs = 100;
  const pingTimer = window.setInterval(() => send({ t: "ping", c: performance.now() }), 1500);

  function connect() {
    const token = sessionToken();
    if (!townOnline || !token) { chanEl.textContent = "solo"; addLog(null, t("town.offline")); return; }
    chanEl.textContent = "…";
    if (!log.childElementCount) addLog(null, t("town.connecting"));
    const sock = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/town`);
    ws = sock;
    sock.onopen = () => sock.send(JSON.stringify({ t: "hello", token }));
    sock.onmessage = (e) => { try { onMsg(JSON.parse(String(e.data))); } catch (err) { console.warn("[town]", err); } };
    sock.onclose = (e) => {
      if (ws !== sock) return;
      for (const id of [...avatars.keys()]) removeAvatar(id);
      updateCount();
      myId = "";
      if (closing || [4000, 4003, 4004].includes(e.code)) return;
      chanEl.textContent = "solo";
      if (retry === 0) addLog(null, t("town.offline"));
      retryTimer = window.setTimeout(connect, Math.min(10_000, 1000 * 2 ** retry++));
    };
  }

  function onMsg(m: any) {
    switch (m.t) {
      case "welcome":
        retry = 0; myId = m.id; chatOk = !!m.chatOk;
        walker.x = m.x; walker.y = m.y; walker.vy = 0; walker.grounded = true;
        chanEl.textContent = t("town.channel", { n: m.channel });
        for (const p of m.players as Pub[]) avatars.set(p.id, makeAvatar(p));
        updateCount();
        addLog(null, t("town.joined", { n: m.channel }));
        bChat.classList.toggle("off", !chatOk);
        lastSent = "";
        setRoom(null);
        break;
      case "join":
        if (m.p.id !== myId && !avatars.has(m.p.id)) { avatars.set(m.p.id, makeAvatar(m.p)); updateCount(); }
        break;
      case "leave": removeAvatar(m.id); updateCount(); break;
      case "s":
        for (const [id, x, y, face, moving] of m.p as [string, number, number, number, number][]) {
          const a = avatars.get(id);
          if (!a || id === myId) continue;
          a.tx = x; a.ty = y; a.face = face === -1 ? -1 : 1; a.moving = !!moving;
        }
        break;
      case "chat": {
        if (m.id === myId) { say(meAv, m.text); addLog(meAv.name, m.text, true); break; }
        const a = avatars.get(m.id);
        if (!a || a.blocked) break;
        say(a, m.text); addLog(a.name, m.text);
        sfx("tap");
        break;
      }
      case "err":
        sfx("error");
        if (m.code === "chat_age") { chatOk = false; bChat.classList.add("off"); }
        toast(KNOWN_ERR.has(m.code) ? t(`town.err.${m.code}` as TextKey, { n: CHAT.perMinute }) : t("err.generic", { msg: m.code }));
        break;
      case "kicked": toast(t("town.kicked")); chanEl.textContent = "solo"; break;
      // ---------- PvP ----------
      case "pvp_room":
        setRoom(m.code, m.mode); sfx("select");
        if (pendingInvite) { send({ t: "pvp_invite", id: pendingInvite }); pendingInvite = ""; }
        else if (pendingFriend) { send({ t: "pvp_invite_friend", user: pendingFriend }); pendingFriend = ""; pvpPanel(); }
        else pvpPanel();
        break;
      case "pvp_lobby": {
        const first = room !== m.code;
        lobby = m as unknown as Lobby;
        setRoom(m.code, m.mode);
        if (first) { sfx("select"); pvpPanel(); }
        else if (root.querySelector(".pvp-panel")) pvpPanel();
        break;
      }
      case "pvp_cancelled": setRoom(null); if (m.by === "host") { addLog(null, t("pvp.roomClosed")); toast(t("pvp.roomClosed")); } break;
      case "pvp_expired": setRoom(null); addLog(null, t("pvp.expired")); break;
      case "pvp_invite": {
        const a = avatars.get(m.id);
        if (a?.blocked) break;
        sfx("superReady");
        if (m.friend) friendInvite(m);
        const line = addLog(null, t("pvp.invited", { name: m.name, user: m.user, code: m.code }));
        line.classList.add("pvp-line");
        line.onclick = () => pvpPanel(m.code);
        toast(t("pvp.invitedToast", { name: m.name, code: m.code }));
        break;
      }
      case "pvp_start": startPvp(m); break;
      // ---------- Kawan ----------
      case "friend_req":
        sfx("select"); bFriends.classList.add("dot");
        addLog(null, t("friends.reqLog", { user: m.user }));
        toast(t("friends.reqLog", { user: m.user }));
        if (frPanel?.isOpen()) frPanel.refresh();
        break;
      case "friend_ok":
        sfx("select"); toast(t("friends.nowFriends", { user: m.user }));
        if (frPanel?.isOpen()) frPanel.refresh();
        break;
      case "pvp_s": case "pvp_end": pvpListener?.(m); break;
      case "pong": {
        const r = performance.now() - Number(m.c);
        if (r >= 0 && r < 5000) rttMs = rttMs + (r - rttMs) * (r < rttMs ? 0.5 : 0.2); // cepat turun, perlahan naik
        break;
      }
      case "ok":
        if (m.what === "invite") { toast(m.user ? t("friends.inviteSent", { user: m.user }) : t("pvp.inviteSent")); break; }
        if (m.what === "report") toast(t("town.reported"));
        if (m.what === "block") {
          const a = avatars.get(m.id);
          if (a) { a.blocked = !!m.on; if (a.blocked) a.bubble.hidden = true; }
          toast(t(m.on ? "town.blocked" : "town.unblocked"));
        }
        break;
    }
  }
  connect();

  // Hantar kedudukan sendiri 10 kali sesaat bila berubah (dan sekali-sekala walaupun diam).
  let lastSent = "", lastSentAt = 0;
  const sendMove = (now: number) => {
    if (!myId || now - lastSentAt < 1000 / TOWN.net.sendHz) return;
    const key = `${walker.x.toFixed(1)},${walker.y.toFixed(1)},${walker.face},${walker.moving}`;
    if (key === lastSent && now - lastSentAt < 2000) return;
    lastSent = key; lastSentAt = now;
    send({ t: "move", x: walker.x, y: walker.y, face: walker.face, moving: walker.moving });
  };

  // ---------- Chat & had umur ----------
  const chatting = () => !chatForm.hidden;
  // Phone: papan kekunci sendiri (papan kekunci sistem menutup skrin landskap)
  const kb = virtualKeyboard(input, { mode: "text", onEnter: () => chatForm.requestSubmit(), onClose: () => closeChat(), enterLabel: t("town.send") });
  root.append(kb.el);
  const openChat = () => {
    if (!myId) { toast(t("town.offline")); return; }
    if (!chatOk) return ageGate();
    chatForm.hidden = false;
    if (kb.on) {
      kb.show(); root.classList.add("kb-open");
      root.style.setProperty("--kbh", `${kb.el.offsetHeight}px`);
    } else input.focus();
  };
  const closeChat = () => { chatForm.hidden = true; input.blur(); kb.hide(); root.classList.remove("kb-open"); };
  chatForm.onsubmit = (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) { closeChat(); return; }
    send({ t: "chat", text });
    input.value = "";
    closeChat(); // tutup papan kekunci selepas hantar
  };
  input.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); closeChat(); } });

  function ageGate() {
    const year = new Date().getFullYear();
    if (typeof birthYear === "number") {
      if (year - birthYear < CHAT.minAge) { toast(t("town.ageUnder")); return; }
      const old = ws; ws = null; old?.close(); connect(); // umur dah sah: sambung semula untuk dapat kebenaran chat
      return;
    }
    const sel = h("select", { "aria-label": t("town.ageYear") },
      h("option", { value: "" }, t("town.ageYear")),
      ...Array.from({ length: 90 }, (_, i) => h("option", { value: String(year - 4 - i) }, String(year - 4 - i))));
    const ok = h("button", { class: "btn primary" }, t("town.ageSave"));
    const close = h("button", { class: "btn" }, t("common.close"));
    const ov = h("div", { class: "overlay" }, h("div", { class: "card stack" },
      h("h2", {}, t("town.ageTitle")), h("p", { class: "small" }, t("town.ageBody")), sel, h("div", { class: "row" }, close, ok)));
    close.onclick = () => ov.remove();
    ok.onclick = async () => {
      const y = Number(sel.value);
      if (!y) return;
      ok.disabled = true;
      try {
        await setBirthYear(y);
        birthYear = y;
        ov.remove();
        if (year - y < CHAT.minAge) { toast(t("town.ageUnder")); return; }
        // Sambung semula supaya server kira kebenaran chat.
        const old = ws; ws = null; old?.close(); connect();
      } catch { ok.disabled = false; toast(t("err.offline")); }
    };
    root.append(ov);
  }

  // ---------- Kad pemain (tekan pet orang lain) ----------
  function playerCard(a: Avatar) {
    const c = (() => { try { return creature(a.species); } catch { return null; } })();
    let armed = false;
    const rep = h("button", { class: "btn" }, t("town.report"));
    const blk = h("button", { class: `btn ${a.blocked ? "" : "danger"}` }, t(a.blocked ? "town.unblock" : "town.block"));
    const ov = h("div", { class: "overlay" }, h("div", { class: "card stack town-card" },
      h("h2", {}, a.name),
      h("p", { class: "small" }, `${c ? `${c.name} · ` : ""}${t("home.level", { lv: a.level })} · ${a.user}`),
      a.blocked ? null : h("button", { class: "btn primary", onclick: () => { ov.remove(); invite(a); } }, t("pvp.invite")),
      h("div", { class: "row" }, rep, blk),
      h("button", { class: "btn", onclick: () => ov.remove() }, t("common.close"))));
    rep.onclick = () => {
      if (!armed) { armed = true; rep.textContent = t("town.reportSure"); return; }
      send({ t: "report", id: a.id }); ov.remove();
    };
    blk.onclick = () => { send({ t: "block", id: a.id, on: !a.blocked }); ov.remove(); };
    root.append(ov);
  }
  const toWorld = (cx: number, cy: number) => {
    const r = cv.getBoundingClientRect(), { W, H } = world.size;
    if (frameRotated()) return { x: ((cy - r.top) / r.height) * W, y: ((r.right - cx) / r.width) * H };
    return { x: ((cx - r.left) / r.width) * W, y: ((cy - r.top) / r.height) * H };
  };
  cv.addEventListener("pointerdown", (e) => {
    const p = toWorld(e.clientX, e.clientY);
    const wx = p.x + cam, wy = p.y - oy;
    for (const a of avatars.values()) {
      const w = a.im?.width ?? 16, hh = a.im?.height ?? 16;
      if (Math.abs(wx - a.x) <= w / 2 + 2 && wy <= a.y + 2 && wy >= a.y - hh - 2) { sfx("tap"); playerCard(a); return; }
    }
  });

  // ---------- PvP 1v1 / 2v2 dengan kod ----------
  type RoomMode = "1v1" | "2v2" | "tag";
  type Lobby = { code: string; mode: RoomMode; host: string; players: { id: string; name: string; user: string; team: 0 | 1 }[] };
  let room: string | null = null, roomMode: RoomMode = "1v1", lobby: Lobby | null = null, pendingInvite = "", pendingFriend = "", battling = false;
  let pvpListener: ((m: any) => void) | null = null;
  /** Semasa battle/kejar-kejar bandar disorok & tak dilukis (dua dunia serentak = lag di phone). */
  function setBattling(on: boolean) { battling = on; root.hidden = on; }
  const roomChip = h("button", { type: "button", class: "chip pvp-chip", hidden: true, onclick: () => pvpPanel() });
  chanEl.after(roomChip);
  function setRoom(code: string | null, mode: RoomMode = "1v1") {
    room = code; roomMode = mode;
    if (!code) lobby = null;
    roomChip.hidden = !code;
    roomChip.textContent = code ? `${mode === "tag" ? "🏃" : "⚔"} ${mode === "2v2" ? "2v2 " : ""}${code}` : "";
    bPvp.classList.toggle("ready", !!code);
    if (!code) root.querySelector(".pvp-panel")?.closest(".overlay")?.remove();
  }
  const canFight = (mode: RoomMode = "1v1") => {
    if (!myId) { toast(t("town.offline")); return false; }
    const why = mode === "tag" ? opts.tag.check() : opts.battle.check();
    if (why) { sfx("error"); toast(why); return false; }
    return true;
  };
  // ---------- Kawan: jemput ke PvP ----------
  let frPanel: FriendsPanel | null = null;
  function inviteFriend(user: string, mode: RoomMode) {
    if (!canFight(room ? roomMode : mode)) return;
    if (room) send({ t: "pvp_invite_friend", user });
    else { pendingFriend = user; send({ t: "pvp_create", mode }); }
  }
  function showFriends() {
    if (!townOnline) { toast(t("town.offline")); return; }
    closeChat();
    bFriends.classList.remove("dot");
    frPanel = openFriends(root, { room: () => (room ? { code: room, mode: roomMode } : null), invite: inviteFriend });
  }
  bFriends.addEventListener("click", () => { sfx("tap"); showFriends(); });
  /** Kawan jemput aku: tetingkap Join / Nanti. */
  const modeLabel = (m?: RoomMode) => (m === "tag" ? t("tag.title") : m ?? "1v1");
  function friendInvite(m: { name: string; user: string; code: string; mode?: RoomMode }) {
    if (battling) return;
    root.querySelector(".fr-invite")?.closest(".overlay")?.remove();
    const join = h("button", { class: "btn primary" }, t("pvp.join"));
    const later = h("button", { class: "btn" }, t("friends.later"));
    const ov = h("div", { class: "overlay" }, h("div", { class: "card stack fr-invite" },
      h("h2", {}, t("friends.invTitle", { mode: modeLabel(m.mode) })),
      h("p", {}, t("friends.invBody", { name: m.name, user: m.user, mode: modeLabel(m.mode) })),
      h("div", { class: "row" }, later, join)));
    later.onclick = () => ov.remove();
    join.onclick = () => {
      ov.remove();
      if (!canFight(m.mode)) return;
      if (room) send({ t: "pvp_cancel" });
      send({ t: "pvp_join", code: m.code });
    };
    root.append(ov);
  }

  function invite(a: Avatar) {
    if (!canFight()) return;
    if (room) send({ t: "pvp_invite", id: a.id });
    else { pendingInvite = a.id; send({ t: "pvp_create", mode: "1v1" }); }
  }
  /** Panel PvP: cipta bilik 1v1/2v2 (dapat kod), lobi pasukan, atau masuk kod kawan. */
  function pvpPanel(prefill = "") {
    const was = root.querySelector(".pvp-panel")?.closest(".overlay");
    was?.remove();
    closeChat();
    const close = h("button", { class: "btn" }, t("common.close"));
    const card = h("div", { class: "card stack pvp-panel" });
    const ov = h("div", { class: "overlay" }, card);
    close.onclick = () => ov.remove();
    if (room) {
      const host = !lobby || lobby.host === myId;
      const leave = h("button", { class: "btn danger" }, host ? t("pvp.cancel") : t("pvp.leave"));
      leave.onclick = () => { send({ t: "pvp_cancel" }); ov.remove(); };
      card.append(h("h2", {}, roomMode === "tag" ? t("tag.roomTitle") : roomMode === "2v2" ? t("pvp.roomTitle2") : t("pvp.roomTitle")),
        h("p", { class: "small" }, roomMode === "tag" ? t("tag.giveCode") : roomMode === "2v2" ? t("pvp.giveCode2") : t("pvp.giveCode")),
        h("div", { class: "pvp-code", "aria-label": room }, ...[...room].map((d) => h("b", {}, d))));
      if (roomMode === "2v2" && lobby) {
        const team = (n: 0 | 1) => {
          const ps = lobby!.players.filter((p) => p.team === n);
          return h("div", { class: `pvp-team t${n}` }, h("strong", {}, n === 0 ? t("pvp.teamA") : t("pvp.teamB")),
            ...ps.map((p) => h("p", { class: p.id === myId ? "me" : "" }, h("b", {}, p.name), " ", h("span", { class: "muted" }, p.id === myId ? t("town.you") : p.user))),
            ...Array.from({ length: 2 - ps.length }, () => h("p", { class: "muted" }, t("pvp.empty"))));
        };
        const sw = h("button", { class: "btn" }, t("pvp.switch"));
        sw.onclick = () => { sfx("tap"); send({ t: "pvp_team" }); };
        card.append(h("div", { class: "pvp-teams" }, team(0), team(1)),
          h("p", { class: "small muted pvp-wait" }, t("pvp.waiting2", { n: lobby.players.length })), sw);
      } else if (roomMode === "tag") {
        const ps = lobby?.players ?? [];
        card.append(h("div", { class: "pvp-team t0 tag-list" }, h("strong", {}, t("tag.players")),
          ...ps.map((p) => h("p", { class: p.id === myId ? "me" : "" }, h("b", {}, p.name), " ", h("span", { class: "muted" }, p.id === myId ? t("town.you") : p.user))),
          ...Array.from({ length: Math.max(0, 4 - ps.length) }, () => h("p", { class: "muted" }, t("pvp.empty")))));
        if (host) {
          const go = h("button", { class: "btn primary" }, t("tag.start", { n: Math.max(1, ps.length) }));
          go.disabled = ps.length < 2;
          go.onclick = () => { sfx("tap"); send({ t: "pvp_go" }); };
          card.append(go);
        } else card.append(h("p", { class: "small muted pvp-wait" }, t("tag.waitHost")));
      } else card.append(h("p", { class: "small muted pvp-wait" }, t("pvp.waiting")));
      const inv = h("button", { class: "btn primary" }, t("friends.inviteFriends"));
      inv.onclick = () => { ov.remove(); showFriends(); };
      card.append(inv, h("p", { class: "small muted" }, t("pvp.tapToInvite")), h("div", { class: "row" }, leave, close));
    } else {
      const code = h("input", { type: "text", inputmode: "numeric", pattern: "[0-9]*", maxlength: 4, placeholder: "0000", autocomplete: "off", value: prefill, class: "pvp-input", "aria-label": t("pvp.codeLabel") });
      const join = h("button", { type: "submit", class: "btn primary" }, t("pvp.join"));
      const form = h("form", { class: "row" }, code, join);
      const pad = virtualKeyboard(code, { mode: "digits", onEnter: () => form.requestSubmit() });
      pad.show();
      form.onsubmit = (e) => {
        e.preventDefault();
        const v = code.value.replace(/\D/g, "");
        if (v.length !== 4) { sfx("error"); code.focus(); return; }
        if (!canFight("tag")) return; // mod bilik belum diketahui: semak tenaga minimum
        send({ t: "pvp_join", code: v }); ov.remove();
      };
      code.addEventListener("input", () => { code.value = code.value.replace(/\D/g, "").slice(0, 4); });
      const create = (mode: RoomMode) => {
        const b = h("button", { class: "btn primary" }, mode === "tag" ? t("tag.create") : mode === "2v2" ? t("pvp.create2") : t("pvp.create"));
        b.onclick = () => { if (canFight(mode)) send({ t: "pvp_create", mode }); ov.remove(); };
        return b;
      };
      const practice = h("button", { class: "btn" }, t("tag.practice"));
      practice.onclick = () => { ov.remove(); void startTag(); };
      card.classList.add("wide");
      card.append(h("div", { class: "pvp-cols" },
        h("div", { class: "stack" }, h("h2", {}, t("pvp.title")), h("p", { class: "small" }, t("pvp.intro")),
          h("div", { class: "row" }, create("1v1"), create("2v2")), h("div", { class: "row" }, create("tag"), practice), close),
        h("div", { class: "stack" }, h("p", { class: "small muted" }, t("pvp.orJoin")), form, pad.el)));
      if (!was && !pad.on) setTimeout(() => (prefill ? join : code).focus(), 50);
    }
    root.append(ov);
  }
  bPvp.addEventListener("click", () => { sfx("tap"); pvpPanel(); });

  /** Kejar-kejar: online (server) atau latihan lawan 3 CPU. */
  async function startTag(m?: { me: number; it: number; fighters: { species: string; name: string; user: string }[] }) {
    if (!m) { const why = opts.tag.check(); if (why) { sfx("error"); toast(why); return; } }
    setRoom(null);
    root.querySelectorAll(".overlay").forEach((o) => o.remove());
    closeChat();
    setBattling(true);
    joy.reset(); kL = kR = false;
    const remote: RemoteTag | undefined = m ? {
      me: m.me, it: m.it, players: m.fighters.map((f) => ({ species: f.species, name: f.name, user: f.user })),
      send: (inp) => send({ t: "pvp_in", ...inp }),
      quit: () => send({ t: "pvp_cancel" }),
      listen: (fn) => (pvpListener = fn),
      rtt: () => rttMs,
    } : undefined;
    try {
      await playTag({ pet, hour: localHour(Date.now(), pet.tzOffsetMin), award: opts.tag.award, remote });
    } finally {
      pvpListener = null;
      setBattling(false);
      if (root.isConnected) void setOrientation("landscape");
    }
  }

  async function startPvp(m: { me: number; mode: RoomMode; it?: number; fighters: { species: string; level: number; name: string; user: string; team: 0 | 1 }[] }) {
    if (m.mode === "tag") return startTag({ me: m.me, it: m.it ?? 0, fighters: m.fighters });
    setRoom(null);
    root.querySelectorAll(".overlay").forEach((o) => o.remove());
    closeChat();
    setBattling(true);
    joy.reset(); kL = kR = false;
    const remote: RemoteArena = {
      me: m.me, mode: m.mode,
      fighters: m.fighters.map((f) => ({ spec: toSpec(f.species, f.level), name: f.name, user: f.user, team: f.team })),
      send: (inp) => send({ t: "pvp_in", ...inp }),
      quit: () => send({ t: "pvp_cancel" }),
      listen: (fn) => (pvpListener = fn),
      rtt: () => rttMs,
    };
    try {
      await playArena({ pet, hour: localHour(Date.now(), pet.tzOffsetMin), award: opts.battle.award, remote });
    } finally {
      pvpListener = null;
      setBattling(false);
      if (root.isConnected) void setOrientation("landscape");
    }
  }

  // ---------- Input ----------
  const st: WalkInput = { ...NO_WALK };
  let kL = false, kR = false; // papan kekunci (joystick ikut)
  bindPress(bJump, () => { st.jump = true; });
  bindPress(bDown, () => { st.down = true; });
  bChat.addEventListener("click", () => (chatting() ? closeChat() : openChat()));
  const onKey = (e: KeyboardEvent) => {
    if (battling) return; // kawalan battle ambil alih
    if (document.activeElement instanceof HTMLInputElement) return; // sedang menaip (chat / kod)
    const down = e.type === "keydown";
    if (["ArrowLeft", "KeyA"].includes(e.code)) { kL = down; joy.setKeys(kL, kR); e.preventDefault(); return; }
    if (["ArrowRight", "KeyD"].includes(e.code)) { kR = down; joy.setKeys(kL, kR); e.preventDefault(); return; }
    if (!down || e.repeat) return;
    if (["Space", "ArrowUp", "KeyW"].includes(e.code)) { e.preventDefault(); st.jump = true; }
    else if (["ArrowDown", "KeyS"].includes(e.code)) { e.preventDefault(); st.down = true; }
    else if (e.code === "Enter") { e.preventDefault(); openChat(); }
    else if (e.code === "Escape") exit();
  };
  window.addEventListener("keydown", onKey);
  window.addEventListener("keyup", onKey);

  // ---------- Lukis ----------
  let mood: Mood = moodAt(localHour(Date.now(), pet.tzOffsetMin));
  let backdrop: HTMLCanvasElement | null = null, backKey = "";
  const stat: Partial<Record<Mood, HTMLCanvasElement>> = {};
  let cam = 0, oy = 0, last = performance.now(), moodCheck = 0;
  const clouds = Array.from({ length: 5 }, (_, i) => ({ x: i * 97, y: 8 + (i * 13) % 26, w: 14 + (i * 7) % 12 }));

  const placeLabel = (a: Avatar, now: number, k: number) => {
    const sx = (a.x - cam) * k + cv.offsetLeft, sy = (a.y + oy) * k;
    const off = sx < -40 || sx > cv.offsetLeft + world.size.W * k + 40;
    a.label.style.transform = `translate(${Math.round(sx)}px, ${Math.round(sy + 2)}px) translateX(-50%)`;
    a.label.hidden = off;
    if (!a.bubble.hidden && (now > a.bubbleUntil || a.blocked)) a.bubble.hidden = true;
    if (!a.bubble.hidden) {
      const hh = (a.im?.height ?? 16) + 3;
      const by = Math.max(44, (a.y + oy - hh) * k);
      a.bubble.style.transform = `translate(${Math.round(sx)}px, ${Math.round(by)}px) translate(-50%, -100%)`;
      a.bubble.style.visibility = off ? "hidden" : "visible";
    }
  };
  const drawAvatar = (a: Avatar, now: number) => {
    if (!a.im) return;
    const bob = a.moving && Math.floor(now / 130) % 2 ? 1 : 0;
    const x = Math.round(a.x - cam - a.im.width / 2), y = Math.round(a.y + oy - a.im.height) - bob;
    g.fillStyle = "rgba(30,27,22,0.25)";
    g.fillRect(Math.round(a.x - cam - a.im.width / 2 + 2), Math.round(a.y + oy) - 1, a.im.width - 4, 2);
    drawSprite(g, a.im, x, y, 1, a.face < 0);
  };

  let raf = 0;
  const frame = (now: number) => {
    if (!root.isConnected) return;
    if (battling) { last = now; raf = requestAnimationFrame(frame); return; }
    const dt = Math.min(1 / 30, (now - last) / 1000);
    last = now;
    st.left = joy.left; st.right = joy.right;
    if (chatting() && document.activeElement === input) { st.left = st.right = false; st.jump = false; }
    stepWalker(walker, st, dt, now, plats);
    st.jump = false; st.down = false;
    Object.assign(meAv, { x: walker.x, y: walker.y, face: walker.face, moving: walker.moving && walker.grounded });
    sendMove(now);
    for (const a of avatars.values()) {
      if (Math.abs(a.tx - a.x) > 80 || Math.abs(a.ty - a.y) > 80) { a.x = a.tx; a.y = a.ty; }
      const f = Math.min(1, dt * 12);
      a.x += (a.tx - a.x) * f; a.y += (a.ty - a.y) * f;
    }

    if (now > moodCheck) { moodCheck = now + 30_000; mood = moodAt(localHour(Date.now(), pet.tzOffsetMin)); }
    const { W, H, k } = world.size;
    oy = H - TOWN.height;
    cam = cameraX(walker.x, W);
    const key = `${mood}:${W}:${H}`;
    if (key !== backKey) { backdrop = buildBackdrop(mood, W, H); backKey = key; }
    const layerStatic = (stat[mood] ??= buildStatic(mood));

    g.clearRect(0, 0, W, H);
    g.drawImage(backdrop!, -Math.round(cam * PARALLAX), 0);
    g.fillStyle = mood === "night" ? "rgba(200,200,240,0.25)" : "rgba(255,255,255,0.85)";
    for (const c of clouds) {
      const x = Math.round(((c.x + now / 400) % (W + 60)) - 40 - cam * 0.15 % (W + 60));
      g.fillRect(x, c.y + Math.min(0, oy), c.w, 3); g.fillRect(x + 3, c.y - 2 + Math.min(0, oy), c.w - 6, 2);
    }
    g.drawImage(layerStatic, -cam, oy);
    drawFountain(g, -cam, oy, now, mood);
    drawLampGlow(g, -cam, oy, mood);
    for (const a of avatars.values()) drawAvatar(a, now);
    drawAvatar(meAv, now);
    for (const a of avatars.values()) placeLabel(a, now, k);
    placeLabel(meAv, now, k);
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  function exit() {
    if (battling) return;
    closing = true;
    clearTimeout(retryTimer);
    clearInterval(pingTimer);
    cancelAnimationFrame(raf);
    ws?.close();
    window.removeEventListener("keydown", onKey);
    window.removeEventListener("keyup", onKey);
    world.stop();
    root.remove();
    void setOrientation("portrait");
    music("home");
    onExit();
  }
}
