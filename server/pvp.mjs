// PvP 1v1 dalam bandar: bilik dengan kod (tiada matchmaking).
// Seorang cipta bilik → dapat kod 4 digit → beri kepada kawan (bisik dalam bandar atau apa-apa cara) →
// kawan masuk kod → kiraan 3-2-1 → lawan. Server jalankan battle (pengadil), pemain hanya hantar butang.
import { randomInt } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const TICK_MS = 50;               // 20 tick/s
export const COUNTDOWN_MS = 2100;         // sama dengan countdown() klien: 3-2-1 × 700ms
export const CODE_TTL_MS = 15 * 60_000;   // kod luput 15 minit
const MAX_INPUTS_PER_SEC = 60;
const MAX_BAD_CODES = 6;                  // cubaan kod salah seminit (elak teka kod)

/** Bundle src/game/pvpCore.ts (TypeScript + JSON data) supaya server guna enjin battle yang sama dengan app. */
export async function loadCore() {
  const { build } = await import("esbuild");
  const out = await build({
    entryPoints: [join(HERE, "..", "src", "game", "pvpCore.ts")],
    bundle: true, format: "esm", platform: "node", write: false, logLevel: "silent",
  });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
}

const r1 = (v) => Math.round(v * 10) / 10;
/** Keadaan battle yang padat untuk dihantar (cukup untuk klien melukis). */
export function pack(s) {
  return {
    ms: Math.round(s.ms),
    f: s.f.map((f) => [r1(f.x), r1(f.y), f.facing, r1(f.hp), Math.round(f.meter * 100) / 100,
      Math.round(f.stunMs), Math.round(f.invulnMs), Math.round(f.blockMs), f.statuses.map((x) => x.kind)]),
    sh: s.shots.map((x) => [x.id, x.from, r1(x.x), r1(x.y), x.dir]),
    ev: s.events.splice(0).map((e) => [e.type, e.by, r1(e.x), r1(e.y), Math.round(e.dmg ?? 0)]),
    ...(s.over ? { over: 1, winner: s.winner, koBy: s.koBy } : {}),
  };
}

/**
 * @param o { core, send(player, msg), onFinish?(room) }  pemain = objek dari town.mjs ({ id, uid, ws, petName, username, species, level })
 */
export function createPvp({ core, send, petOf }) {
  const rooms = new Map();    // kod → bilik
  const byPlayer = new Map(); // id awam pemain → bilik

  const newCode = () => { for (;;) { const c = String(randomInt(0, 10000)).padStart(4, "0"); if (!rooms.has(c)) return c; } };

  function close(room) {
    clearInterval(room.timer); clearTimeout(room.startTimer); clearTimeout(room.expire);
    rooms.delete(room.code);
    for (const p of room.players) if (byPlayer.get(p.id) === room) byPlayer.delete(p.id);
  }

  async function create(me) {
    if (byPlayer.has(me.id)) return send(me, { t: "err", code: "pvp_busy" });
    const pet = await petOf(me);
    if (!pet) return send(me, { t: "err", code: "no_pet" });
    const room = { code: newCode(), players: [me], pets: [pet], phase: "wait", state: null, held: [{}, {}], edge: [{}, {}], inputs: [[0, 0], [0, 0]] };
    room.expire = setTimeout(() => { if (room.phase === "wait") { close(room); send(me, { t: "pvp_expired" }); } }, CODE_TTL_MS);
    rooms.set(room.code, room); byPlayer.set(me.id, room);
    send(me, { t: "pvp_room", code: room.code, ttl: CODE_TTL_MS });
  }

  function cancel(me) {
    const room = byPlayer.get(me.id);
    if (!room) return;
    if (room.phase === "wait") { close(room); send(me, { t: "pvp_cancelled" }); }
    else forfeit(me);
  }

  async function join(me, code, now = Date.now()) {
    me.badCodes = (me.badCodes ?? []).filter((t) => now - t < 60_000);
    if (me.badCodes.length >= MAX_BAD_CODES) return send(me, { t: "err", code: "pvp_slow" });
    if (byPlayer.has(me.id)) return send(me, { t: "err", code: "pvp_busy" });
    const room = rooms.get(String(code ?? "").trim());
    if (!room || room.phase !== "wait") { me.badCodes.push(now); return send(me, { t: "err", code: "pvp_bad_code" }); }
    const host = room.players[0];
    if (host === me || host.uid === me.uid) return send(me, { t: "err", code: "pvp_self" });
    if (host.ws.readyState !== 1) { close(room); return send(me, { t: "err", code: "pvp_bad_code" }); }
    const pet = await petOf(me);
    if (!pet) return send(me, { t: "err", code: "no_pet" });
    if (room.phase !== "wait") return send(me, { t: "err", code: "pvp_bad_code" }); // orang lain masuk dulu semasa await
    room.players.push(me); room.pets.push(pet); byPlayer.set(me.id, room);
    room.phase = "count";
    clearTimeout(room.expire);
    room.state = core.createBattle(core.specFor(room.pets[0].species, room.pets[0].level), core.specFor(pet.species, pet.level));
    room.players.forEach((p, side) => send(p, {
      t: "pvp_start", side, countdownMs: COUNTDOWN_MS,
      fighters: room.pets.map((pt, i) => ({ species: pt.species, level: pt.level, name: pt.name, user: room.players[i].username })),
    }));
    room.startTimer = setTimeout(() => {
      room.phase = "fight";
      room.timer = setInterval(() => tick(room), TICK_MS);
    }, COUNTDOWN_MS);
  }

  function input(me, m, now = Date.now()) {
    const room = byPlayer.get(me.id);
    if (!room || room.phase === "wait") return;
    const side = room.players.indexOf(me);
    const rate = room.inputs[side];
    if (now - rate[0] > 1000) { rate[0] = now; rate[1] = 0; }
    if (++rate[1] > MAX_INPUTS_PER_SEC) return;
    if (room.phase !== "fight") return;
    room.held[side] = { left: !!m.l, right: !!m.r };
    const e = room.edge[side];
    if (m.j) e.jump = true; if (m.a) e.attack = true; if (m.b) e.block = true; if (m.s) e.super = true;
  }

  function tick(room) {
    const ins = [0, 1].map((i) => ({ left: !!room.held[i].left, right: !!room.held[i].right,
      jump: !!room.edge[i].jump, attack: !!room.edge[i].attack, block: !!room.edge[i].block, super: !!room.edge[i].super }));
    room.edge = [{}, {}];
    core.stepBattle(room.state, ins, TICK_MS, Math.random);
    const msg = { t: "pvp_s", ...pack(room.state) };
    for (const p of room.players) send(p, msg);
    if (room.state.over) {
      for (const p of room.players) send(p, { t: "pvp_end", winner: room.state.winner, koBy: room.state.koBy });
      close(room);
    }
  }

  /** Keluar / putus sambungan semasa battle = kalah. */
  function forfeit(me) {
    const room = byPlayer.get(me.id);
    if (!room) return;
    if (room.phase === "wait") { close(room); return; }
    const side = room.players.indexOf(me);
    const winner = 1 - side;
    send(room.players[winner], { t: "pvp_end", winner, koBy: "forfeit" });
    send(me, { t: "pvp_end", winner, koBy: "forfeit" });
    close(room);
  }

  return {
    create, cancel, join, input, forfeit,
    roomOf: (me) => byPlayer.get(me.id) ?? null,
    stats: () => ({ rooms: rooms.size, fighting: [...rooms.values()].filter((r) => r.phase !== "wait").length }),
  };
}
