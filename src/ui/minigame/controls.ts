// Kawalan gaya battle bersama (Dummy Fight, Battle CPU, arena PvP, kejar-kejar):
// kiri: joystick terapung bujur (seret tanpa lepas untuk gerak; arah = berpaling) + Lompat & Turun (arena);
// kanan: Serang (besar, tahan untuk ulang), Super (meter 5 titik), Tahan (Remaja+).
// Papan kekunci: A/D atau ←/→, W/↑/Space lompat, S/↓ turun, J serang, K tahan, L super, Esc keluar.
import supersData from "../../data/supers.json";
import type { BattleInput } from "../../game/battle";
import { t } from "../../i18n";
import { h } from "../dom";
import { iconSvg, type IconName } from "../icons";
import { bindPress, createJoystick } from "../joystick";

export type FightInput = BattleInput & { down: boolean };
export interface FightControls {
  /** Input bingkai ini. Tekanan (attack/jump/block/super/down) dikosongkan selepas dibaca. */
  take(): FightInput;
  /** Kemas kini paparan meter Super. */
  setMeter(meter: number): void;
  setEnabled(on: boolean): void;
  dispose(): void;
}

const SUPER_MAX = supersData.meter.max;
/** Tahan Serang: ulang setiap tempoh ini (cooldown sebenar tetap dikawal oleh game/server). */
const ATTACK_REPEAT_MS = 150;

/** Butang bulat: ikon + label kecil. */
export function roundBtn(icon: IconName, label: string, cls: string): HTMLButtonElement {
  const b = h("button", { type: "button", class: `btn mg-btn rnd ${cls}`, "aria-label": label, title: label }) as HTMLButtonElement;
  b.innerHTML = `${iconSvg(icon, 40)}<span>${label}</span>`;
  return b;
}

export function createFightControls(host: HTMLElement, o: { canBlock: boolean; onQuit: () => void; canDown?: boolean; /** Kejar-kejar: lari & lompat sahaja (tiada serang/super). */ moveOnly?: boolean }): FightControls {
  const joy = createJoystick({ label: `${t("fight.left")} / ${t("fight.right")}` });
  const bJump = roundBtn("jump", t("fight.jump"), o.moveOnly ? "a-main primary" : "a-jump");
  const bDown = roundBtn("down", t("fight.down"), "a-down");
  const bAttack = roundBtn("attack", t("fight.attack"), "a-main primary");
  const bBlock = roundBtn("block", t("fight.block"), "a-block");
  const bSuper = roundBtn("super", t("fight.super"), "a-super super-btn");
  const pips = h("div", { class: "pips" }, ...Array.from({ length: SUPER_MAX }, () => h("i")));
  bSuper.append(pips);
  host.classList.add("fight-controls");
  // Kiri: joystick + Lompat/Turun (ibu jari kiri). Kanan: Serang, Super, Tahan.
  // Kejar-kejar (lari & lompat sahaja): Lompat kekal besar di kanan supaya kedua-dua ibu jari ada kerja.
  const leftBtns: HTMLElement[] = o.moveOnly ? (o.canDown ? [bDown] : []) : [bJump, ...(o.canDown ? [bDown] : [])];
  const acts: HTMLElement[] = o.moveOnly ? [bJump] : [...(o.canBlock ? [bBlock] : []), bSuper, bAttack];
  host.append(
    h("div", { class: "mg-group dpad" }, joy.el, h("div", { class: "move-acts" }, ...leftBtns)),
    h("div", { class: `mg-group acts cluster${o.moveOnly ? " move-only" : ""}` }, ...acts));

  const st = { jump: false, attack: false, block: false, super: false, down: false };
  let enabled = true;
  type Tap = keyof typeof st;
  const press = (k: Tap) => { if (enabled) st[k] = true; };
  const stops = [
    bindPress(bAttack, () => press("attack"), ATTACK_REPEAT_MS),
    bindPress(bBlock, () => press("block")),
    bindPress(bSuper, () => press("super")),
    bindPress(bJump, () => press("jump")),
    bindPress(bDown, () => press("down")),
  ];

  const keysL = ["ArrowLeft", "KeyA"], keysR = ["ArrowRight", "KeyD"];
  let kL = false, kR = false;
  const onKey = (e: KeyboardEvent) => {
    const down = e.type === "keydown";
    if (keysL.includes(e.code)) { kL = down; joy.setKeys(kL, kR); e.preventDefault(); return; }
    if (keysR.includes(e.code)) { kR = down; joy.setKeys(kL, kR); e.preventDefault(); return; }
    if (!down || e.repeat) return;
    if (["Space", "ArrowUp", "KeyW"].includes(e.code)) { e.preventDefault(); press("jump"); }
    else if (o.canDown && ["ArrowDown", "KeyS"].includes(e.code)) { e.preventDefault(); press("down"); }
    else if (e.code === "KeyJ") press("attack");
    else if (e.code === "KeyK") press("block");
    else if (e.code === "KeyL") press("super");
    else if (e.code === "Escape") o.onQuit();
  };
  window.addEventListener("keydown", onKey);
  window.addEventListener("keyup", onKey);

  return {
    take() {
      const r: FightInput = { ...st, left: enabled && joy.left, right: enabled && joy.right };
      st.jump = st.attack = st.block = st.super = st.down = false;
      return r;
    },
    setMeter(meter) {
      bSuper.classList.toggle("ready", meter >= SUPER_MAX);
      [...pips.children].forEach((p, i) => p.classList.toggle("on", i < Math.floor(meter)));
    },
    setEnabled(on) {
      if (on === enabled) return;
      enabled = on;
      for (const b of [bAttack, bBlock, bSuper, bJump, bDown]) b.disabled = !on;
      joy.setEnabled(on);
      if (!on) { kL = kR = false; stops.forEach((s) => s()); }
    },
    dispose() {
      stops.forEach((s) => s());
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
    },
  };
}
