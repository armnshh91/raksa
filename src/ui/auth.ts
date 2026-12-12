// Skrin daftar / log masuk / sahkan email, dan pilih nama pemain (hanya untuk akaun Google/Supabase tanpa nama).
import { t } from "../i18n";
import {
  backend, createProfile, getConfig, googleAvailable, resendVerify, signIn, signInGoogle, signUp, USERNAME_RE,
} from "../net/api";
import { h, mount } from "./dom";
import { errCode, errText } from "./errors";
import { installCard } from "./install";
import { music, sfx } from "./sound";

const logo = () => h("img", { class: "logo", src: "/brand/raksa-logo.svg", alt: "RAKSA" });

/** Halaman pertama: Daftar (pemain baru). Pemain lama tekan "Log in". Main hanya selepas login. */
export function showAuth(start: "login" | "register" = "register", notice = "") {
  music("title");
  let mode = start;
  const username = h("input", { type: "text", maxlength: 20, autocomplete: "username", placeholder: t("auth.username") });
  const userHint = h("p", { class: "small muted" }, t("name.hint"));
  const email = h("input", { type: "email", autocomplete: "email", required: true, placeholder: t("auth.email") });
  const pass = h("input", { type: "password", autocomplete: "current-password", required: true, minlength: 6, placeholder: t("auth.password") });
  const pass2 = h("input", { type: "password", autocomplete: "new-password", minlength: 6, placeholder: t("auth.password2") });
  const info = h("p", { class: "note", "aria-live": "polite" });
  const resend = h("button", { type: "button", class: "btn", hidden: true }, t("auth.resend"));
  const submit = h("button", { type: "submit", class: "btn primary" }, t("auth.register"));
  const title = h("h2", {});
  const sub = h("p", { class: "small muted" });
  const switchBtn = h("button", { type: "button", class: "link" });
  const setMode = (m: typeof mode) => {
    mode = m;
    const reg = m === "register";
    title.textContent = t(reg ? "auth.registerTitle" : "auth.loginTitle");
    sub.textContent = t(reg ? "auth.registerSub" : "auth.loginSub");
    submit.textContent = t(reg ? "auth.register" : "auth.login");
    switchBtn.textContent = t(reg ? "auth.haveAccount" : "auth.noAccount");
    pass.autocomplete = reg ? "new-password" : "current-password";
    for (const el of [username, userHint, pass2]) el.hidden = !reg;
    username.required = reg; pass2.required = reg;
    info.textContent = ""; resend.hidden = true;
  };
  switchBtn.onclick = () => { sfx("tap"); setMode(mode === "login" ? "register" : "login"); };
  setMode(start);
  if (notice) info.textContent = notice;

  resend.onclick = async () => {
    resend.disabled = true;
    try { await resendVerify(email.value.trim()); info.textContent = t("auth.resent"); } catch (e) { info.textContent = errText(e); }
    resend.disabled = false;
  };

  const form = h("form", { class: "card stack" },
    title, sub, username, userHint, email, pass, pass2, submit, info, resend,
    ...(googleAvailable ? [h("p", { class: "or" }, t("auth.or")), h("button", {
      type: "button", class: "btn",
      onclick: () => signInGoogle().catch((e) => (info.textContent = errText(e))),
    }, t("auth.google"))] : []),
    switchBtn,
  );
  form.onsubmit = async (e) => {
    e.preventDefault();
    info.textContent = ""; resend.hidden = true;
    const mail = email.value.trim();
    if (mode === "register") {
      if (!USERNAME_RE.test(username.value.trim())) { sfx("error"); info.textContent = t("name.invalid"); return; }
      if (pass.value !== pass2.value) { sfx("error"); info.textContent = t("auth.mismatch"); return; }
    }
    sfx("tap");
    submit.disabled = true;
    try {
      if (mode === "login") { await signIn(mail, pass.value); sfx("welcome"); } // berjaya → onAuth dalam main.ts teruskan
      else {
        const how = await signUp(mail, pass.value, username.value.trim());
        sfx("welcome");
        if (how === "approval") return showPending(username.value.trim());
        if (how === "email") return showCheckEmail(mail);
      }
    } catch (err) {
      sfx("error");
      info.textContent = errText(err);
      if (errCode(err) === "not_verified") resend.hidden = false;
    } finally {
      submit.disabled = false;
    }
  };
  mount(h("main", { class: "screen" }, logo(), h("p", { class: "tagline" }, t("tagline")), form, installCard()));
  // Pendaftaran ditutup oleh admin: beritahu awal.
  getConfig().then((c) => {
    if (c.registrationOpen) return;
    if (mode === "register") info.textContent = t("err.registration_closed");
  }).catch(() => {});
}

/** Selepas daftar (mod kelulusan): tunggu admin luluskan. */
function showPending(username: string) {
  mount(h("main", { class: "screen" }, logo(),
    h("section", { class: "card stack" },
      h("h2", {}, t("auth.pendingTitle")),
      h("p", {}, t("auth.pendingBody", { name: username })),
      h("button", { type: "button", class: "btn primary", onclick: () => showAuth("login") }, t("auth.haveAccount")),
    )));
}

/** Selepas daftar: minta pemain buka email dan tekan link pengesahan. */
function showCheckEmail(email: string) {
  const info = h("p", { class: "note", "aria-live": "polite" });
  const resend = h("button", { type: "button", class: "btn" }, t("auth.resend"));
  resend.onclick = async () => {
    resend.disabled = true;
    try { await resendVerify(email); info.textContent = t("auth.resent"); } catch (e) { info.textContent = errText(e); }
    resend.disabled = false;
  };
  const devMail = import.meta.env.DEV && backend === "local"
    ? [h("a", { class: "btn", href: "/api/dev/mail", target: "_blank", rel: "noopener" }, t("auth.devMailbox"))] : [];
  mount(h("main", { class: "screen" }, logo(),
    h("section", { class: "card stack" },
      h("h2", {}, t("auth.checkTitle")),
      h("p", {}, t("auth.checkBody", { email })),
      ...devMail, resend, info,
      h("button", { type: "button", class: "link", onclick: () => showAuth("login") }, t("auth.haveAccount")),
    )));
}

/** Akaun tanpa nama pemain (contoh log masuk Google melalui Supabase). */
export function showUsername(uid: string, done: () => void) {
  const input = h("input", { type: "text", maxlength: 20, autocomplete: "nickname", required: true, placeholder: t("name.placeholder") });
  const info = h("p", { class: "note" }, t("name.hint"));
  const submit = h("button", { type: "submit", class: "btn primary" }, t("name.save"));
  const form = h("form", { class: "card stack" }, h("h2", {}, t("name.title")), input, info, submit);
  form.onsubmit = async (e) => {
    e.preventDefault();
    const name = input.value.trim();
    if (!USERNAME_RE.test(name)) { info.textContent = t("name.invalid"); return; }
    submit.disabled = true;
    try {
      if ((await createProfile(uid, name)) === "taken") info.textContent = t("name.taken");
      else done();
    } catch (err) {
      info.textContent = errText(err);
    } finally {
      submit.disabled = false;
    }
  };
  mount(h("main", { class: "screen" }, logo(), form));
  input.focus();
}
