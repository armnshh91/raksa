// Pembantu DOM kecil (tiada framework).
type Attrs = Record<string, string | number | boolean | ((e: Event) => void) | undefined>;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K, attrs: Attrs = {}, ...children: (Node | string | null | false)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (typeof v === "function") el.addEventListener(k.replace(/^on/, "").toLowerCase(), v);
    else if (k === "class") el.className = String(v);
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, String(v));
  }
  for (const c of children) if (c !== null && c !== false) el.append(c);
  return el;
}

/** Tulis teks / lebar hanya bila berubah: aman dipanggil setiap bingkai tanpa paksa browser susun atur semula. */
export function setText(el: HTMLElement, s: string) { if (el.textContent !== s) el.textContent = s; }
const widths = new WeakMap<HTMLElement, number>();
export function setPct(el: HTMLElement, pct: number) {
  const v = Math.round(pct);
  if (widths.get(el) !== v) { widths.set(el, v); el.style.width = `${v}%`; }
}

/** Bingkai 9:16. Skrin dipasang dalam #screen; toast & overlay duduk dalam bingkai juga. */
export const app = () => document.getElementById("app")!;
const screenEl = () => document.getElementById("screen")!;

/** Ganti seluruh skrin. Pulangkan fungsi pembersih skrin sebelumnya dipanggil dahulu. */
let cleanup: (() => void) | null = null;
export function mount(screen: Node, onLeave?: () => void) {
  cleanup?.();
  cleanup = onLeave ?? null;
  screenEl().replaceChildren(screen);
  screenEl().scrollTop = 0;
}

let toastTimer = 0;
export function toast(msg: string) {
  let el = document.getElementById("toast");
  if (!el) { el = h("div", { id: "toast", role: "status" }); app().append(el); }
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el!.classList.remove("show"), 2200);
}
