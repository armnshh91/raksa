// Papan kekunci dalam game (phone): papan kekunci sistem menutup hampir seluruh skrin landskap,
// jadi chat bandar & kod PvP guna papan kekunci kecil sendiri. Desktop: papan kekunci fizikal seperti biasa.
import { h } from "./dom";
import { sfx } from "./sound";

export interface VKeyboard {
  /** Elemen papan kekunci (kosong & tersembunyi jika tak digunakan). */
  el: HTMLElement;
  /** True jika papan kekunci dalam game digunakan (peranti sentuh). */
  on: boolean;
  show(): void;
  hide(): void;
}

/** Phone/tablet: skrin sentuh sebagai input utama (beberapa semakan, sebab pelayar berbeza). */
export const touchDevice = () =>
  matchMedia("(pointer: coarse)").matches || matchMedia("(any-pointer: coarse)").matches ||
  (navigator.maxTouchPoints > 0 && matchMedia("(hover: none)").matches) || "ontouchstart" in window;

const TEXT = [["1234567890"], ["qwertyuiop"], ["asdfghjkl"], ["⇧", "zxcvbnm", "⌫"]];
const SYMS = [["1234567890"], ["!?@#&*()-+"], ["'\":;/_=%$"], ["abc", ".,~^<>", "⌫"]];
const DIGITS = [["123"], ["456"], ["789"], ["⌫", "0", "↵"]];

/**
 * Pasang papan kekunci dalam game pada `input`. Mod "digits" = pad nombor (kod PvP), "text" = QWERTY (chat).
 * `onEnter` dipanggil bila ↵ ditekan; `onClose` bila butang tutup ditekan (mod text).
 */
export function virtualKeyboard(input: HTMLInputElement, o: { mode: "text" | "digits"; onEnter(): void; onClose?(): void; enterLabel?: string }): VKeyboard {
  const el = h("div", { class: `vkb ${o.mode}`, hidden: true });
  const on = touchDevice();
  if (!on) return { el, on, show() {}, hide() {} };
  // readOnly: papan kekunci sistem tak akan muncul (iOS & Android); teks diubah oleh papan kekunci ini sahaja.
  input.readOnly = true;
  input.classList.add("vkb-input");
  // Papan kekunci fizikal (tablet/laptop sentuh) masih boleh menaip walaupun input baca sahaja
  input.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const max = input.maxLength > 0 ? input.maxLength : Infinity;
    if (e.key === "Backspace") { e.preventDefault(); input.value = [...input.value].slice(0, -1).join(""); }
    else if (e.key.length === 1) { e.preventDefault(); if (input.value.length < max) input.value += e.key; }
    else return;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); o.onEnter(); } });

  let layer: string[][] = o.mode === "digits" ? DIGITS : TEXT;
  let shift = false;

  const type = (ch: string) => {
    const max = input.maxLength > 0 ? input.maxLength : Infinity;
    if (input.value.length + ch.length > max) return;
    input.value += ch;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const back = () => {
    input.value = [...input.value].slice(0, -1).join("");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };

  const key = (label: string, cls = "", action = label) => {
    const b = h("button", { type: "button", class: `vk ${cls}`, tabindex: -1 }, label);
    b.addEventListener("pointerdown", (e) => {
      e.preventDefault(); // kekalkan fokus pada input
      sfx("tap");
      b.classList.add("down"); setTimeout(() => b.classList.remove("down"), 90);
      press(action);
    });
    return b;
  };

  function press(k: string) {
    switch (k) {
      case "⌫": back(); break;
      case "↵": o.onEnter(); break;
      case "⇧": shift = !shift; render(); break;
      case "?123": layer = SYMS; render(); break;
      case "abc": layer = TEXT; render(); break;
      case "space": type(" "); break;
      case "✕": o.onClose?.(); break;
      default:
        type(shift ? k.toUpperCase() : k);
        if (shift) { shift = false; render(); }
    }
  }

  function render() {
    const rows = layer.map((row) => h("div", { class: "vk-row" },
      ...row.flatMap((part) => (part.length > 1 && !["⇧", "⌫", "↵", "abc", "?123"].includes(part)
        ? [...part].map((c) => key(shift ? c.toUpperCase() : c))
        : [key(part, part === "⇧" ? `wide${shift ? " on" : ""}` : part === "↵" ? "wide enter" : part.length > 1 || part === "⌫" ? "wide" : "")]))));
    if (o.mode === "text") {
      rows.push(h("div", { class: "vk-row" },
        key("✕", "wide close"), key(layer === TEXT ? "?123" : "abc", "wide"), key(","),
        key(" ", "space", "space"), key("."), key(o.enterLabel ?? "↵", "wide enter", "↵")));
    }
    el.replaceChildren(...rows);
  }
  render();

  return {
    el, on,
    show() { el.hidden = false; },
    hide() { el.hidden = true; shift = false; if (layer !== DIGITS) layer = TEXT; render(); },
  };
}
