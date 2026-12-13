// Joystick analog terapung (gaya game mudah alih), bujur leper sebab gerak kiri/kanan sahaja: zon besar di kiri bawah. Sentuh di mana-mana dalam zon →
// bulatan muncul di bawah jari; seret tanpa lepas untuk gerak kiri/kanan (jari boleh keluar dari bulatan).
// Lepas = berhenti, bulatan kembali ke tempat rehat. Bingkai landskap yang diputar CSS (iOS) dikira betul.
import { h } from "./dom";
import { frameRotated } from "./orientation";

export interface Joystick {
  el: HTMLElement;
  /** Arah semasa (sentuhan atau papan kekunci). */
  readonly left: boolean;
  readonly right: boolean;
  /** Papan kekunci: gerakkan tombol supaya nampak sama macam sentuhan. */
  setKeys(left: boolean, right: boolean): void;
  setEnabled(on: boolean): void;
  /** Lepas semua (contoh bila kawalan dimatikan). */
  reset(): void;
}

/** Zon mati: seret kurang dari ini (nisbah jarak tombol maksimum) = tiada gerak. */
const DEAD = 0.25;

export function createJoystick(o: { label: string }): Joystick {
  const knob = h("div", { class: "joy-knob" });
  const base = h("div", { class: "joy-base" },
    h("i", { class: "joy-arrow l", "aria-hidden": "true" }), h("i", { class: "joy-arrow r", "aria-hidden": "true" }), knob);
  const el = h("div", { class: "joy-zone", role: "group", "aria-label": o.label }, base);
  let pid: number | null = null, enabled = true;
  let bx = 0, by = 0;   // tengah bulatan (piksel CSS dalam zon) semasa disentuh
  let kx = 0;           // offset tombol mendatar, nisbah -1..1
  let keyL = false, keyR = false;

  /** Kedudukan sentuhan dalam koordinat zon (piksel CSS, sebelum skala/putaran). */
  const local = (e: PointerEvent) => {
    const r = el.getBoundingClientRect(), w = el.offsetWidth || 1, hgt = el.offsetHeight || 1;
    if (frameRotated()) return { x: ((e.clientY - r.top) / r.height) * w, y: ((r.right - e.clientX) / r.width) * hgt };
    return { x: ((e.clientX - r.left) / r.width) * w, y: ((e.clientY - r.top) / r.height) * hgt };
  };
  const travel = () => base.offsetWidth * 0.32; // bujur leper: tombol gerak mendatar sahaja
  const dirOf = () => {
    if (pid !== null) return kx < -DEAD ? -1 : kx > DEAD ? 1 : 0;
    return keyL && !keyR ? -1 : keyR && !keyL ? 1 : 0;
  };
  const paint = () => {
    const touching = pid !== null;
    if (touching) { base.style.left = `${Math.round(bx)}px`; base.style.top = `${Math.round(by)}px`; }
    else { base.style.left = ""; base.style.top = ""; }
    const t = travel(), ox = touching ? kx : dirOf();
    knob.style.transform = `translate(calc(-50% + ${Math.round(ox * t)}px), -50%)`;
    const d = dirOf();
    el.classList.toggle("go-l", d < 0);
    el.classList.toggle("go-r", d > 0);
    el.classList.toggle("active", touching || d !== 0);
  };
  const track = (e: PointerEvent) => {
    const p = local(e), t = travel() || 1;
    kx = Math.max(-1, Math.min(1, (p.x - bx) / t)); // kiri/kanan sahaja
    paint();
  };
  const release = (e: PointerEvent) => {
    if (e.pointerId !== pid) return;
    pid = null; kx = 0;
    paint();
  };
  el.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    if (!enabled || pid !== null) return;
    pid = e.pointerId;
    try { el.setPointerCapture(e.pointerId); } catch { /* pointer tiada (contoh event sintetik) */ }
    // Bulatan muncul di bawah jari, tapi kekal penuh dalam zon
    const p = local(e), RX = base.offsetWidth / 2, RY = base.offsetHeight / 2;
    bx = Math.min(el.offsetWidth - RX, Math.max(RX, p.x));
    by = Math.min(el.offsetHeight - RY, Math.max(RY, p.y));
    track(e);
  });
  el.addEventListener("pointermove", (e) => { if (e.pointerId === pid) { e.preventDefault(); track(e); } });
  for (const ev of ["pointerup", "pointercancel", "lostpointercapture"] as const) el.addEventListener(ev, release);
  paint();

  return {
    el,
    get left() { return enabled && dirOf() < 0; },
    get right() { return enabled && dirOf() > 0; },
    setKeys(l, r) { keyL = l; keyR = r; paint(); },
    setEnabled(on) {
      enabled = on;
      el.classList.toggle("off", !on);
      if (!on) this.reset();
    },
    reset() { pid = null; kx = 0; keyL = keyR = false; paint(); },
  };
}

/** Butang aksi bulat: tekan pada pointerdown (tiada lengah), nampak ditekan, getar kecil. `repeatMs` = tahan untuk ulang. */
export function bindPress(b: HTMLElement, fire: () => void, repeatMs = 0) {
  let timer = 0, pid: number | null = null;
  const stop = (e?: PointerEvent) => {
    if (e && e.pointerId !== pid) return;
    pid = null; b.classList.remove("held");
    if (timer) { clearInterval(timer); timer = 0; }
  };
  b.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    if ((b as HTMLButtonElement).disabled) return;
    pid = e.pointerId;
    try { b.setPointerCapture(e.pointerId); } catch { /* abaikan */ }
    b.classList.add("held");
    navigator.vibrate?.(8);
    fire();
    if (repeatMs > 0 && !timer) timer = window.setInterval(() => { if ((b as HTMLButtonElement).disabled) stop(); else fire(); }, repeatMs);
  });
  for (const ev of ["pointerup", "pointercancel", "lostpointercapture"] as const) b.addEventListener(ev, (e) => stop(e as PointerEvent));
  return stop;
}
