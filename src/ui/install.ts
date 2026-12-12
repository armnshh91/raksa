// Pasang sebagai app (PWA). Android/Chrome: prompt sebenar. iPhone/iPad: panduan Share → Add to Home Screen.
import { t } from "../i18n";
import { h } from "./dom";

type InstallPrompt = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
let deferred: InstallPrompt | null = null;
const listeners = new Set<() => void>();

/** Panggil sekali semasa app mula, supaya prompt pemasangan tak terlepas. */
export function captureInstallPrompt() {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as InstallPrompt;
    listeners.forEach((fn) => fn());
  });
  window.addEventListener("appinstalled", () => { deferred = null; listeners.forEach((fn) => fn()); });
}

export const isInstalled = () =>
  matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

/** Kad "Install app" (Settings / skrin log masuk). Pulangkan null jika dah dipasang. */
export function installCard(): HTMLElement | null {
  if (isInstalled()) return null;
  const body = h("div", { class: "stack" });
  const card = h("section", { class: "card stack install-card" },
    h("div", { class: "row" }, h("img", { src: "/brand/raksa-icon-192.png", alt: "", width: 40, height: 40, class: "install-icon" }),
      h("div", {}, h("strong", {}, t("install.title")), h("p", { class: "small muted" }, t("install.why")))),
    body);
  const paint = () => {
    body.replaceChildren();
    if (deferred) {
      const b = h("button", { class: "btn primary" }, t("install.button"));
      b.onclick = async () => {
        const p = deferred; if (!p) return;
        await p.prompt();
        const { outcome } = await p.userChoice;
        if (outcome === "accepted") card.remove();
        deferred = null; paint();
      };
      body.append(b);
    } else if (isIOS()) {
      body.append(h("ol", { class: "small install-steps" },
        h("li", {}, t("install.ios1")), h("li", {}, t("install.ios2")), h("li", {}, t("install.ios3"))));
    } else {
      body.append(h("p", { class: "small" }, t("install.other")));
    }
  };
  paint();
  listeners.add(paint);
  return card;
}

/** Buang skrin loading (index.html) dengan pudar, selepas paparan minimum supaya tak berkelip. */
export function hideSplash(minMs = 600) {
  const el = document.getElementById("splash");
  if (!el || el.classList.contains("hide")) return;
  const wait = Math.max(0, minMs - performance.now());
  setTimeout(() => { el.classList.add("hide"); setTimeout(() => el.remove(), 400); }, wait);
}
