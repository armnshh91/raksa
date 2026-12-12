// Simpanan: IndexedDB dalam peranti (sentiasa), dan akaun di server (local MySQL atau Supabase) bila ada internet.
import { del, get, set } from "idb-keyval";
import type { PetState } from "./game/pet";
import { pullDex, pullPet, pushDex, pushPet } from "./net/api";

/** uid mod ujian pembangun tanpa akaun (`npm run dev` + ?local): tiada server. */
export const LOCAL_UID = "local";

const petKey = (uid: string) => `pet:${uid}`;
const dexKey = (uid: string) => `dex:${uid}`;

export const loadLocalPet = (uid: string) => get<PetState>(petKey(uid)).then((p) => p ?? null);
export const saveLocalPet = (uid: string, pet: PetState) => set(petKey(uid), pet);
export const clearLocalPet = (uid: string) => del(petKey(uid));

export async function loadDex(uid: string): Promise<string[]> {
  return (await get<string[]>(dexKey(uid))) ?? [];
}
export async function addToDex(uid: string, species: string) {
  const dex = await loadDex(uid);
  if (!dex.includes(species)) await set(dexKey(uid), [...dex, species]);
}

/** Pilih save yang lebih baru: aksi pemain terakhir dahulu, kemudian masa dikira. */
export function newer(a: PetState | null, b: PetState | null): PetState | null {
  if (!a) return b;
  if (!b) return a;
  if (a.id !== b.id) return b; // satu akaun = satu pet: pet di server (b) ialah yang sah
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt ? a : b;
  return a.lastSeen >= b.lastSeen ? a : b;
}

/**
 * Bila app dibuka: gabung save peranti dengan save akaun.
 * Tiada save peranti + server tak dapat dihubungi → ralat (jangan tawar telur baru: mungkin akaun dah ada pet).
 */
export async function loadPet(uid: string): Promise<PetState | null> {
  const local = await loadLocalPet(uid);
  if (uid === LOCAL_UID) return local;
  try {
    const remote = await pullPet(uid);
    // Dex: gabung senarai server ke peranti (peranti baru dapat semula Dex penuh).
    const [mine, theirs] = await Promise.all([loadDex(uid), pullDex(uid).catch(() => [] as string[])]);
    const merged = [...new Set([...mine, ...theirs])];
    if (merged.length !== mine.length) await set(dexKey(uid), merged);
    const best = newer(local, remote);
    if (best && best !== local) await saveLocalPet(uid, best);
    if (best && best === local && best !== remote) await pushPet(uid, best);
    return best;
  } catch (e) {
    if (!local) throw e;
    console.warn("[RAKSA] pull gagal, guna save peranti", e);
    return local;
  }
}

/** Push ke akaun. Pulangkan false jika offline/gagal (save peranti tetap selamat). */
export async function syncUp(uid: string, pet: PetState): Promise<boolean> {
  if (uid === LOCAL_UID || !navigator.onLine) return false;
  try {
    await pushPet(uid, pet);
    await pushDex(uid, await loadDex(uid));
    return true;
  } catch (e) {
    console.warn("[RAKSA] sync gagal", e);
    return false;
  }
}

/** Buang save & dex pemain ini dari peranti (selepas padam akaun, atau mod dev). */
export async function clearLocal(uid: string): Promise<void> {
  await del(petKey(uid));
  await del(dexKey(uid));
}
