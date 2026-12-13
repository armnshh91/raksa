// Joystick analog bulat (ganti pad ◀ ▶): sentuh dan seret tanpa lepas jari untuk gerak kiri/kanan.
// Jari boleh keluar dari bulatan (pointer capture) — tombol ikut arah, lepas = berhenti & tombol kembali ke tengah.
import { h } from "./dom";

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

/** Zon mati: seret kurang dari ini (nisbah jejari) = tiada gerak. */
const DEAD = 0.25;

export function createJoystick(o: { label: string }): Joystick {
  const knob = h("div", { class: "joy-knob" });
  const el = h("div", { class: "joy", role: "group", "aria-label": o.label },
    h("i", { class: "joy-arrow l", "aria-hidden": "true" }), h("i", { class: "joy-arrow r", "aria-hidden": "true" }), knob);
  let touchDx = 0, touchDy = 0, pid: number | null = null, enabled = true;
  let keyL = false, keyR = false;

  const radius = () => el.getBoundingClientRect().width / 2;
  const dirOf = () => {
    if (pid !== null) return touchDx < -DEAD ? -1 : touchDx > DEAD ? 1 : 0;
    return keyL && !keyR ? -1 : keyR && !keyL ? 1 : 0;
  };
  const paint = () => {
    const r = radius() * 0.42; // jarak tombol bergerak
    const kx = pid !== null ? touchDx : dirOf(), ky = pid !== null ? touchDy : 0;
    knob.style.transform = `translate(calc(-50% + ${Math.round(kx * r)}px), calc(-50% + ${Math.round(ky * r)}px))`;
    const d = dirOf();
    el.classList.toggle("go-l", d < 0);
    el.classList.toggle("go-r", d > 0);
    el.classList.toggle("active", pid !== null || d !== 0);
  };
  const track = (e: PointerEvent) => {
    const b = el.getBoundingClientRect();
    const R = b.width / 2;
    let dx = (e.clientX - (b.left + R)) / R, dy = (e.clientY - (b.top + R)) / R;
    const m = Math.hypot(dx, dy);
    if (m > 1) { dx /= m; dy /= m; }
    touchDx = dx; touchDy = dy;
    paint();
  };
  const release = (e: PointerEvent) => {
    if (e.pointerId !== pid) return;
    pid = null; touchDx = touchDy = 0;
    paint();
  };
  el.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    if (!enabled || pid !== null) return;
    pid = e.pointerId;
    try { el.setPointerCapture(e.pointerId); } catch { /* pointer tiada (contoh event sintetik) */ }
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
    reset() { pid = null; touchDx = touchDy = 0; keyL = keyR = false; paint(); },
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
