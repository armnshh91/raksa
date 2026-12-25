// RAKSA: aliran app. Daftar (username) → sahkan email → log masuk → pilih telur → beri nama → rumah ⇄ evolve.
// Satu akaun = satu watak. Login wajib (backend local MySQL, atau Supabase bila .env.local diisi).
import "./style.css";
import { catchUp, evolve, setTimezone, type PetState } from "./game/pet";
import { LANG, t } from "./i18n";
import { deleteAccount, getSession, getUsername, onAuth, pushPet, resetPet, signOut, verifyEmail } from "./net/api";
import { addToDex, clearLocal, clearLocalPet, loadDex, loadPet, LOCAL_UID, saveLocalPet, syncUp } from "./store";
import { errText } from "./ui/errors";
import { h, mount, toast } from "./ui/dom";
import { showAuth, showUsername } from "./ui/auth";
import { showEggSelect } from "./ui/eggs";
import { showEvolve, showEvolveResult } from "./ui/evolve";
import { showHome } from "./ui/home";
import { showAdmin } from "./ui/admin";
import { initSound } from "./ui/sound";
import { blockZoom } from "./ui/noZoom";
import { captureInstallPrompt, hideSplash } from "./ui/install";

document.documentElement.lang = LANG; // pembaca skrin & sebutan ikut bahasa dipilih
initSound();
blockZoom();
captureInstallPrompt();
// PWA di phone lambat ambil versi baru: semak setiap kali app dibuka semula, kemudian muat semula sendiri.
// Tunggu sehingga pemain di luar bandar/battle/training dan tidak menaip.
if ("serviceWorker" in navigator && navigator.serviceWorker.controller) { // pemasangan pertama tak perlu muat semula
  let waiting = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (waiting) return;
    waiting = true;
    const timer = setInterval(() => {
      if (document.querySelector(".runner, .overlay") || document.activeElement?.matches("input, textarea, select")) return;
      clearInterval(timer);
      location.reload();
    }, 1000);
  });
}
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {});
});

const SYNC_EVERY_MS = 2 * 60_000;

let uid: string | null = null;
let pet: PetState | null = null;
let dirty = false;
let syncStatus = "";

const tzNow = () => -new Date().getTimezoneOffset();

function setPet(p: PetState) {
  pet = p;
  dirty = true;
  void saveLocalPet(uid!, p);
}

let syncing: Promise<void> | null = null;
function sync(): Promise<void> {
  if (!uid || !pet || !dirty || uid === LOCAL_UID) return syncing ?? Promise.resolve();
  if (syncing) return syncing;
  const me = uid, snapshot = pet;
  syncing = (async () => {
    if (await syncUp(me, snapshot)) {
      if (pet === snapshot) dirty = false;
      syncStatus = t("msg.synced");
    } else syncStatus = t("msg.offline");
  })().finally(() => { syncing = null; });
  return syncing;
}

function home() {
  showHome({
    getPet: () => pet!,
    setPet,
    openEvolve,
    logout: uid !== LOCAL_UID ? logout : undefined,
    getDex: () => loadDex(uid!),
    deleteAccount: uid !== LOCAL_UID ? async () => {
      const id = uid!;
      await deleteAccount();       // server dahulu; jika gagal, save peranti kekal
      await clearLocal(id);
    } : undefined,
    resetDevice: () => clearLocal(uid!),
    resetPet: uid !== LOCAL_UID && resetPet ? async (password: string) => {
      const me = uid!;
      await syncing;              // tunggu sync yang sedang berjalan (jangan hantar pet lama selepas reset)
      await resetPet!(password);  // server dahulu: kata laluan salah → pet kekal
      pet = null; dirty = false;
      await clearLocalPet(me);
      void startGame();           // tiada pet → skrin pilih telur
    } : undefined,
    status: () => (uid === LOCAL_UID ? t("auth.devMode") : syncStatus),
  });
}

async function openEvolve() {
  const dex = await loadDex(uid!);
  showEvolve(pet!, dex, async (choice) => {
    const from = pet!.species;
    setPet(evolve(pet!, choice, Date.now()));
    await addToDex(uid!, pet!.species);
    void sync();
    showEvolveResult(from, pet!.species, home);
  }, home);
}

async function startGame() {
  let loaded: PetState | null;
  try {
    loaded = await loadPet(uid!);
  } catch (e) {
    return showRetry(errText(e)); // server tak dapat dihubungi dan tiada save peranti
  }
  if (!loaded) {
    const me = uid!;
    showEggSelect(
      // Tuntut pet (dan nama unik) di server dahulu; gagal → pemain cuba nama lain.
      async (p) => { if (me !== LOCAL_UID) await pushPet(me, p); },
      async (p) => {
        setPet(p);
        await addToDex(me, p.species); // sync() di bawah hantar dex ke server
        void sync();
        home();
      });
    return;
  }
  pet = loaded;
  setPet(catchUp(setTimezone(loaded, tzNow()), Date.now())); // catch-up offline dari lastSeen
  home();
}

let booting = false;
async function boot() {
  booting = true;
  try { await bootInner(); } finally { booting = false; hideSplash(); }
}

function showRetry(msg: string) {
  mount(h("main", { class: "screen" },
    h("section", { class: "card stack" },
      h("h2", {}, t("err.loadTitle")), h("p", {}, msg),
      h("button", { class: "btn primary", onclick: () => void boot() }, t("err.retry")))));
}

async function bootInner() {
  void navigator.storage?.persist?.(); // kurangkan risiko Safari padam save
  // Main tanpa akaun hanya untuk ujian pembangun: `npm run dev` + ?local
  if (import.meta.env.DEV && new URLSearchParams(location.search).has("local")) {
    uid = LOCAL_UID;
    toast(t("auth.devMode"));
    return startGame();
  }
  // Link pengesahan dari email: /?verify=TOKEN
  const params = new URLSearchParams(location.search);
  const verify = params.get("verify");
  if (verify) {
    history.replaceState(null, "", location.pathname);
    try {
      await verifyEmail(verify);
      uid = null;
      return showAuth("login", t("auth.verified"));
    } catch (e) {
      uid = null;
      return showAuth("login", errText(e));
    }
  }
  let session: { uid: string; role: "player" | "admin" } | null;
  try { session = await getSession(); } catch { session = null; }
  // /admin = link khas admin: terus ke skrin log masuk (bukan daftar).
  if (!session) { uid = null; return location.pathname.replace(/\/+$/, "") === "/admin" ? showAuth("login", "Admin") : showAuth(); }
  uid = session.uid;
  if (session.role === "admin") {
    // Admin: panel utiliti sahaja, tak boleh main.
    let name = "admin";
    try { name = (await getUsername(uid)) ?? name; } catch { /* offline */ }
    return showAdmin({ username: name, logout: () => void signOut() });
  }
  try {
    if (!(await getUsername(uid))) return showUsername(uid, startGame);
  } catch (e) {
    console.warn("[RAKSA] tak dapat semak profil (offline?)", e); // teruskan dengan save peranti
  }
  return startGame();
}

async function logout() {
  await sync();
  await signOut();
}

onAuth((event, who) => {
  // Jadualkan (jangan await terus dalam callback auth).
  if (event === "SIGNED_IN" && who && !booting && who !== uid) setTimeout(boot);
  if (event === "SIGNED_OUT" && uid !== LOCAL_UID) { uid = null; pet = null; dirty = false; setTimeout(() => showAuth("login", location.pathname.startsWith("/admin") ? "Admin" : "")); }
});

setInterval(() => void sync(), SYNC_EVERY_MS);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") void sync(); });
window.addEventListener("online", () => void sync());

boot().catch((e) => { console.error(e); toast(t("err.generic", { msg: String(e) })); });
