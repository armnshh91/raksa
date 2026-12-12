// Pilih backend: Supabase bila .env.local diisi, jika tidak backend local (server/index.mjs, MySQL Laragon).
// Kod app hanya import dari fail ini.
import type { PetState } from "../game/pet";
import * as L from "./local";
import * as S from "./supabase";

export const backend: "supabase" | "local" = S.configured ? "supabase" : "local";
const sb = backend === "supabase";
export { USERNAME_RE } from "./supabase";
export { ApiError } from "./local";

export type { Role } from "./local";
export async function getSession(): Promise<{ uid: string; role: L.Role } | null> {
  if (!sb) return L.getSession();
  const s = await S.getSession();
  return s ? { uid: s.user.id, role: "player" } : null;
}
export const signIn = (email: string, pw: string) => (sb ? S.signIn(email, pw) : L.signIn(email, pw));
/** Pulangkan cara akaun disahkan: "approval" (admin), "email" (link), atau null (Supabase terus masuk). */
export const signUp = async (email: string, pw: string, username: string): Promise<"approval" | "email" | null> =>
  sb ? ((await S.signUp(email, pw, username)) ? "email" : null) : L.signUp(email, pw, username);
export const getConfig = () => (sb ? Promise.resolve({ signupMode: "email" as const, registrationOpen: true }) : L.getConfig());
export { admin } from "./local";
export type { AdminReport, AdminSettings, AdminSummary, AdminUser } from "./local";
export const signOut = () => (sb ? S.signOut() : L.signOut());
/** Hantar semula email pengesahan (backend local sahaja; Supabase urus sendiri). */
export const resendVerify = (email: string) => (sb ? Promise.resolve() : L.resendVerify(email));
export const verifyEmail = (token: string) => L.verifyEmail(token);
export const googleAvailable = sb;
export const signInGoogle = () => S.signInGoogle();

export const getUsername = (uid: string) => (sb ? S.getUsername(uid) : L.getUsername());
export const createProfile = (uid: string, name: string) => (sb ? S.createProfile(uid, name) : L.createProfile(name));
export const pushPet = (uid: string, pet: PetState) => (sb ? S.pushPet(uid, pet) : L.pushPet(pet));
/** Semak nama pet (unik). Tuntutan sebenar berlaku bila pet pertama disimpan. */
export const checkPetName = (name: string) => (sb ? Promise.resolve("free" as const) : L.checkPetName(name));
export const pullPet = (uid: string) => (sb ? S.pullPet(uid) : L.pullPet());
export const pullDex = (uid: string) => (sb ? S.pullDex(uid) : L.pullDex());
export const pushDex = (uid: string, species: string[]) => (sb ? S.pushDex(uid, species) : L.pushDex(species));
export const deleteAccount = () => (sb ? S.deleteAccount() : L.deleteAccount());
/** Reset pet (backend local sahaja). null = tak disokong. */
export const resetPet = sb ? null : L.resetPet;

/** Bandar berbilang pemain: hanya backend local buat masa ini (WebSocket /api/town). */
export const townOnline = !sb;
export const sessionToken = () => (sb ? null : L.sessionToken());
export const getMe = () => L.getMe();
export const setBirthYear = (year: number) => L.setBirthYear(year);
/** Kawan (backend local sahaja). */
export const friends = L.friends;
export type { FriendCard, FriendRel } from "./local";

export function onAuth(fn: (event: "SIGNED_IN" | "SIGNED_OUT", uid: string | null) => void) {
  if (!sb) return L.onAuth(fn);
  S.supabase!.auth.onAuthStateChange((event, session) => {
    // Jangan await panggilan Supabase terus dalam callback ini (boleh deadlock).
    if (event === "SIGNED_IN" || event === "SIGNED_OUT") fn(event, session?.user.id ?? null);
  });
}
