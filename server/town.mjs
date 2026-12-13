// Bandar berbilang pemain: WebSocket di /api/town.
// Saluran (maks town.json net.maxPlayers), kedudukan 10 kali sesaat, chat bertapis, report & block.
// Pelanggan tak pernah nampak uid atau email pemain lain: hanya id awam rawak, nama pet dan username.
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { WebSocketServer } from "ws";
import { allowChat, filterChat } from "./chatFilter.mjs";
import { createPvp } from "./pvp.mjs";

const TOWN = JSON.parse(readFileSync(new URL("../src/data/town.json", import.meta.url), "utf8"));
const MAX = TOWN.net.maxPlayers;
const TICK_MS = Math.round(1000 / TOWN.net.sendHz);
const CHAT = TOWN.chat;
const MAX_MSG_BYTES = 1024;
const MAX_MOVES_PER_SEC = 25;

const num = (v, lo, hi) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo);
export const ageOk = (birthYear, now = new Date()) =>
  Number.isInteger(birthYear) && now.getUTCFullYear() - birthYear >= CHAT.minAge;

/**
 * @param server http.Server
 * @param deps { q(sql, params), userByToken(token) → {id, username, birth_year, role} | null, chatEnabled() → boolean, pvpCore }
 */
export function attachTown(server, { q, userByToken, chatEnabled = () => true, pvpCore }) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MSG_BYTES });
  /** @type {Map<number, Map<string, any>>} saluran → (id awam → pemain) */
  const channels = new Map();
  const byUid = new Map();

  server.on("upgrade", (req, socket, head) => {
    if (new URL(req.url ?? "/", "http://x").pathname !== "/api/town") return socket.destroy();
    wss.handleUpgrade(req, socket, head, (ws) => onConnect(ws));
  });

  const send = (ws, msg) => { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); };
  const pvp = pvpCore ? createPvp({
    core: pvpCore,
    send: (p, msg) => send(p.ws, msg),
    // Spesies & level terkini dari DB (bukan dari klien).
    petOf: async (p) => (await q("SELECT name, species, level FROM pets WHERE owner = ?", [p.uid]))[0] ?? null,
  }) : null;
  const pub = (p) => ({ id: p.id, name: p.petName, user: p.username, species: p.species, level: p.level, x: p.x, y: p.y, face: p.face, moving: p.moving });

  function pickChannel() {
    for (let n = 1; ; n++) {
      const ch = channels.get(n) ?? new Map();
      channels.set(n, ch);
      if (ch.size < MAX) return n;
    }
  }

  async function blockedSet(uid) {
    const rows = await q("SELECT blocked FROM blocks WHERE blocker = ?", [uid]);
    return new Set(rows.map((r) => r.blocked));
  }

  function onConnect(ws) {
    let me = null;
    let moves = 0, moveWindow = Date.now();
    ws.isAlive = true;
    ws.on("pong", () => (ws.isAlive = true));
    const helloTimer = setTimeout(() => ws.close(4001, "no_hello"), 5000);

    ws.on("message", async (raw) => {
      let m;
      try { m = JSON.parse(String(raw)); } catch { return; }
      if (!m || typeof m.t !== "string") return;
      try {
        if (!me) {
          if (m.t !== "hello") return;
          clearTimeout(helloTimer);
          me = await join(ws, String(m.token ?? ""));
          return;
        }
        // Ukur masa pergi-balik (klien guna untuk ramalan pergerakan sendiri dalam PvP/kejar-kejar)
        if (m.t === "ping") { if (typeof m.c === "number") send(ws, { t: "pong", c: m.c }); return; }
        if (m.t === "move") {
          const now = Date.now();
          if (now - moveWindow > 1000) { moveWindow = now; moves = 0; }
          if (++moves > MAX_MOVES_PER_SEC) return;
          me.x = num(m.x, 0, TOWN.width); me.y = num(m.y, 0, TOWN.height);
          me.face = m.face === -1 ? -1 : 1; me.moving = !!m.moving; me.dirty = true;
        } else if (m.t === "chat") onChat(me, m.text);
        else if (m.t === "report") await onReport(me, String(m.id ?? ""));
        else if (m.t === "pvp_in") pvp?.input(me, m);
        else if (m.t === "pvp_create") await pvp?.create(me, m.mode === "2v2" || m.mode === "tag" ? m.mode : "1v1");
        else if (m.t === "pvp_go") pvp?.go(me);
        else if (m.t === "pvp_team") pvp?.team(me);
        else if (m.t === "pvp_join") await pvp?.join(me, m.code);
        else if (m.t === "pvp_cancel") pvp?.cancel(me);
        else if (m.t === "pvp_invite") onInvite(me, String(m.id ?? ""));
        else if (m.t === "pvp_invite_friend") await onInviteFriend(me, String(m.user ?? ""));
        else if (m.t === "block") await onBlock(me, String(m.id ?? ""), !!m.on);
      } catch (e) {
        console.error("[town]", e);
        send(ws, { t: "err", code: "server_error" });
      }
    });

    ws.on("close", () => {
      clearTimeout(helloTimer);
      if (!me) return;
      pvp?.forfeit(me);
      const ch = channels.get(me.channel);
      ch?.delete(me.id);
      if (byUid.get(me.uid) === me) byUid.delete(me.uid);
      for (const o of ch?.values() ?? []) send(o.ws, { t: "leave", id: me.id });
    });
  }

  async function join(ws, token) {
    const u = await userByToken(token);
    if (!u) { send(ws, { t: "err", code: "no_session" }); ws.close(4003, "no_session"); return null; }
    if (u.role === "admin") { send(ws, { t: "err", code: "admin_no_play" }); ws.close(4004, "admin"); return null; }
    const pets = await q("SELECT name, species, level FROM pets WHERE owner = ?", [u.id]);
    if (!pets.length) { send(ws, { t: "err", code: "no_pet" }); ws.close(4004, "no_pet"); return null; }
    // Satu sambungan setiap akaun: tab/peranti lama ditendang keluar.
    const old = byUid.get(u.id);
    if (old) { send(old.ws, { t: "kicked" }); old.ws.close(4000, "kicked"); }

    const channel = pickChannel();
    const me = {
      ws, uid: u.id, id: randomBytes(5).toString("hex"), username: u.username, petName: pets[0].name,
      species: pets[0].species, level: pets[0].level, channel, chatOk: ageOk(u.birth_year),
      x: TOWN.spawnX + Math.round((Math.random() - 0.5) * 60), y: TOWN.groundY, face: 1, moving: false, dirty: true,
      chatTimes: [], recent: [], blocks: await blockedSet(u.id),
    };
    const ch = channels.get(channel);
    // Siapa dalam saluran ni yang block aku (supaya chat aku tak sampai kepada mereka).
    const others = [...ch.values()];
    ch.set(me.id, me);
    byUid.set(me.uid, me);
    send(ws, {
      t: "welcome", id: me.id, channel, chatOk: me.chatOk, x: me.x, y: me.y,
      players: others.map((o) => ({ ...pub(o), blocked: me.blocks.has(o.uid) })),
    });
    for (const o of others) send(o.ws, { t: "join", p: { ...pub(me), blocked: o.blocks.has(me.uid) } });
    return me;
  }

  function onChat(me, text) {
    if (!chatEnabled()) return send(me.ws, { t: "err", code: "chat_closed" });
    if (!me.chatOk) return send(me.ws, { t: "err", code: "chat_age" });
    const allow = allowChat(me.chatTimes, Date.now(), CHAT.perMinute, CHAT.minGapMs);
    if (allow !== "ok") return send(me.ws, { t: "err", code: allow === "rate" ? "chat_rate" : "chat_fast" });
    const f = filterChat(text, CHAT.maxLen);
    if (f.empty) return send(me.ws, { t: "err", code: "chat_empty" });
    me.recent.push({ at: new Date().toISOString(), text: f.text, flags: f.flags });
    if (me.recent.length > 10) me.recent.shift();
    for (const o of channels.get(me.channel).values()) {
      if (o.blocks.has(me.uid)) continue; // penerima block pengirim
      send(o.ws, { t: "chat", id: me.id, text: f.text });
    }
  }

  const findIn = (me, id) => channels.get(me.channel)?.get(id) ?? null;

  /** Bisik kod bilik PvP kepada seorang pemain dalam saluran yang sama (hanya dia nampak). */
  function onInvite(me, id) {
    const o = findIn(me, id);
    const room = pvp?.roomOf(me);
    if (!o || o === me || !room || room.phase !== "wait") return;
    if (o.blocks.has(me.uid)) return send(me.ws, { t: "ok", what: "invite", id }); // senyap jika dia block aku
    send(o.ws, { t: "pvp_invite", id: me.id, name: me.petName, user: me.username, code: room.code });
    send(me.ws, { t: "ok", what: "invite", id });
  }

  /** Jemput kawan (ikut username) ke bilik aku, walaupun dia dalam saluran lain. Mesti kawan & dalam bandar. */
  async function onInviteFriend(me, username) {
    const room = pvp?.roomOf(me);
    if (!room || room.phase !== "wait") return send(me.ws, { t: "err", code: "pvp_no_room" });
    const [o] = await q(
      `SELECT u.id FROM users u JOIN friends f ON f.status = 'ok' AND ((f.a = ? AND f.b = u.id) OR (f.b = ? AND f.a = u.id))
       WHERE u.username = ?`, [me.uid, me.uid, username]);
    const p = o ? byUid.get(o.id) : null;
    if (!p) return send(me.ws, { t: "err", code: "friend_offline" });
    if (!p.blocks.has(me.uid)) {
      send(p.ws, { t: "pvp_invite", id: p.channel === me.channel ? me.id : "", name: me.petName, user: me.username, code: room.code, mode: room.mode, friend: true });
    }
    send(me.ws, { t: "ok", what: "invite", user: username });
  }

  async function onReport(me, id) {
    const o = findIn(me, id);
    if (!o || o === me) return;
    await q("INSERT INTO reports (reporter, target, context) VALUES (?, ?, ?)",
      [me.uid, o.uid, JSON.stringify({ where: "town", channel: me.channel, pet: o.petName, recent: o.recent })]);
    send(me.ws, { t: "ok", what: "report", id });
  }

  async function onBlock(me, id, on) {
    const o = findIn(me, id);
    if (!o || o === me) return;
    if (on) { await q("INSERT IGNORE INTO blocks (blocker, blocked) VALUES (?, ?)", [me.uid, o.uid]); me.blocks.add(o.uid); }
    else { await q("DELETE FROM blocks WHERE blocker = ? AND blocked = ?", [me.uid, o.uid]); me.blocks.delete(o.uid); }
    send(me.ws, { t: "ok", what: "block", id, on });
  }

  // Hantar kedudukan yang berubah, 10 kali sesaat.
  setInterval(() => {
    for (const ch of channels.values()) {
      const changed = [...ch.values()].filter((p) => p.dirty);
      if (!changed.length) continue;
      const msg = JSON.stringify({ t: "s", p: changed.map((p) => [p.id, Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10, p.face, p.moving ? 1 : 0]) });
      for (const p of changed) p.dirty = false;
      for (const o of ch.values()) if (o.ws.readyState === 1) o.ws.send(msg);
    }
  }, TICK_MS);

  // Buang sambungan mati.
  setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) { ws.terminate(); continue; }
      ws.isAlive = false;
      ws.ping();
    }
  }, 30_000);

  return {
    stats: () => [...channels.entries()].filter(([, ch]) => ch.size).map(([n, ch]) => ({ channel: n, players: ch.size })),
    pvpStats: () => pvp?.stats() ?? { rooms: 0, fighting: 0 },
    isOnline: (uid) => byUid.has(uid),
    /** Hantar mesej kepada pemain jika dia dalam bandar (cth. permintaan kawan). */
    notify(uid, msg) { const p = byUid.get(uid); if (p) send(p.ws, msg); },
    /** Keluarkan pemain dari bandar (digantung / dipadam). */
    kick(uid, code = "suspended") {
      const p = byUid.get(uid);
      if (p) { send(p.ws, { t: "err", code }); p.ws.close(4003, "kicked"); }
    },
    broadcastSystem(code) {
      for (const ch of channels.values()) for (const o of ch.values()) send(o.ws, { t: "err", code });
    },
  };
}
