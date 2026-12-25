// PvP dalam bandar: bilik dengan kod (tiada matchmaking). Mod 1v1 atau 2v2, arena 3 tingkat.
// Seorang cipta bilik → dapat kod 4 digit → beri kepada kawan (bisik dalam bandar atau apa-apa cara) →
// kawan masuk kod (lobi: boleh tukar pasukan) → bila penuh, kiraan 3-2-1 → lawan.
// Server jalankan battle (pengadil), pemain hanya hantar butang.
import { randomInt } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const TICK_MS = 50;               // 20 tick/s
const SUB_STEPS = 3;                      // fizik dilangkah 16.7ms, sama halus dengan ramalan di peranti (netsync.ts)
const SUB_MS = TICK_MS / SUB_STEPS;
const MAX_CATCHUP = 5;                    // server tersekat lebih lama dari ini: masa yang tertinggal dibuang
export const COUNTDOWN_MS = 2100;         // sama dengan countdown() klien: 3-2-1 × 700ms
export const CODE_TTL_MS = 15 * 60_000;   // kod luput 15 minit
const MAX_INPUTS_PER_SEC = 60;
const MAX_BAD_CODES = 6;                  // cubaan kod salah seminit (elak teka kod)
const SIZE = { "1v1": 2, "2v2": 4, tag: 4 }; // tag = kejar-kejar 2–4 pemain (tuan rumah tekan Mula)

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
/** Keadaan arena yang padat untuk dihantar (cukup untuk klien melukis). */
export function pack(s) {
  return {
    ms: Math.round(s.ms),
    f: s.f.map((f) => [r1(f.x), r1(f.y), f.facing, r1(f.hp), Math.round(f.meter * 100) / 100,
      Math.round(f.stunMs), Math.round(f.invulnMs), Math.round(f.blockMs), f.statuses.map((x) => x.kind),
      // Untuk ramalan pergerakan sendiri di peranti: kekuatan slow & masa windup super (tak boleh gerak)
      f.statuses.find((x) => x.kind === "slow")?.value ?? 0, Math.round(f.superMs)]),
    sh: s.shots.map((x) => [x.id, x.from, r1(x.x), r1(x.y), x.dir]),
    ev: s.events.splice(0).map((e) => [e.type, e.by, r1(e.x), r1(e.y), Math.round(e.dmg ?? 0), e.to ?? -1]),
    ...(s.over ? { over: 1, winner: s.winner, koBy: s.koBy } : {}),
  };
}

/** Keadaan kejar-kejar yang padat. */
export function packTag(s) {
  return {
    ms: Math.round(s.ms), it: s.it,
    f: s.f.map((f) => [r1(f.x), r1(f.y), f.facing, Math.round(f.freezeMs), f.out ? 1 : 0]),
    ev: s.events.splice(0).map((e) => [e.type, e.by, r1(e.x), r1(e.y), e.to ?? -1]),
    ...(s.over ? { over: 1, loser: s.loser } : {}),
  };
}

/**
 * @param o { core, send(player, msg), petOf(player) → {name, species, level} | null }
 *   pemain = objek dari town.mjs ({ id, uid, ws, petName, username, ... })
 */
export function createPvp({ core, send, petOf }) {
  const rooms = new Map();    // kod → bilik
  const byPlayer = new Map(); // id awam pemain → bilik

  const newCode = () => { for (;;) { const c = String(randomInt(0, 10000)).padStart(4, "0"); if (!rooms.has(c)) return c; } };
  const members = (room) => room.players.filter((p) => !room.gone.has(p));

  function close(room) {
    clearTimeout(room.timer); clearTimeout(room.startTimer); clearTimeout(room.expire);
    rooms.delete(room.code);
    for (const p of room.players) if (byPlayer.get(p.id) === room) byPlayer.delete(p.id);
  }

  /** Senarai lobi kepada semua ahli bilik. */
  function lobby(room) {
    const players = room.players.map((p, i) => ({ id: p.id, name: room.pets[i].name, user: p.username, team: room.teams[i] }));
    for (const p of room.players) send(p, { t: "pvp_lobby", code: room.code, mode: room.mode, host: room.players[0].id, players });
  }

  async function create(me, mode = "1v1") {
    if (!SIZE[mode]) mode = "1v1";
    if (byPlayer.has(me.id)) return send(me, { t: "err", code: "pvp_busy" });
    const pet = await petOf(me);
    if (!pet) return send(me, { t: "err", code: "no_pet" });
    if (byPlayer.has(me.id)) return send(me, { t: "err", code: "pvp_busy" });
    const room = { code: newCode(), mode, size: SIZE[mode], players: [me], pets: [pet], teams: [0], gone: new Set(), phase: "wait", state: null, held: [], edge: [], inputs: [] };
    room.expire = setTimeout(() => {
      if (room.phase !== "wait") return;
      for (const p of room.players) send(p, { t: "pvp_expired" });
      close(room);
    }, CODE_TTL_MS);
    rooms.set(room.code, room); byPlayer.set(me.id, room);
    send(me, { t: "pvp_room", code: room.code, mode, ttl: CODE_TTL_MS });
    if (mode !== "1v1") lobby(room);
  }

  /** Keluar bilik. Tuan rumah keluar semasa menunggu = bilik ditutup. Semasa lawan = kalah (K.O.). */
  function cancel(me) {
    const room = byPlayer.get(me.id);
    if (!room) return;
    if (room.phase !== "wait") return forfeit(me);
    if (room.players[0] === me) {
      for (const p of room.players) send(p, { t: "pvp_cancelled", by: p === me ? "me" : "host" });
      close(room);
      return;
    }
    const i = room.players.indexOf(me);
    room.players.splice(i, 1); room.pets.splice(i, 1); room.teams.splice(i, 1);
    byPlayer.delete(me.id);
    send(me, { t: "pvp_cancelled", by: "me" });
    lobby(room);
  }

  async function join(me, code, now = Date.now()) {
    me.badCodes = (me.badCodes ?? []).filter((t) => now - t < 60_000);
    if (me.badCodes.length >= MAX_BAD_CODES) return send(me, { t: "err", code: "pvp_slow" });
    if (byPlayer.has(me.id)) return send(me, { t: "err", code: "pvp_busy" });
    const room = rooms.get(String(code ?? "").trim());
    if (!room || room.phase !== "wait") { me.badCodes.push(now); return send(me, { t: "err", code: "pvp_bad_code" }); }
    const host = room.players[0];
    if (room.players.some((p) => p === me || p.uid === me.uid)) return send(me, { t: "err", code: "pvp_self" });
    if (host.ws.readyState !== 1) { close(room); return send(me, { t: "err", code: "pvp_bad_code" }); }
    const pet = await petOf(me);
    if (!pet) return send(me, { t: "err", code: "no_pet" });
    // Semak semula selepas await (orang lain mungkin masuk dulu)
    if (room.phase !== "wait" || !rooms.has(room.code)) return send(me, { t: "err", code: "pvp_bad_code" });
    if (room.players.length >= room.size) return send(me, { t: "err", code: "pvp_full" });
    if (byPlayer.has(me.id)) return send(me, { t: "err", code: "pvp_busy" });
    const n0 = room.teams.filter((t) => t === 0).length;
    room.players.push(me); room.pets.push(pet); room.teams.push(room.mode === "tag" ? 0 : n0 * 2 < room.players.length ? 0 : 1);
    byPlayer.set(me.id, room);
    if (room.players.length >= room.size) start(room);
    else lobby(room);
  }

  /** Tukar pasukan (2v2, semasa menunggu) jika pasukan sana belum penuh. */
  function team(me) {
    const room = byPlayer.get(me.id);
    if (!room || room.phase !== "wait" || room.mode !== "2v2") return;
    const i = room.players.indexOf(me);
    const to = 1 - room.teams[i];
    if (room.teams.filter((t) => t === to).length >= room.size / 2) return send(me, { t: "err", code: "pvp_team_full" });
    room.teams[i] = to;
    lobby(room);
  }

  /** Kejar-kejar: tuan rumah mula awal bila sekurang-kurangnya 2 pemain. */
  function go(me) {
    const room = byPlayer.get(me.id);
    if (!room || room.mode !== "tag" || room.phase !== "wait" || room.players[0] !== me) return;
    if (room.players.length < 2) return send(me, { t: "err", code: "pvp_need2" });
    start(room);
  }

  function start(room) {
    if (room.mode === "tag") {
      room.phase = "count";
      clearTimeout(room.expire);
      room.state = core.createTag(room.players.length, Math.random);
      room.held = room.players.map(() => ({})); room.edge = room.players.map(() => ({})); room.inputs = room.players.map(() => [0, 0]);
      const fighters = room.pets.map((pt, i) => ({ species: pt.species, level: pt.level, name: pt.name, user: room.players[i].username, team: 0 }));
      room.players.forEach((p, me) => send(p, { t: "pvp_start", me, side: 0, mode: "tag", countdownMs: COUNTDOWN_MS, fighters, it: room.state.it }));
      room.startTimer = setTimeout(() => run(room), COUNTDOWN_MS);
      return;
    }
    // Pasukan mesti seimbang (setiap pasukan size/2)
    const half = room.size / 2;
    for (let i = 0; i < room.players.length; i++) {
      const n0 = room.teams.filter((t) => t === 0).length;
      if (n0 > half && room.teams[i] === 0) room.teams[i] = 1;
      else if (n0 < half && room.teams[i] === 1) room.teams[i] = 0;
    }
    room.phase = "count";
    clearTimeout(room.expire);
    room.state = core.createArena(room.pets.map((p) => core.specFor(p.species, p.level)), room.teams);
    room.held = room.players.map(() => ({})); room.edge = room.players.map(() => ({})); room.inputs = room.players.map(() => [0, 0]);
    const fighters = room.pets.map((pt, i) => ({ species: pt.species, level: pt.level, name: pt.name, user: room.players[i].username, team: room.teams[i] }));
    room.players.forEach((p, me) => send(p, { t: "pvp_start", me, side: room.teams[me], mode: room.mode, countdownMs: COUNTDOWN_MS, fighters }));
    room.startTimer = setTimeout(() => run(room), COUNTDOWN_MS);
  }

  /**
   * Gelung lawan ikut jam sebenar. setInterval(50) selalunya lewat (55–62ms), jadi masa game jadi lebih perlahan
   * dari peranti pemain dan pet asyik ditarik balik. Di sini setiap tick dijadual ikut masa mula, dan tick yang
   * tertinggal dikejar.
   */
  function run(room) {
    room.phase = "fight";
    let next = performance.now() + TICK_MS;
    const loop = () => {
      const now = performance.now();
      if (now - next > MAX_CATCHUP * TICK_MS) next = now;
      let n = 0;
      while (next <= now + 1) { next += TICK_MS; n++; }
      if (n) tick(room, n);
      if (rooms.get(room.code) === room) room.timer = setTimeout(loop, Math.max(1, next - performance.now()));
    };
    room.timer = setTimeout(loop, TICK_MS);
  }

  /** Langkah `n` tick. Tekanan baru (lompat, serang...) dikira sekali sahaja, pada langkah pertama. */
  function advance(n, ins, step) {
    const held = ins.map(({ left, right }) => ({ left, right }));
    for (let k = 0; k < n * SUB_STEPS; k++) step(k ? held : ins);
  }

  function input(me, m, now = Date.now()) {
    const room = byPlayer.get(me.id);
    if (!room || room.phase === "wait") return;
    const i = room.players.indexOf(me);
    if (i < 0) return;
    const rate = room.inputs[i];
    if (now - rate[0] > 1000) { rate[0] = now; rate[1] = 0; }
    if (++rate[1] > MAX_INPUTS_PER_SEC) return;
    if (room.phase !== "fight") return;
    room.held[i] = { left: !!m.l, right: !!m.r };
    const e = room.edge[i];
    if (m.j) e.jump = true; if (m.a) e.attack = true; if (m.b) e.block = true; if (m.s) e.super = true; if (m.d) e.down = true;
  }

  function tickTag(room, n) {
    const ins = room.players.map((_, i) => ({ left: !!room.held[i].left, right: !!room.held[i].right, jump: !!room.edge[i].jump, down: !!room.edge[i].down }));
    room.edge = room.players.map(() => ({}));
    advance(n, ins, (i) => core.stepTag(room.state, i, SUB_MS));
    const msg = { t: "pvp_s", ...packTag(room.state) };
    for (const p of members(room)) send(p, msg);
    if (room.state.over) {
      const loser = room.state.loser;
      const fled = loser !== null && room.gone.has(room.players[loser]);
      for (const p of members(room)) send(p, { t: "pvp_end", mode: "tag", loser, koBy: fled ? "forfeit" : "time" });
      close(room);
    }
  }

  function tick(room, n) {
    if (room.mode === "tag") return tickTag(room, n);
    const ins = room.players.map((_, i) => ({ left: !!room.held[i].left, right: !!room.held[i].right,
      jump: !!room.edge[i].jump, attack: !!room.edge[i].attack, block: !!room.edge[i].block, super: !!room.edge[i].super, down: !!room.edge[i].down }));
    room.edge = room.players.map(() => ({}));
    advance(n, ins, (i) => core.stepArena(room.state, i, SUB_MS, Math.random));
    const msg = { t: "pvp_s", ...pack(room.state) };
    for (const p of members(room)) send(p, msg);
    if (room.state.over) {
      const w = room.state.winner;
      const fled = w !== "draw" && room.players.some((p, i) => room.gone.has(p) && room.teams[i] !== w);
      for (const p of members(room)) send(p, { t: "pvp_end", winner: w, koBy: fled && room.state.koBy === "ko" ? "forfeit" : room.state.koBy });
      close(room);
    }
  }

  /** Keluar / putus sambungan semasa battle = pet K.O. (pasukan kalah bila semua K.O.). */
  function forfeit(me) {
    const room = byPlayer.get(me.id);
    if (!room) return;
    if (room.phase === "wait") return cancel(me);
    const i = room.players.indexOf(me);
    room.gone.add(me);
    byPlayer.delete(me.id);
    if (room.mode === "tag") {
      // Kejar-kejar: yang keluar kalah; permainan diteruskan untuk yang lain (tamat jika tinggal seorang)
      send(me, { t: "pvp_end", mode: "tag", loser: i, koBy: "forfeit", you: "left" });
      core.tagLeave(room.state, i);
      if (!members(room).length) close(room);
      else if (room.phase === "count" && room.state.over) {
        for (const p of members(room)) send(p, { t: "pvp_end", mode: "tag", loser: i, koBy: "forfeit" });
        close(room);
      }
      return;
    }
    send(me, { t: "pvp_end", winner: 1 - room.teams[i], koBy: "forfeit", you: "left" });
    if (room.phase === "count") {
      // Belum mula: tamatkan untuk semua (pasukan yang keluar kalah)
      for (const p of members(room)) send(p, { t: "pvp_end", winner: 1 - room.teams[i], koBy: "forfeit" });
      close(room);
      return;
    }
    core.knockOut(room.state, i);
    if (!members(room).length) close(room);
  }

  return {
    create, cancel, join, team, go, input, forfeit,
    roomOf: (me) => byPlayer.get(me.id) ?? null,
    stats: () => ({ rooms: rooms.size, fighting: [...rooms.values()].filter((r) => r.phase !== "wait").length }),
  };
}
