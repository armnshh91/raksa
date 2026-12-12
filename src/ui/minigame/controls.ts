// Kawalan gaya battle bersama (Dummy Fight, Battle CPU, battle kawan nanti):
// pad ◀ ▶ (tahan untuk gerak; tekan = berpaling), Lompat, Serang, Tahan (Remaja+), Super (meter 5 kotak).
// Papan kekunci: A/D atau ←/→, W/↑/Space lompat, J serang, K tahan, L super, Esc keluar.
import supersData from "../../data/supers.json";
import type { BattleInput } from "../../game/battle";
import { t } from "../../i18n";
import { h } from "../dom";
import { iconSvg, type IconName } from "../icons";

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

export function createFightControls(host: HTMLElement, o: { canBlock: boolean; onQuit: () => void; canDown?: boolean; /** Kejar-kejar: lari & lompat sahaja (tiada serang/super). */ moveOnly?: boolean }): FightControls {
  const ctl = (icon: IconName, label: string, cls: string) => {
    const b = h("button", { class: `btn mg-btn ${cls}`, "aria-label": label, title: label });
    b.innerHTML = `${iconSvg(icon, 40)}<span>${label}</span>`;
    return b;
  };
  const bLeft = ctl("left", t("fight.left"), "pad");
  const bRight = ctl("right", t("fight.right"), "pad");
  const bJump = ctl("jump", t("fight.jump"), o.moveOnly ? "primary big-btn" : "");
  const bDown = ctl("down", t("fight.down"), "pad");
  const bAttack = ctl("attack", t("fight.attack"), "primary big-btn");
  const bBlock = ctl("block", t("fight.block"), "");
  const bSuper = ctl("super", t("fight.super"), "super-btn");
  const pips = h("div", { class: "pips" }, ...Array.from({ length: SUPER_MAX }, () => h("i")));
  bSuper.append(pips);
  host.classList.add("fight-controls");
  host.append(
    h("div", { class: "mg-group dpad" }, bLeft, bRight, ...(o.canDown ? [bDown] : [])),
    h("div", { class: "mg-group acts" }, ...(o.moveOnly ? [bJump] : [...(o.canBlock ? [bBlock] : []), bSuper, bJump, bAttack])));

  const st = { left: false, right: false, jump: false, attack: false, block: false, super: false, down: false };
  let enabled = true;
  type Tap = "jump" | "attack" | "block" | "super" | "down";
  const press = (k: Tap) => { if (enabled) st[k] = true; };
  const tap = (b: HTMLElement, k: Tap) =>
    b.addEventListener("pointerdown", (e) => { e.preventDefault(); press(k); });
  tap(bAttack, "attack"); tap(bBlock, "block"); tap(bSuper, "super"); tap(bJump, "jump"); tap(bDown, "down");
  const hold = (b: HTMLElement, k: "left" | "right") => {
    b.addEventListener("pointerdown", (e) => { e.preventDefault(); st[k] = true; b.setPointerCapture?.(e.pointerId); b.classList.add("held"); });
    for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) b.addEventListener(ev, () => { st[k] = false; b.classList.remove("held"); });
  };
  hold(bLeft, "left"); hold(bRight, "right");

  const keysL = ["ArrowLeft", "KeyA"], keysR = ["ArrowRight", "KeyD"];
  const onKey = (e: KeyboardEvent) => {
    const down = e.type === "keydown";
    if (keysL.includes(e.code)) { st.left = down; bLeft.classList.toggle("held", down); e.preventDefault(); return; }
    if (keysR.includes(e.code)) { st.right = down; bRight.classList.toggle("held", down); e.preventDefault(); return; }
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
      const r: FightInput = { ...st, left: enabled && st.left, right: enabled && st.right };
      st.jump = st.attack = st.block = st.super = st.down = false;
      return r;
    },
    setMeter(meter) {
      bSuper.classList.toggle("ready", meter >= SUPER_MAX);
      [...pips.children].forEach((p, i) => p.classList.toggle("on", i < Math.floor(meter)));
    },
    setEnabled(on) {
      enabled = on;
      for (const b of [bAttack, bBlock, bSuper, bJump, bLeft, bRight, bDown]) b.disabled = !on;
      if (!on) { st.left = st.right = false; bLeft.classList.remove("held"); bRight.classList.remove("held"); }
    },
    dispose() {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
    },
  };
}
