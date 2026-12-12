// Supabase: akaun, profil pemain dan sync pet. Ikut supabase/schema.sql (RLS: pemain hanya baca/tulis data sendiri).
import { createClient, type Session } from "@supabase/supabase-js";
import type { PetState } from "../game/pet";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
export const configured = !!url && !!key && !url.includes("xxxx");

export const supabase = configured ? createClient(url!, key!) : null;

export async function getSession(): Promise<Session | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session;
}

function client() {
  if (!supabase) throw new Error("Server not set up (.env.local)");
  return supabase;
}

export async function signIn(email: string, password: string) {
  const { error } = await client().auth.signInWithPassword({ email, password });
  if (error) throw error;
}

/** Pulangkan true jika akaun perlu disahkan melalui email dahulu. */
export async function signUp(email: string, password: string, username?: string): Promise<boolean> {
  const { data, error } = await client().auth.signUp({
    email, password, options: { emailRedirectTo: location.origin, data: username ? { username } : undefined },
  });
  if (error) throw error;
  return !data.session;
}

export async function signInGoogle() {
  const { error } = await client().auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin } });
  if (error) throw error;
}

export async function signOut() {
  await supabase?.auth.signOut();
}

export async function getUsername(uid: string): Promise<string | null> {
  const { data, error } = await supabase!.from("profiles").select("username").eq("id", uid).maybeSingle();
  if (error) throw error;
  return data?.username ?? null;
}

export const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/;

/** Pulangkan "taken" jika nama dah diambil. */
export async function createProfile(uid: string, username: string): Promise<"ok" | "taken"> {
  const { error } = await supabase!.from("profiles").insert({ id: uid, username });
  if (error?.code === "23505") return "taken"; // unique_violation
  if (error) throw error;
  return "ok";
}

/** Upsert pet aktif ke jadual `pets`. Lajur ringkas (species, level...) untuk pertanyaan; state penuh dalam JSON. */
export async function pushPet(uid: string, pet: PetState) {
  const { error } = await supabase!.from("pets").upsert({
    id: pet.id, owner: uid, name: pet.nickname, egg: pet.egg, species: pet.species, path: pet.path || null,
    level: pet.level, state: pet, in_pen: false,
  });
  if (error) throw error;
}

/** Pet aktif terkini pemain dari server (MVP: satu pet aktif). */
export async function pullPet(uid: string): Promise<PetState | null> {
  const { data, error } = await supabase!.from("pets").select("state")
    .eq("owner", uid).eq("in_pen", false)
    .order("server_updated_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  const s = data?.state as PetState | undefined;
  return s && s.v === 1 ? s : null;
}

export async function pullDex(uid: string): Promise<string[]> {
  const { data, error } = await supabase!.from("dex").select("species").eq("owner", uid);
  if (error) throw error;
  return (data ?? []).map((r) => r.species as string);
}

export async function pushDex(uid: string, species: string[]) {
  if (!species.length) return;
  const { error } = await supabase!.from("dex")
    .upsert(species.map((s) => ({ owner: uid, species: s })), { onConflict: "owner,species", ignoreDuplicates: true });
  if (error) throw error;
}

/** Padam akaun & semua data pemain di server (RPC delete_account dalam schema.sql), kemudian log keluar. */
export async function deleteAccount(): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.rpc("delete_account");
  if (error) throw error;
  await supabase.auth.signOut();
}
