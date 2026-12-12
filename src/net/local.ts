// Backend local (server/index.mjs, Node + MySQL Laragon). Antara muka sama dengan supabase.ts.
import type { PetState } from "../game/pet";

const TOKEN_KEY = "raksa:session";
const UID_KEY = "raksa:uid";
const ROLE_KEY = "raksa:role";
export type Role = "player" | "admin";

export class ApiError extends Error {
  constructor(public status: number, public code: string) { super(code); }
}

/** Token sesi untuk sambungan WebSocket bandar. */
export const sessionToken = () => token();

function token(): string | null {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const tk = token();
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: { "content-type": "application/json", ...(tk ? { authorization: `Bearer ${tk}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "offline");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && tk) forget(); // sesi tamat: log keluar
    throw new ApiError(res.status, data.error ?? "server_error");
  }
  return data as T;
}

type Listener = (event: "SIGNED_IN" | "SIGNED_OUT", uid: string | null) => void;
const listeners: Listener[] = [];
export const onAuth = (fn: Listener) => { listeners.push(fn); };
const emit: Listener = (e, u) => listeners.forEach((fn) => fn(e, u));

function forget() {
  const had = token();
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(UID_KEY);
  localStorage.removeItem(ROLE_KEY);
  if (had) emit("SIGNED_OUT", null);
}

/** Sesi tersimpan dalam peranti. Offline: guna uid tersimpan supaya pemain boleh terus main. */
export async function getSession(): Promise<{ uid: string; role: Role } | null> {
  if (!token()) return null;
  try {
    const me = await call<{ uid: string; role: Role }>("GET", "/me");
    localStorage.setItem(UID_KEY, me.uid);
    localStorage.setItem(ROLE_KEY, me.role);
    return { uid: me.uid, role: me.role };
  } catch (e) {
    if (e instanceof ApiError && e.status === 0) {
      const uid = localStorage.getItem(UID_KEY);
      return uid ? { uid, role: (localStorage.getItem(ROLE_KEY) as Role) || "player" } : null;
    }
    return null;
  }
}

export async function signIn(email: string, password: string) {
  const r = await call<{ token: string; uid: string; role: Role }>("POST", "/login", { email, password });
  localStorage.setItem(TOKEN_KEY, r.token);
  localStorage.setItem(UID_KEY, r.uid);
  localStorage.setItem(ROLE_KEY, r.role);
  emit("SIGNED_IN", r.uid);
}

/** Akaun baru sentiasa menunggu: kelulusan admin ("approval") atau pengesahan email ("email"). */
export async function signUp(email: string, password: string, username: string): Promise<"approval" | "email"> {
  return (await call<{ pending: "approval" | "email" }>("POST", "/register", { email, password, username })).pending;
}
export const getConfig = () => call<{ signupMode: "approval" | "email"; registrationOpen: boolean }>("GET", "/config");

export const resendVerify = (email: string) => call("POST", "/resend", { email }).then(() => undefined);
export const verifyEmail = (tk: string) => call("POST", "/verify", { token: tk }).then(() => undefined);

export async function signOut() {
  try { await call("POST", "/logout"); } catch { /* offline: buang sesi peranti sahaja */ }
  forget();
}

export async function getMe() {
  return call<{ uid: string; username: string | null; birthYear: number | null }>("GET", "/me");
}
export const setBirthYear = (year: number) => call("POST", "/birth-year", { year }).then(() => undefined);

// ---------- Kawan ----------
export interface FriendCard { user: string; name: string | null; species: string | null; level: number | null }
export type FriendRel = "friend" | "sent" | "incoming" | null;
export const friends = {
  list: () => call<{ friends: (FriendCard & { online: boolean })[]; incoming: FriendCard[]; outgoing: FriendCard[] }>("GET", "/friends"),
  search: (q: string) => call<{ users: (FriendCard & { rel: FriendRel })[] }>("GET", `/friends/search?q=${encodeURIComponent(q)}`),
  add: (user: string) => call<{ status: "friend" | "sent" }>("POST", "/friends/add", { user }),
  accept: (user: string) => call<{ status: "friend" }>("POST", "/friends/accept", { user }),
  remove: (user: string) => call<{ ok: true }>("POST", "/friends/remove", { user }),
};

export async function getUsername(): Promise<string | null> {
  return (await call<{ username: string | null }>("GET", "/me")).username;
}

export async function createProfile(username: string): Promise<"ok" | "taken"> {
  const r = await call<{ result: string }>("POST", "/profile", { username });
  return r.result === "taken" ? "taken" : "ok";
}

export const pushPet = (pet: PetState) => call("PUT", "/pet", { state: pet }).then(() => undefined);

export async function checkPetName(name: string): Promise<"free" | "taken" | "invalid"> {
  return (await call<{ result: "free" | "taken" | "invalid" }>("POST", "/pet-name", { name })).result;
}

export async function pullPet(): Promise<PetState | null> {
  const s = (await call<{ state: PetState | null }>("GET", "/pet")).state;
  return s && s.v === 1 ? s : null;
}

export const pullDex = () => call<{ species: string[] }>("GET", "/dex").then((r) => r.species);

export async function pushDex(species: string[]) {
  if (species.length) await call("PUT", "/dex", { species });
}

/** Buang pet sekarang (wajib kata laluan) supaya boleh pilih telur baru. */
export async function resetPet(password: string) {
  await call("POST", "/pet/reset", { password });
}

export async function deleteAccount() {
  await call("DELETE", "/account");
  forget();
}

// ---------- Admin ----------
export interface AdminUser {
  id: string; username: string; email: string; created_at: string; birth_year: number | null;
  pet: string | null; species: string | null; level: number | null; reports: number; online: boolean;
}
export interface AdminReport {
  id: number; created_at: string; reporter: string; target: string; target_id: string; suspended_at: string | null;
  context: { where?: string; pet?: string; recent?: { at: string; text: string; flags: string[] }[] };
}
export interface AdminSettings { registration_open: boolean; town_chat: boolean }
export interface AdminSummary {
  pending: number; active: number; suspended: number; pets: number; reports: number;
  town: { channel: number; players: number }[]; settings: AdminSettings; signupMode: string;
}
export const admin = {
  summary: () => call<AdminSummary>("GET", "/admin/summary"),
  users: (status: "pending" | "active" | "suspended") => call<{ users: AdminUser[] }>("GET", `/admin/users?status=${status}`).then((r) => r.users),
  userAction: (id: string, action: "approve" | "reject" | "suspend" | "unsuspend" | "delete" | "password", password?: string) =>
    call("POST", "/admin/users", { id, action, password }).then(() => undefined),
  reports: () => call<{ reports: AdminReport[] }>("GET", "/admin/reports").then((r) => r.reports),
  reportAction: (id: number, action: "dismiss" | "suspend") => call("POST", "/admin/reports", { id, action }).then(() => undefined),
  settings: (s: Partial<AdminSettings>) => call<{ settings: AdminSettings }>("POST", "/admin/settings", s).then((r) => r.settings),
};
