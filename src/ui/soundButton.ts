// Butang bisu/bunyi kecil, untuk HUD rumah dan mini-game. Kekal selari dengan tetapan global.
import { t } from "../i18n";
import { h } from "./dom";
import { iconSvg } from "./icons";
import { isMuted, onMuteChange, setMuted, sfx } from "./sound";

export function soundButton(): HTMLButtonElement {
  const b = h("button", { class: "btn icon small-icon sound-btn" });
  const paint = (m: boolean) => {
    b.innerHTML = iconSvg(m ? "soundOff" : "soundOn");
    const label = t(m ? "sound.off" : "sound.on");
    b.setAttribute("aria-label", label); b.title = label;
    b.setAttribute("aria-pressed", String(!m));
  };
  paint(isMuted());
  // Kekal selari dengan butang lain (rumah ⇄ mini-game). Pendengar dibuang sendiri bila butang sudah tiada di skrin.
  const off = onMuteChange((m) => {
    if (!b.isConnected) { if (b.dataset.seen) off(); return; }
    b.dataset.seen = "1";
    paint(m);
  });
  b.onclick = () => { b.dataset.seen = "1"; setMuted(!isMuted()); sfx("tap"); };
  return b;
}
