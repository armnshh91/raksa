// Bunyi chiptune 8-bit disintesis terus dengan Web Audio: tiada fail audio, saiz kecil, sesuai gaya pixel.
// - sfx(nama): kesan bunyi pendek.
// - music("title" | "home" | "town" | "train" | "pvp" | null): gelung muzik latar ringkas (chiptune).
// - Tetapan bisu disimpan dalam localStorage. Audio hanya dimulakan selepas sentuhan pertama (syarat pelayar).

type Wave = OscillatorType;
const KEY = "raksa:sound";

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let sfxBus: GainNode | null = null;
let musicBus: GainNode | null = null;
let muted = localStorage.getItem(KEY) === "off";
const listeners = new Set<(muted: boolean) => void>();

function ac(): AudioContext | null {
  if (ctx) return ctx;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain(); master.gain.value = muted ? 0 : 0.9; master.connect(ctx.destination);
  sfxBus = ctx.createGain(); sfxBus.gain.value = 0.32; sfxBus.connect(master);
  musicBus = ctx.createGain(); musicBus.gain.value = 0.11; musicBus.connect(master);
  return ctx;
}

/** Panggil sekali semasa boot: buka kunci audio pada sentuhan/kekunci pertama. */
export function initSound() {
  const unlock = () => {
    const c = ac();
    if (!c) return;
    window.removeEventListener("pointerdown", unlock, true);
    window.removeEventListener("keydown", unlock, true);
    const go = () => { if (wanted && !playing) startMusic(wanted); };
    if (c.state === "running") go(); else void c.resume().then(go);
  };
  window.addEventListener("pointerdown", unlock, true);
  window.addEventListener("keydown", unlock, true);
  // Tab tersembunyi: senyapkan (jimat bateri)
  document.addEventListener("visibilitychange", () => {
    if (!ctx) return;
    if (document.hidden) void ctx.suspend(); else void ctx.resume();
  });
}

export function isMuted() { return muted; }
export function setMuted(m: boolean) {
  muted = m;
  localStorage.setItem(KEY, m ? "off" : "on");
  if (master && ctx) master.gain.setTargetAtTime(m ? 0 : 0.9, ctx.currentTime, 0.02);
  listeners.forEach((fn) => fn(m));
}
export function onMuteChange(fn: (muted: boolean) => void) { listeners.add(fn); return () => listeners.delete(fn); }

// ---------- Sintesis asas ----------
/** Satu nota: frekuensi (boleh luncur ke `to`), tempoh, gelombang, kelantangan. */
function tone(o: { f: number; to?: number; dur: number; wave?: Wave; vol?: number; at?: number; bus?: GainNode | null; slide?: "lin" | "exp" }) {
  const c = ac(); const bus = o.bus ?? sfxBus;
  if (!c || !bus || c.state !== "running") return;
  const t0 = c.currentTime + (o.at ?? 0);
  const osc = c.createOscillator(), g = c.createGain();
  osc.type = o.wave ?? "square";
  osc.frequency.setValueAtTime(o.f, t0);
  if (o.to) {
    if (o.slide === "lin") osc.frequency.linearRampToValueAtTime(o.to, t0 + o.dur);
    else osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.to), t0 + o.dur);
  }
  const v = o.vol ?? 1;
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(v, t0 + 0.005);
  g.gain.setValueAtTime(v, t0 + o.dur * 0.6);
  g.gain.exponentialRampToValueAtTime(0.0008, t0 + o.dur);
  osc.connect(g).connect(bus);
  osc.start(t0); osc.stop(t0 + o.dur + 0.02);
}

let noiseBuf: AudioBuffer | null = null;
/** Hingar (letupan, pukulan, bersih). Penapis lulus-rendah untuk warna bunyi. */
function noise(o: { dur: number; vol?: number; at?: number; cutoff?: number; cutTo?: number; bus?: GainNode | null; hp?: number }) {
  const c = ac(); const bus = o.bus ?? sfxBus;
  if (!c || !bus || c.state !== "running") return;
  if (!noiseBuf) {
    noiseBuf = c.createBuffer(1, c.sampleRate * 0.5, c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t0 = c.currentTime + (o.at ?? 0);
  const src = c.createBufferSource(); src.buffer = noiseBuf;
  const lp = c.createBiquadFilter(); lp.type = "lowpass";
  lp.frequency.setValueAtTime(o.cutoff ?? 3000, t0);
  if (o.cutTo) lp.frequency.exponentialRampToValueAtTime(o.cutTo, t0 + o.dur);
  const g = c.createGain();
  g.gain.setValueAtTime(o.vol ?? 0.6, t0);
  g.gain.exponentialRampToValueAtTime(0.0008, t0 + o.dur);
  if (o.hp) { const hp = c.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = o.hp; src.connect(hp).connect(lp).connect(g).connect(bus); }
  else src.connect(lp).connect(g).connect(bus);
  src.start(t0); src.stop(t0 + o.dur + 0.02);
}

/** Arpeggio pantas: senarai nota (Hz) berturut-turut. */
function arp(notes: number[], step: number, wave: Wave = "square", vol = 0.8, at = 0) {
  notes.forEach((f, i) => tone({ f, dur: step * 1.1, wave, vol, at: at + i * step }));
}

// Not (Hz)
const N: Record<string, number> = {};
["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"].forEach((n, i) => {
  for (let o = 2; o <= 7; o++) N[`${n}${o}`] = 440 * Math.pow(2, (i - 9 + (o - 4) * 12) / 12);
});

// ---------- Kesan bunyi ----------
export type Sfx =
  | "tap" | "error" | "ok" | "welcome" | "feed" | "snack" | "clean" | "rain" | "shake" | "plop" | "lightOff" | "lightOn" | "medicine" | "pet" | "levelUp"
  | "hatch" | "crack" | "evolve" | "select"
  | "count" | "go" | "jump" | "star" | "bump" | "result"
  | "punch" | "crit" | "whiff" | "shot" | "block" | "stun" | "superReady" | "super" | "ko" | "warn";

const SFX: Record<Sfx, () => void> = {
  tap: () => tone({ f: 880, dur: 0.05, vol: 0.5 }),
  ok: () => arp([N.C6, N.G6], 0.06, "square", 0.5),
  welcome: () => arp([N.C5, N.E5, N.G5, N.C6, N.E6], 0.07, "triangle", 0.7),
  select: () => arp([N.E5, N.A5], 0.05, "square", 0.6),
  error: () => { tone({ f: 220, dur: 0.12, vol: 0.6 }); tone({ f: 165, dur: 0.18, vol: 0.6, at: 0.1 }); },
  feed: () => { [0, 0.16, 0.32].forEach((at) => { tone({ f: 330, to: 200, dur: 0.07, vol: 0.7, at }); noise({ dur: 0.05, vol: 0.25, at, cutoff: 1800 }); }); },
  snack: () => arp([N.C6, N.E6, N.G6, N.C7], 0.045, "square", 0.55),
  rain: () => { for (let i = 0; i < 14; i++) noise({ dur: 0.04, vol: 0.18, cutoff: 5000 + (i % 3) * 1500, at: i * 0.13 }); noise({ dur: 1.9, vol: 0.12, cutoff: 3000 }); },
  shake: () => { for (let i = 0; i < 5; i++) noise({ dur: 0.05, vol: 0.3, cutoff: 7000, at: i * 0.07 }); },
  plop: () => { tone({ f: 500, to: 180, dur: 0.1, wave: "triangle", vol: 0.7 }); noise({ dur: 0.05, vol: 0.3, cutoff: 1200, at: 0.02 }); },
  clean: () => { noise({ dur: 0.35, vol: 0.35, cutoff: 6000, cutTo: 800 }); arp([N.G5, N.C6, N.E6], 0.06, "triangle", 0.7, 0.2); },
  lightOff: () => { tone({ f: 1200, dur: 0.03, vol: 0.4 }); tone({ f: 520, to: 260, dur: 0.18, wave: "triangle", vol: 0.6, at: 0.03 }); },
  lightOn: () => { tone({ f: 1200, dur: 0.03, vol: 0.4 }); tone({ f: 260, to: 520, dur: 0.18, wave: "triangle", vol: 0.6, at: 0.03 }); },
  medicine: () => { tone({ f: 300, to: 900, dur: 0.25, wave: "triangle", vol: 0.7, slide: "lin" }); arp([N.E6, N.G6], 0.06, "square", 0.4, 0.25); },
  pet: () => { tone({ f: 700, to: 1100, dur: 0.08, vol: 0.5 }); tone({ f: 900, to: 1400, dur: 0.08, vol: 0.5, at: 0.1 }); },
  levelUp: () => arp([N.C5, N.E5, N.G5, N.C6, N.G5, N.C6], 0.07, "square", 0.7),
  crack: () => noise({ dur: 0.08, vol: 0.6, cutoff: 2500 }),
  hatch: () => { noise({ dur: 0.25, vol: 0.5, cutoff: 4000, cutTo: 600 }); arp([N.C5, N.E5, N.G5, N.C6, N.E6, N.G6], 0.08, "square", 0.7, 0.15); },
  evolve: () => {
    tone({ f: 200, to: 1600, dur: 1.0, wave: "sawtooth", vol: 0.25, slide: "lin" });
    arp([N.C5, N.G5, N.C6, N.E6, N.G6, N.C7], 0.09, "square", 0.6, 0.9);
  },
  count: () => tone({ f: N.A4, dur: 0.12, vol: 0.6 }),
  go: () => tone({ f: N.A5, dur: 0.3, vol: 0.7 }),
  jump: () => tone({ f: 260, to: 620, dur: 0.12, vol: 0.45, slide: "lin" }),
  star: () => arp([N.B5, N.E6], 0.05, "square", 0.55),
  bump: () => { noise({ dur: 0.15, vol: 0.6, cutoff: 900 }); tone({ f: 160, to: 70, dur: 0.18, wave: "triangle", vol: 0.8 }); },
  result: () => arp([N.G4, N.C5, N.E5, N.G5, N.E5, N.G5, N.C6], 0.08, "square", 0.6),
  punch: () => { noise({ dur: 0.07, vol: 0.55, cutoff: 1500 }); tone({ f: 180, to: 90, dur: 0.08, wave: "triangle", vol: 0.8 }); },
  crit: () => { noise({ dur: 0.1, vol: 0.7, cutoff: 3000 }); tone({ f: 300, to: 120, dur: 0.12, vol: 0.6 }); tone({ f: N.E6, dur: 0.08, vol: 0.4, at: 0.05 }); },
  whiff: () => noise({ dur: 0.12, vol: 0.25, cutoff: 5000, cutTo: 1200 }),
  shot: () => tone({ f: 1400, to: 300, dur: 0.12, vol: 0.4 }),
  block: () => { tone({ f: 1800, dur: 0.04, vol: 0.4 }); tone({ f: 900, dur: 0.1, wave: "triangle", vol: 0.6, at: 0.02 }); },
  stun: () => { tone({ f: 500, to: 250, dur: 0.15, vol: 0.5 }); arp([N.E6, N.C6, N.E6, N.C6], 0.06, "triangle", 0.4, 0.12); },
  warn: () => tone({ f: 880, dur: 0.06, vol: 0.35 }),
  superReady: () => arp([N.C6, N.G6, N.C7], 0.05, "square", 0.45),
  super: () => { tone({ f: 200, to: 1200, dur: 0.22, wave: "sawtooth", vol: 0.35, slide: "lin" }); noise({ dur: 0.45, vol: 0.7, cutoff: 5000, cutTo: 300, at: 0.2 }); tone({ f: 120, to: 40, dur: 0.4, wave: "triangle", vol: 0.9, at: 0.2 }); },
  ko: () => { noise({ dur: 0.5, vol: 0.6, cutoff: 2000, cutTo: 200 }); arp([N.G5, N.E5, N.C5, N.G4], 0.09, "triangle", 0.7, 0.1); },
};

export function sfx(name: Sfx) {
  if (muted) return;
  try { SFX[name](); } catch { /* audio tak tersedia: abai */ }
}

// ---------- Muzik latar ----------
// Corak nota 1/8 (lagu | bass), 'r' = rehat. Ringkas, mudah diingat, gelung tanpa henti.
// drum: "x" = kick, "h" = hi-hat, "s" = snare, "." = kosong (ikut panjang corak sendiri).
type Track = { bpm: number; lead: string[]; bass: string[]; leadWave: Wave; bassHold?: number; leadVol?: number; drum?: string };
const p = (s: string) => s.trim().split(/\s+/);
const TRACKS = {
  title: { // skrin daftar & log masuk: riang, mengundang
    bpm: 104, leadWave: "triangle", bassHold: 1.8, leadVol: 0.6,
    lead: p(`C5 r E5 G5 r A5 G5 r  E5 r D5 C5 r D5 E5 r  F5 r A5 C6 r A5 G5 r  E5 r G5 D5 r r r r
             C5 r E5 G5 r A5 G5 r  C6 r B5 A5 r G5 E5 r  F5 r E5 D5 r C5 D5 r  C5 r r r r r r r`),
    bass: p(`C3 r G3 r C3 r G3 r  A2 r E3 r A2 r E3 r  F2 r C3 r F2 r C3 r  G2 r D3 r G2 r B2 r
             C3 r G3 r C3 r G3 r  A2 r E3 r A2 r E3 r  F2 r C3 r G2 r D3 r  C3 r G2 r C3 r r r`),
    drum: "x . h . s . h .",
  },
  home: { // rumah: santai, pentatonik kampung
    bpm: 92, leadWave: "triangle", bassHold: 3.5,
    lead: p(`E5 r G5 A5 r G5 E5 r  D5 r E5 G5 r E5 D5 r  C5 r D5 E5 r G5 E5 r  D5 r C5 A4 r r C5 r`),
    bass: p(`C3 r r r G3 r r r  A2 r r r E3 r r r  F3 r r r C3 r r r  G2 r r r C3 r r r`),
  },
  town: { // bandar: melompat, ramah
    bpm: 116, leadWave: "square", bassHold: 0.9, leadVol: 0.38,
    lead: p(`G4 r B4 D5 r B4 G5 r  E5 r D5 B4 r G4 A4 r  C5 r E5 G5 r E5 C5 r  D5 r F#5 A5 r F#5 D5 r
             G4 r B4 D5 r G5 B5 r  A5 r G5 E5 r C5 E5 r  D5 r B4 G4 r A4 B4 r  G4 r r r D5 r G4 r`),
    bass: p(`G2 r D3 r G2 r D3 r  E2 r B2 r E2 r B2 r  C3 r G3 r C3 r G3 r  D3 r A3 r D3 r F#3 r
             G2 r D3 r G2 r D3 r  A2 r E3 r A2 r E3 r  D3 r A2 r D3 r F#2 r  G2 r D3 r G2 r r r`),
    drum: "x . h . h . h .",
  },
  train: { // training & battle CPU: laju & bersemangat
    bpm: 140, leadWave: "square", bassHold: 0.9,
    lead: p(`A4 C5 E5 A5 G5 E5 C5 E5  F5 A5 C6 A5 G5 E5 D5 E5  A4 C5 E5 A5 B5 G5 E5 G5  A5 r E5 r A5 r r r`),
    bass: p(`A2 r A3 r A2 r A3 r  F2 r F3 r G2 r G3 r  A2 r A3 r E2 r E3 r  A2 r A3 r A2 A2 A3 r`),
    drum: "x . h . s . h .",
  },
  pvp: { // PvP: tegang, minor, dram penuh
    bpm: 158, leadWave: "sawtooth", bassHold: 0.8, leadVol: 0.32,
    lead: p(`E5 r E5 G5 r E5 D5 r  E5 r B4 r D5 r E5 r  C5 r C5 E5 r C5 B4 r  C5 r G4 r B4 r C5 r
             E5 r E5 G5 r A5 G5 r  B5 r A5 G5 r E5 D5 r  E5 G5 A5 B5 r A5 G5 r  E5 r r r E4 r r r`),
    bass: p(`E2 E3 E2 E3 E2 E3 E2 E3  E2 E3 E2 E3 D2 D3 D2 D3  C2 C3 C2 C3 C2 C3 C2 C3  B2 B2 B2 B2 D2 D3 D2 D3
             E2 E3 E2 E3 E2 E3 E2 E3  G2 G3 G2 G3 A2 A3 A2 A3  C3 C3 B2 B2 A2 A2 G2 G2  E2 r E2 r E2 r r r`),
    drum: "x h s h x x s h",
  },
} satisfies Record<string, Track>;
export type MusicName = keyof typeof TRACKS;
let wanted: MusicName | null = null;
let playing: MusicName | null = null;
let timer = 0, stepIdx = 0, nextAt = 0;

function startMusic(name: MusicName) {
  const c = ac();
  if (!c || c.state !== "running") return; // tunggu sentuhan pertama (initSound)
  stopMusic();
  playing = name; stepIdx = 0; nextAt = c.currentTime + 0.1;
  const tr: Track = TRACKS[name];
  const drum = tr.drum ? tr.drum.trim().split(/\s+/) : null;
  const stepDur = 60 / tr.bpm / 2; // not 1/8
  const schedule = () => { // jadual sedikit ke depan supaya tak tersekat bila bingkai lambat
    if (!ctx || playing !== name) return;
    while (nextAt < ctx.currentTime + 0.25) {
      const at = nextAt - ctx.currentTime;
      const l = tr.lead[stepIdx % tr.lead.length], b = tr.bass[stepIdx % tr.bass.length];
      if (l !== "r") tone({ f: N[l], dur: stepDur * 0.9, wave: tr.leadWave, vol: tr.leadVol ?? 0.55, at, bus: musicBus });
      if (b !== "r") tone({ f: N[b], dur: stepDur * (tr.bassHold ?? 0.9), wave: "triangle", vol: 0.9, at, bus: musicBus });
      const d = drum?.[stepIdx % drum.length];
      if (d === "x") tone({ f: 150, to: 45, dur: 0.12, wave: "sine", vol: 1.1, at, bus: musicBus });
      else if (d === "s") noise({ dur: 0.09, vol: 0.45, cutoff: 6000, hp: 900, at, bus: musicBus });
      else if (d === "h") noise({ dur: 0.03, vol: 0.22, cutoff: 12000, hp: 6000, at, bus: musicBus });
      stepIdx++; nextAt += stepDur;
    }
  };
  schedule();
  timer = window.setInterval(schedule, 60);
}
function stopMusic() { clearInterval(timer); playing = null; }

/** Tukar muzik latar. null = senyap. Selamat dipanggil sebelum audio dibuka kunci. */
export function music(name: MusicName | null) {
  wanted = name;
  if (name === playing) return;
  if (!name) { stopMusic(); return; }
  startMusic(name);
}
