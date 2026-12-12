// RAKSA backend (Node + MySQL). Local (Laragon) dan cloud (Render + MySQL percuma) guna kod yang sama.
// Aliran pemain: daftar → admin luluskan (atau sahkan email) → log masuk → pilih telur → beri nama → main.
// Satu akaun = satu watak. Akaun admin (dari env ADMIN_EMAIL/ADMIN_PASSWORD) hanya buka panel admin, tak boleh main.
//
// Local:  npm run server            (DB lalai root@127.0.0.1/raksa tanpa kata laluan; tetapan dalam server/.env)
// Cloud:  NODE_ENV=production node server/index.mjs   (hidang dist/ + API + WebSocket pada satu port)
import { createServer } from "node:http";
import { createHash, randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { gzipSync } from "node:zlib";
import mysql from "mysql2/promise";
import { attachTown } from "./town.mjs";
import { loadCore } from "./pvp.mjs";

const scrypt = promisify(scryptCb);
const HERE = dirname(fileURLToPath(import.meta.url));
const DIST = join(HERE, "..", "dist");
const OUTBOX = join(HERE, "outbox");
const PROD = process.env.NODE_ENV === "production";
const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? (PROD ? "0.0.0.0" : "127.0.0.1");
/** "approval": admin luluskan akaun baru (lalai). "email": link pengesahan (peti mel dev semasa local). */
const SIGNUP_MODE = process.env.SIGNUP_MODE === "email" ? "email" : "approval";

function dbConfig() {
  const url = process.env.DATABASE_URL;
  const base = url ? (() => {
    const u = new URL(url);
    return { host: u.hostname, port: Number(u.port || 3306), user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), database: u.pathname.slice(1) || "raksa" };
  })() : {
    host: process.env.DB_HOST ?? "127.0.0.1", port: Number(process.env.DB_PORT ?? 3306),
    user: process.env.DB_USER ?? "root", password: process.env.DB_PASS ?? "", database: process.env.DB_NAME ?? "raksa",
  };
  // MySQL awan (Aiven/TiDB) wajib TLS. DB_CA = sijil CA (PEM) jika penyedia beri.
  const ssl = process.env.DB_SSL === "true" || !!process.env.DB_CA
    ? { rejectUnauthorized: true, minVersion: "TLSv1.2", ...(process.env.DB_CA ? { ca: process.env.DB_CA.replace(/\\n/g, "\n") } : {}) }
    : undefined;
  return { ...base, ssl };
}
const DB = dbConfig();
const SESSION_DAYS = 60;
const VERIFY_HOURS = 24;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/;
const PET_NAME_RE = /^[A-Za-z0-9]( ?[A-Za-z0-9]){1,11}$/; // sama dengan src/game/pet.ts
const SPECIES_RE = /^[a-z0-9_-]{1,40}$/;
const UUID_RE = /^[0-9a-f-]{36}$/i;
const MAX_BODY = 64 * 1024;

// ---------- Pangkalan data ----------
async function initDb() {
  try {
    const root = await mysql.createConnection({ host: DB.host, port: DB.port, user: DB.user, password: DB.password, ssl: DB.ssl });
    await root.query(`CREATE DATABASE IF NOT EXISTS \`${DB.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await root.end();
  } catch (e) {
    console.warn("[db] tak dapat cipta pangkalan data (mungkin dah wujud / tiada kebenaran):", e.code ?? e.message);
  }
  const pool = mysql.createPool({ ...DB, connectionLimit: 5, timezone: "Z", enableKeepAlive: true });
  const schema = await readFile(join(HERE, "schema.sql"), "utf8");
  for (const stmt of schema.split(";").map((s) => s.trim()).filter(Boolean)) await pool.query(stmt);
  // Migrasi kecil untuk DB yang dicipta sebelum lajur ini wujud.
  const cols = new Set((await pool.query(
    "SELECT COLUMN_NAME c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users'", [DB.database]))[0].map((r) => r.c));
  if (!cols.has("birth_year")) await pool.query("ALTER TABLE users ADD COLUMN birth_year SMALLINT NULL");
  if (!cols.has("role")) await pool.query("ALTER TABLE users ADD COLUMN role VARCHAR(10) NOT NULL DEFAULT 'player'");
  if (!cols.has("suspended_at")) await pool.query("ALTER TABLE users ADD COLUMN suspended_at DATETIME NULL");
  return pool;
}
const db = await initDb();
const q = async (sql, params = []) => (await db.execute(sql, params))[0];

// ---------- Tetapan permainan (diubah oleh admin) ----------
const SETTINGS_DEFAULT = { registration_open: true, town_chat: true };
const settings = { ...SETTINGS_DEFAULT };
for (const r of await q("SELECT k, v FROM settings")) if (r.k in settings) settings[r.k] = r.v === "1";
async function setSetting(k, v) {
  settings[k] = !!v;
  await q("INSERT INTO settings (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)", [k, v ? "1" : "0"]);
}

// ---------- Kata laluan & token ----------
async function hashPassword(pw) {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, 32);
  return `scrypt$${salt.toString("hex")}$${key.toString("hex")}`;
}
async function checkPassword(pw, stored) {
  const [, saltHex, keyHex] = String(stored).split("$");
  if (!saltHex || !keyHex) return false;
  const key = await scrypt(pw, Buffer.from(saltHex, "hex"), 32);
  return timingSafeEqual(key, Buffer.from(keyHex, "hex"));
}
const newToken = () => randomBytes(32).toString("base64url");
const sha = (s) => createHash("sha256").update(s).digest("hex");

// ---------- Akaun admin dari env (tiada kata laluan dalam kod) ----------
async function ensureAdmin() {
  const email = (process.env.ADMIN_EMAIL ?? "").trim().toLowerCase();
  const pw = process.env.ADMIN_PASSWORD ?? "";
  if (!email || !pw) { console.log("[admin] ADMIN_EMAIL/ADMIN_PASSWORD tidak ditetapkan: tiada akaun admin dicipta."); return; }
  if (pw.length < 10) { console.warn("[admin] ADMIN_PASSWORD terlalu pendek (min 10). Admin tidak dicipta."); return; }
  const rows = await q("SELECT id, pass_hash FROM users WHERE email = ?", [email]);
  if (!rows.length) {
    await q("INSERT INTO users (id, email, pass_hash, username, role, verified_at) VALUES (?, ?, ?, ?, 'admin', UTC_TIMESTAMP())",
      [randomUUID(), email, await hashPassword(pw), process.env.ADMIN_USERNAME ?? "admin"]);
    console.log(`[admin] akaun admin dicipta: ${email}`);
  } else {
    const fresh = !(await checkPassword(pw, rows[0].pass_hash));
    await q(`UPDATE users SET role = 'admin', verified_at = COALESCE(verified_at, UTC_TIMESTAMP()), suspended_at = NULL${fresh ? ", pass_hash = ?" : ""} WHERE id = ?`,
      fresh ? [await hashPassword(pw), rows[0].id] : [rows[0].id]);
    if (fresh) await q("DELETE FROM sessions WHERE user_id = ?", [rows[0].id]);
  }
}
await ensureAdmin();

// ---------- Email (mod "email" sahaja; local: tulis ke server/outbox, lihat di /api/dev/mail) ----------
async function sendVerifyEmail(userId, email, appOrigin) {
  const token = newToken();
  await q("DELETE FROM email_tokens WHERE user_id = ? AND kind = 'verify'", [userId]);
  await q("INSERT INTO email_tokens (token_hash, user_id, kind, expires_at) VALUES (?, ?, 'verify', DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? HOUR))",
    [sha(token), userId, VERIFY_HOURS]);
  const link = `${appOrigin}/?verify=${token}`;
  const html = `<!doctype html><meta charset="utf-8"><title>Verify your RAKSA account</title>
<p><b>To:</b> ${esc(email)}<br><b>Sent:</b> ${new Date().toISOString()}</p>
<h2>Welcome to RAKSA!</h2><p>Tap the button to verify your email and start raising your pet.</p>
<p><a href="${esc(link)}" style="display:inline-block;padding:10px 16px;background:#FFD84A;color:#1E1B16;border:2px solid #1E1B16;font-weight:700;text-decoration:none">Verify email</a></p>
<p style="color:#666">This link expires in ${VERIFY_HOURS} hours. If you didn't sign up, ignore this email.</p>`;
  await mkdir(OUTBOX, { recursive: true });
  await writeFile(join(OUTBOX, `${Date.now()}-verify.html`), html);
  console.log(`[mail] verify → ${email}`);
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// ---------- HTTP ----------
class HttpError extends Error { constructor(status, code) { super(code); this.status = status; this.code = code; } }
const fail = (status, code) => { throw new HttpError(status, code); };

async function body(req) {
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > MAX_BODY) fail(413, "too_large"); chunks.push(c); }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { fail(400, "bad_json"); }
}

/** Asal app untuk link email: hos pembangunan local, atau APP_URL di cloud. */
function appOrigin(req) {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  const o = req.headers.origin ?? "";
  return /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|[\w.-]+\.test)(:\d+)?$/.test(o) ? o : "http://localhost:5173";
}

async function userByToken(token) {
  if (!token) return null;
  const rows = await q(
    `SELECT u.id, u.email, u.username, u.birth_year, u.role FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > UTC_TIMESTAMP() AND u.suspended_at IS NULL`, [sha(token)]);
  return rows[0] ?? null;
}

async function auth(req) {
  const m = /^Bearer (\S+)$/.exec(req.headers.authorization ?? "");
  const u = m ? await userByToken(m[1]) : null;
  if (!u) fail(401, "no_session");
  return u;
}
/** Pemain sahaja: admin tak boleh main. */
async function player(req) {
  const u = await auth(req);
  if (u.role === "admin") fail(403, "admin_no_play");
  return u;
}
async function admin(req) {
  const u = await auth(req);
  if (u.role !== "admin") fail(403, "not_admin");
  return u;
}

let town = null; // diisi selepas server dicipta
const FRIEND_MAX = 100; // kawan + permintaan

/** Pemain lain ikut username (untuk API kawan). */
async function otherPlayer(me, username) {
  const name = String(username ?? "").trim();
  if (!USERNAME_RE.test(name)) fail(400, "bad_username");
  const [o] = await q("SELECT id, username FROM users WHERE username = ? AND role = 'player' AND suspended_at IS NULL AND verified_at IS NOT NULL", [name]);
  if (!o) fail(404, "user_not_found");
  if (o.id === me.id) fail(400, "friend_self");
  return o;
}

const routes = {
  "GET /api/health": async () => ({ ok: true }),

  /** Maklumat awam untuk skrin daftar. */
  "GET /api/config": async () => ({ signupMode: SIGNUP_MODE, registrationOpen: settings.registration_open }),

  "POST /api/register": async (req) => {
    if (!settings.registration_open) fail(403, "registration_closed");
    const { email, password, username } = await body(req);
    const mail = String(email ?? "").trim().toLowerCase();
    const name = String(username ?? "").trim();
    if (!EMAIL_RE.test(mail)) fail(400, "bad_email");
    if (!USERNAME_RE.test(name)) fail(400, "bad_username");
    if (typeof password !== "string" || password.length < 6 || password.length > 200) fail(400, "weak_password");
    const existing = await q("SELECT id, verified_at FROM users WHERE email = ?", [mail]);
    if (existing.length) {
      // Jangan dedahkan sama ada email dah wujud: respons sama.
      if (SIGNUP_MODE === "email" && !existing[0].verified_at) await sendVerifyEmail(existing[0].id, mail, appOrigin(req));
      return { pending: SIGNUP_MODE };
    }
    const id = randomUUID();
    try {
      await q("INSERT INTO users (id, email, pass_hash, username) VALUES (?, ?, ?, ?)", [id, mail, await hashPassword(password), name]);
    } catch (e) {
      if (e.code === "ER_DUP_ENTRY" && /username/.test(e.sqlMessage)) fail(409, "username_taken");
      if (e.code === "ER_DUP_ENTRY") return { pending: SIGNUP_MODE }; // email serentak
      throw e;
    }
    if (SIGNUP_MODE === "email") await sendVerifyEmail(id, mail, appOrigin(req));
    else console.log(`[signup] menunggu kelulusan admin: ${name}`);
    return { pending: SIGNUP_MODE };
  },

  "POST /api/resend": async (req) => {
    if (SIGNUP_MODE !== "email") return { ok: true };
    const mail = String((await body(req)).email ?? "").trim().toLowerCase();
    const rows = await q("SELECT id FROM users WHERE email = ? AND verified_at IS NULL", [mail]);
    if (rows.length) await sendVerifyEmail(rows[0].id, mail, appOrigin(req));
    return { ok: true };
  },

  "POST /api/verify": async (req) => {
    const token = String((await body(req)).token ?? "");
    const rows = await q("SELECT user_id FROM email_tokens WHERE token_hash = ? AND kind = 'verify' AND expires_at > UTC_TIMESTAMP()", [sha(token)]);
    if (!rows.length) fail(400, "bad_token");
    await q("UPDATE users SET verified_at = COALESCE(verified_at, UTC_TIMESTAMP()) WHERE id = ?", [rows[0].user_id]);
    await q("DELETE FROM email_tokens WHERE user_id = ? AND kind = 'verify'", [rows[0].user_id]);
    return { ok: true };
  },

  "POST /api/login": async (req) => {
    const { email, password } = await body(req);
    const rows = await q("SELECT id, pass_hash, verified_at, suspended_at, username, role FROM users WHERE email = ?", [String(email ?? "").trim().toLowerCase()]);
    if (!rows.length || !(await checkPassword(String(password ?? ""), rows[0].pass_hash))) fail(401, "bad_login");
    const u = rows[0];
    if (u.suspended_at) fail(403, "suspended");
    if (!u.verified_at) fail(403, SIGNUP_MODE === "email" ? "not_verified" : "pending_approval");
    const token = newToken();
    await q("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? DAY))",
      [sha(token), u.id, SESSION_DAYS]);
    return { token, uid: u.id, username: u.username, role: u.role };
  },

  "POST /api/logout": async (req) => {
    const m = /^Bearer (\S+)$/.exec(req.headers.authorization ?? "");
    if (m) await q("DELETE FROM sessions WHERE token_hash = ?", [sha(m[1])]);
    return { ok: true };
  },

  "GET /api/me": async (req) => {
    const u = await auth(req);
    return { uid: u.id, email: u.email, username: u.username, birthYear: u.birth_year, role: u.role };
  },

  /** Tahun lahir untuk had umur chat (sekali sahaja, tak boleh tukar). */
  "POST /api/birth-year": async (req) => {
    const u = await player(req);
    const year = Number((await body(req)).year);
    const now = new Date().getUTCFullYear();
    if (!Number.isInteger(year) || year < now - 100 || year > now) fail(400, "bad_year");
    if (u.birth_year === null) await q("UPDATE users SET birth_year = ? WHERE id = ? AND birth_year IS NULL", [year, u.id]);
    return { ok: true };
  },

  "POST /api/profile": async (req) => {
    const u = await player(req);
    const name = String((await body(req)).username ?? "").trim();
    if (!USERNAME_RE.test(name)) fail(400, "bad_username");
    if (u.username) return { result: u.username.toLowerCase() === name.toLowerCase() ? "ok" : "already_set" };
    try {
      await q("UPDATE users SET username = ? WHERE id = ? AND username IS NULL", [name, u.id]);
    } catch (e) {
      if (e.code === "ER_DUP_ENTRY") return { result: "taken" };
      throw e;
    }
    return { result: "ok" };
  },

  "GET /api/pet": async (req) => {
    const u = await player(req);
    const rows = await q("SELECT state FROM pets WHERE owner = ?", [u.id]);
    return { state: rows.length ? (typeof rows[0].state === "string" ? JSON.parse(rows[0].state) : rows[0].state) : null };
  },

  /**
   * Simpan pet. Kali pertama = menetas: tuntut nama (unik). Selepas itu:
   * satu akaun = satu watak (id lain → 409) dan nama tak boleh tukar (→ 409).
   */
  "PUT /api/pet": async (req) => {
    const u = await player(req);
    const s = (await body(req)).state;
    if (!s || s.v !== 1 || typeof s.id !== "string" || !SPECIES_RE.test(String(s.species)) || !Number.isInteger(s.level)) fail(400, "bad_pet");
    const name = String(s.nickname ?? "");
    const rows = await q("SELECT pet_id, name FROM pets WHERE owner = ?", [u.id]);
    if (!rows.length) {
      if (!PET_NAME_RE.test(name)) fail(400, "bad_pet_name");
      try {
        await q("INSERT INTO pets (owner, pet_id, name, egg, species, level, state) VALUES (?, ?, ?, ?, ?, ?, ?)",
          [u.id, s.id, name, String(s.egg).slice(0, 20), s.species, s.level, JSON.stringify(s)]);
      } catch (e) {
        if (e.code === "ER_DUP_ENTRY" && /name/.test(e.sqlMessage)) fail(409, "name_taken");
        if (e.code === "ER_DUP_ENTRY") fail(409, "one_pet_only");
        throw e;
      }
      return { ok: true };
    }
    if (rows[0].pet_id !== s.id) fail(409, "one_pet_only");
    if (rows[0].name !== name) fail(409, "name_locked");
    await q("UPDATE pets SET egg = ?, species = ?, level = ?, state = ? WHERE owner = ?",
      [String(s.egg).slice(0, 20), s.species, s.level, JSON.stringify(s), u.id]);
    return { ok: true };
  },

  /**
   * Reset pet: pemain buang pet sekarang dan pilih telur baru. Wajib masukkan kata laluan.
   * Nama pet lama dilepaskan (boleh dipakai semula). Dex kekal sebagai koleksi.
   */
  // ---------- Kawan (cari ikut username, minta, terima, buang) ----------
  "GET /api/friends": async (req) => {
    const u = await player(req);
    const rows = await q(
      `SELECT f.a, f.b, f.status, o.id uid, o.username user, p.name, p.species, p.level
       FROM friends f JOIN users o ON o.id = IF(f.a = ?, f.b, f.a) LEFT JOIN pets p ON p.owner = o.id
       WHERE (f.a = ? OR f.b = ?) AND o.suspended_at IS NULL ORDER BY o.username`, [u.id, u.id, u.id]);
    const card = (r) => ({ user: r.user, name: r.name ?? null, species: r.species ?? null, level: r.level ?? null });
    return {
      friends: rows.filter((r) => r.status === "ok").map((r) => ({ ...card(r), online: !!town?.isOnline(r.uid) })),
      incoming: rows.filter((r) => r.status !== "ok" && r.b === u.id).map(card),
      outgoing: rows.filter((r) => r.status !== "ok" && r.a === u.id).map(card),
    };
  },

  /** Cari pemain ikut username (awalan, min 2 huruf). Tak dedahkan email/uid. */
  "GET /api/friends/search": async (req) => {
    const u = await player(req);
    const term = String(new URL(req.url, "http://x").searchParams.get("q") ?? "").trim();
    if (!/^[A-Za-z0-9_]{2,20}$/.test(term)) return { users: [] };
    const rows = await q(
      `SELECT o.id uid, o.username user, p.name, p.species, p.level,
         (SELECT status FROM friends WHERE a = ? AND b = o.id) mine, (SELECT status FROM friends WHERE a = o.id AND b = ?) theirs
       FROM users o LEFT JOIN pets p ON p.owner = o.id
       WHERE o.username LIKE ? AND o.id <> ? AND o.role = 'player' AND o.suspended_at IS NULL AND o.verified_at IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM blocks WHERE blocker = o.id AND blocked = ?)
       ORDER BY (o.username = ?) DESC, o.username LIMIT 10`,
      [u.id, u.id, `${term.replace(/_/g, "\\_")}%`, u.id, u.id, term]);
    return {
      users: rows.map((r) => ({
        user: r.user, name: r.name ?? null, species: r.species ?? null, level: r.level ?? null,
        rel: r.mine === "ok" || r.theirs === "ok" ? "friend" : r.mine ? "sent" : r.theirs ? "incoming" : null,
      })),
    };
  },

  "POST /api/friends/add": async (req) => {
    const u = await player(req);
    const o = await otherPlayer(u, (await body(req)).user);
    const [mine] = await q("SELECT status FROM friends WHERE a = ? AND b = ?", [u.id, o.id]);
    const [theirs] = await q("SELECT status FROM friends WHERE a = ? AND b = ?", [o.id, u.id]);
    if (mine?.status === "ok" || theirs?.status === "ok") return { status: "friend" };
    if (theirs) { // dia dah minta dulu: terus jadi kawan
      await q("UPDATE friends SET status = 'ok' WHERE a = ? AND b = ?", [o.id, u.id]);
      town?.notify(o.id, { t: "friend_ok", user: u.username });
      return { status: "friend" };
    }
    if (mine) return { status: "sent" };
    const [{ n }] = await q("SELECT COUNT(*) n FROM friends WHERE a = ? OR b = ?", [u.id, u.id]);
    if (n >= FRIEND_MAX) fail(400, "friend_limit");
    // Jika dia block aku: pura-pura berjaya (jangan dedahkan block), tiada rekod.
    if ((await q("SELECT 1 FROM blocks WHERE blocker = ? AND blocked = ?", [o.id, u.id])).length) return { status: "sent" };
    await q("INSERT IGNORE INTO friends (a, b) VALUES (?, ?)", [u.id, o.id]);
    town?.notify(o.id, { t: "friend_req", user: u.username });
    return { status: "sent" };
  },

  "POST /api/friends/accept": async (req) => {
    const u = await player(req);
    const o = await otherPlayer(u, (await body(req)).user);
    const r = await q("UPDATE friends SET status = 'ok' WHERE a = ? AND b = ? AND status = 'pending'", [o.id, u.id]);
    if (!r.affectedRows) fail(404, "no_request");
    town?.notify(o.id, { t: "friend_ok", user: u.username });
    return { status: "friend" };
  },

  /** Tolak permintaan, batal permintaan sendiri, atau buang kawan. */
  "POST /api/friends/remove": async (req) => {
    const u = await player(req);
    const o = await otherPlayer(u, (await body(req)).user);
    await q("DELETE FROM friends WHERE (a = ? AND b = ?) OR (a = ? AND b = ?)", [u.id, o.id, o.id, u.id]);
    return { ok: true };
  },

  "POST /api/pet/reset": async (req) => {
    const u = await player(req);
    const { password } = await body(req);
    const [row] = await q("SELECT pass_hash FROM users WHERE id = ?", [u.id]);
    if (!row || !(await checkPassword(String(password ?? ""), row.pass_hash))) fail(403, "bad_password");
    await q("DELETE FROM pets WHERE owner = ?", [u.id]);
    town?.kick(u.id, "pet_reset");
    return { ok: true };
  },

  /** Semak nama pet sebelum menetas (UI sahaja; tuntutan sebenar dalam PUT /api/pet). */
  "POST /api/pet-name": async (req) => {
    await player(req);
    const name = String((await body(req)).name ?? "").trim();
    if (!PET_NAME_RE.test(name)) return { result: "invalid" };
    const rows = await q("SELECT 1 FROM pets WHERE name = ?", [name]);
    return { result: rows.length ? "taken" : "free" };
  },

  "GET /api/dex": async (req) => {
    const u = await player(req);
    return { species: (await q("SELECT species FROM dex WHERE owner = ? ORDER BY found_at", [u.id])).map((r) => r.species) };
  },

  "PUT /api/dex": async (req) => {
    const u = await player(req);
    const list = (await body(req)).species;
    if (!Array.isArray(list) || list.length > 200 || !list.every((x) => SPECIES_RE.test(String(x)))) fail(400, "bad_dex");
    for (const sp of list) await q("INSERT IGNORE INTO dex (owner, species) VALUES (?, ?)", [u.id, sp]);
    return { ok: true };
  },

  "DELETE /api/account": async (req) => {
    const u = await player(req); // admin tak padam dirinya dari app
    await q("DELETE FROM users WHERE id = ?", [u.id]); // ON DELETE CASCADE: sesi, token, pet, dex, laporan, block
    town?.kick(u.id);
    return { ok: true };
  },

  // ---------- Admin ----------
  "GET /api/admin/summary": async (req) => {
    await admin(req);
    const [c] = await q(`SELECT
      SUM(role = 'player' AND verified_at IS NULL AND suspended_at IS NULL) pending,
      SUM(role = 'player' AND verified_at IS NOT NULL AND suspended_at IS NULL) active,
      SUM(role = 'player' AND suspended_at IS NOT NULL) suspended,
      (SELECT COUNT(*) FROM pets) pets,
      (SELECT COUNT(*) FROM reports WHERE status = 'open') reports FROM users`);
    const num = (v) => Number(v ?? 0);
    return { pending: num(c.pending), active: num(c.active), suspended: num(c.suspended), pets: num(c.pets), reports: num(c.reports),
      town: town?.stats() ?? [], pvp: town?.pvpStats() ?? null, settings, signupMode: SIGNUP_MODE };
  },

  "GET /api/admin/users": async (req) => {
    await admin(req);
    const status = new URL(req.url, "http://x").searchParams.get("status") ?? "pending";
    const where = { pending: "u.verified_at IS NULL AND u.suspended_at IS NULL", active: "u.verified_at IS NOT NULL AND u.suspended_at IS NULL", suspended: "u.suspended_at IS NOT NULL" }[status];
    if (!where) fail(400, "bad_status");
    const rows = await q(`SELECT u.id, u.username, u.email, u.created_at, u.birth_year, p.name pet, p.species, p.level,
        (SELECT COUNT(*) FROM reports r WHERE r.target = u.id AND r.status = 'open') reports
      FROM users u LEFT JOIN pets p ON p.owner = u.id WHERE u.role = 'player' AND ${where} ORDER BY u.created_at DESC LIMIT 300`);
    return { users: rows.map((r) => ({ ...r, reports: Number(r.reports), online: town?.isOnline(r.id) ?? false })) };
  },

  "POST /api/admin/users": async (req) => {
    await admin(req);
    const { id, action, password } = await body(req);
    if (!UUID_RE.test(String(id))) fail(400, "bad_id");
    const [u] = await q("SELECT id, role FROM users WHERE id = ?", [id]);
    if (!u) fail(404, "not_found");
    if (u.role === "admin") fail(403, "cannot_touch_admin");
    switch (action) {
      case "approve": await q("UPDATE users SET verified_at = COALESCE(verified_at, UTC_TIMESTAMP()) WHERE id = ?", [id]); break;
      case "reject": await q("DELETE FROM users WHERE id = ? AND verified_at IS NULL", [id]); break;
      case "suspend":
        await q("UPDATE users SET suspended_at = UTC_TIMESTAMP() WHERE id = ?", [id]);
        await q("DELETE FROM sessions WHERE user_id = ?", [id]);
        town?.kick(id);
        break;
      case "unsuspend": await q("UPDATE users SET suspended_at = NULL WHERE id = ?", [id]); break;
      case "password":
        if (typeof password !== "string" || password.length < 6 || password.length > 200) fail(400, "weak_password");
        await q("UPDATE users SET pass_hash = ? WHERE id = ?", [await hashPassword(password), id]);
        await q("DELETE FROM sessions WHERE user_id = ?", [id]);
        break;
      case "delete":
        await q("DELETE FROM users WHERE id = ?", [id]);
        town?.kick(id);
        break;
      default: fail(400, "bad_action");
    }
    return { ok: true };
  },

  "GET /api/admin/reports": async (req) => {
    await admin(req);
    const rows = await q(`SELECT r.id, r.created_at, r.status, r.context, ru.username reporter, tu.username target, tu.id target_id, tu.suspended_at
      FROM reports r JOIN users ru ON ru.id = r.reporter JOIN users tu ON tu.id = r.target
      WHERE r.status = 'open' ORDER BY r.created_at DESC LIMIT 200`);
    return { reports: rows.map((r) => ({ ...r, context: typeof r.context === "string" ? JSON.parse(r.context) : r.context })) };
  },

  "POST /api/admin/reports": async (req) => {
    await admin(req);
    const { id, action } = await body(req);
    if (!Number.isInteger(id)) fail(400, "bad_id");
    const [r] = await q("SELECT target FROM reports WHERE id = ?", [id]);
    if (!r) fail(404, "not_found");
    if (action === "suspend") {
      await q("UPDATE users SET suspended_at = UTC_TIMESTAMP() WHERE id = ? AND role = 'player'", [r.target]);
      await q("DELETE FROM sessions WHERE user_id = ?", [r.target]);
      town?.kick(r.target);
      await q("UPDATE reports SET status = 'actioned' WHERE target = ? AND status = 'open'", [r.target]);
    } else if (action === "dismiss") {
      await q("UPDATE reports SET status = 'dismissed' WHERE id = ?", [id]);
    } else fail(400, "bad_action");
    return { ok: true };
  },

  "POST /api/admin/settings": async (req) => {
    await admin(req);
    const b = await body(req);
    for (const k of Object.keys(SETTINGS_DEFAULT)) if (typeof b[k] === "boolean") await setSetting(k, b[k]);
    if (b.town_chat === false) town?.broadcastSystem("chat_closed");
    return { settings };
  },

  /** Peti mel dev: senarai email yang "dihantar" (local, mod email sahaja). */
  "GET /api/dev/mail": async () => {
    if (PROD) fail(404, "not_found");
    await mkdir(OUTBOX, { recursive: true });
    const files = (await readdir(OUTBOX)).filter((f) => f.endsWith(".html")).sort().reverse().slice(0, 20);
    const items = await Promise.all(files.map((f) => readFile(join(OUTBOX, f), "utf8")));
    return { html: `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>RAKSA dev mailbox</title><body style="font-family:system-ui;max-width:640px;margin:20px auto;padding:0 12px">
<h1>Dev mailbox</h1><p style="color:#666">Local only: emails RAKSA would send. Newest first.</p>
${items.map((x) => `<section style="border:2px solid #1E1B16;padding:12px;margin:12px 0">${x.replace(/<!doctype[^>]*>|<meta[^>]*>|<title>.*?<\/title>/gi, "")}</section>`).join("") || "<p>No emails yet.</p>"}` };
  },
};

// ---------- Fail statik (cloud: game yang dah di-build dalam dist/) ----------
const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json",
  ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8", ".woff2": "font/woff2",
};
const gzCache = new Map();
async function serveStatic(req, res, path) {
  let rel = normalize(decodeURIComponent(path)).replace(/^([/\\])+/, "");
  if (rel.includes("..")) return false;
  let file = join(DIST, rel || "index.html");
  let st = await stat(file).catch(() => null);
  if (!st || st.isDirectory()) {
    if (extname(rel)) return false;              // fail sebenar yang tiada → 404
    file = join(DIST, "index.html"); st = await stat(file).catch(() => null); // laluan app → index.html
    if (!st) return false;
  }
  const ext = extname(file);
  const headers = { "content-type": MIME[ext] ?? "application/octet-stream", "x-content-type-options": "nosniff" };
  // Aset ber-hash boleh dicache lama; index.html, sw.js & manifest mesti sentiasa segar (supaya kemas kini sampai).
  headers["cache-control"] = rel.startsWith("assets/") ? "public, max-age=31536000, immutable"
    : /(^|\/)(index\.html|sw\.js|registerSW\.js|manifest\.webmanifest)$/.test(file.replace(/\\/g, "/")) || ext === ".html" ? "no-cache" : "public, max-age=86400";
  const compressible = /\.(html|js|mjs|css|json|webmanifest|svg|txt)$/.test(ext);
  if (compressible && /\bgzip\b/.test(req.headers["accept-encoding"] ?? "")) {
    let gz = gzCache.get(file);
    if (!gz || gz.mtime !== st.mtimeMs) { gz = { mtime: st.mtimeMs, buf: gzipSync(await readFile(file)) }; gzCache.set(file, gz); }
    res.writeHead(200, { ...headers, "content-encoding": "gzip", vary: "Accept-Encoding", "content-length": gz.buf.length });
    res.end(req.method === "HEAD" ? undefined : gz.buf);
    return true;
  }
  res.writeHead(200, { ...headers, "content-length": st.size });
  if (req.method === "HEAD") res.end(); else createReadStream(file).pipe(res);
  return true;
}

const httpServer = createServer(async (req, res) => {
  const path = new URL(req.url ?? "/", "http://x").pathname;
  if (!path.startsWith("/api/") && (req.method === "GET" || req.method === "HEAD")) {
    try { if (await serveStatic(req, res, path)) return; } catch (e) { console.error(e); }
    res.writeHead(404, { "content-type": "text/plain" });
    return res.end("Not found");
  }
  const handler = routes[`${req.method} ${path}`];
  try {
    if (!handler) fail(404, "not_found");
    const out = await handler(req);
    if (out && typeof out.html === "string") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      return res.end(out.html);
    }
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify(out ?? {}));
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    if (status === 500) console.error(e);
    res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify({ error: e instanceof HttpError ? e.code : "server_error" }));
  }
});
const pvpCore = await loadCore().catch((e) => { console.error("[pvp] enjin battle gagal dimuat, PvP dimatikan:", e.message); return null; });
town = attachTown(httpServer, { q, userByToken, chatEnabled: () => settings.town_chat, pvpCore });
httpServer.listen(PORT, HOST, () =>
  console.log(`[raksa] ${PROD ? "production" : "dev"} http://${HOST}:${PORT} · DB ${DB.user}@${DB.host}/${DB.database}${DB.ssl ? " (TLS)" : ""} · daftar: ${SIGNUP_MODE}`));
