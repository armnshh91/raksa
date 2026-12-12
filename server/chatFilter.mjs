// Penapis chat (dijalankan di server, tak boleh dipintas dari app).
// - Carutan BM / BI / English termasuk slang & ejaan leet → ditukar "***".
// - Nombor telefon, link dan akaun media sosial → ditukar "***" (lindungi budak-budak, kurangkan scam).
// Senarai sengaja ringkas & boleh ditambah; padanan ikut perkataan supaya "kelas" atau "Assalamualaikum" tak tersekat.

/** Perkataan yang ditapis bila muncul sebagai satu perkataan (selepas dinormalkan). */
const WORDS = [
  // English
  "fuck", "fucking", "fucker", "fck", "fk", "fack", "fak", "fuk", "fcuk", "phuck", "fukin", "shit", "bitch", "asshole", "ass", "dick", "pussy", "cunt", "bastard",
  "motherfucker", "mf", "wtf", "stfu", "slut", "whore", "nigga", "nigger", "retard", "faggot", "fag", "porn", "sex", "nude", "nudes",
  // Bahasa Melayu
  "babi", "sial", "celaka", "puki", "pukimak", "pantat", "butoh", "konek", "kote", "lancau", "kimak", "keparat",
  "sundal", "lahanat", "palat", "haramjadah", "jadah", "bangang", "pundek", "bodo", "bodoh", "bengap", "pondan", "bapuk", "taik", "tahi",
  "cibai", "cb", "kepalabapak", "mampos", "mampus",
  // Bahasa Indonesia
  "anjing", "anjir", "bangsat", "goblok", "tolol", "kontol", "memek", "ngentot", "entot", "jancok", "jancuk", "cok", "asu",
  "bajingan", "brengsek", "kampret", "tai", "perek", "lonte", "pepek", "itil",
];
/** Rentetan kuat yang ditapis walaupun di dalam perkataan lain (contoh "fuckingg", "kontolnya"). */
const STEMS = ["fuck", "pukimak", "kontol", "ngentot", "cunt", "motherf", "puki", "pantat", "lancau", "memek", "jancok", "jancuk", "bangsat", "nigg"];

const LEET = { "0": "o", "1": "i", "!": "i", "3": "e", "4": "a", "@": "a", "5": "s", "$": "s", "7": "t", "8": "b", "9": "g", "+": "t" };
const WORDSET = new Set(WORDS);
const MASK = "***";
// Aksara kawalan & halimunan (zero-width, bidi) yang boleh dipakai untuk elak penapis.
const INVISIBLE = new RegExp("[\\u0000-\\u001f\\u007f\\u200b-\\u200f\\u2028-\\u202e\\u2060-\\u206f\\ufeff]", "g");

/** Normalkan perkataan: huruf kecil, leet → huruf, buang simbol, mampatkan huruf berulang ("fuuuck" → "fuck"). */
export function normalizeWord(w) {
  return String(w).toLowerCase()
    .replace(/[01!34@57$89+]/g, (c) => LEET[c])
    .replace(/[^a-z]/g, "")
    .replace(/(.)\1+/g, "$1");
}

function isBad(token) {
  const n = normalizeWord(token);
  if (n.length < 2) return false;
  if (WORDSET.has(n)) return true;
  // Bentuk asal tanpa mampatan juga (contoh "taik" / "kimak" kekal sama, "babbi" → "babi")
  return STEMS.some((s) => n.includes(normalizeWord(s)));
}

const URL_RE = /\b(?:https?:\/\/|www\.)\S+|\b[\w-]+(?:\.|\s*(?:dot|titik)\s*)(?:com|net|org|my|id|sg|bn|co|io|gg|xyz|me|ly|link|app|info|biz|tv)\b(?:\/\S*)?/gi;
const HANDLE_RE = /@[\w.]{2,}/g;
// Platform + nama akaun selepasnya (contoh "ig aku ali_99", "add tele: ali", "wasap 012...")
const SOCIAL_RE = /\b(?:ig|insta(?:gram)?|tiktok|tt|telegram|tele|tg|wa|whatsapp|wasap|wassap|fb|facebook|discord|dc|snap(?:chat)?|twitter|x\.com|line|wechat|youtube|yt)\b(?:\s*(?:aku|saya|gw|gue|me|my|i?d|:|-|=))*\s*[\w.@-]*/gi;
// Nombor telefon: 7+ digit walaupun dipisah ruang, sengkang, titik atau kurungan
const PHONE_RE = /(?:\+?\d[\s\-.()]*){7,}/g;

/**
 * Tapis satu mesej. Pulangkan teks bersih, atau `empty: true` jika tiada apa yang tinggal.
 * `flags` untuk log/moderasi.
 */
export function filterChat(input, maxLen = 80) {
  const flags = new Set();
  let text = String(input ?? "").normalize("NFKC").replace(INVISIBLE, "").replace(/\s+/g, " ").trim();
  text = text.slice(0, maxLen);
  text = text.replace(URL_RE, () => { flags.add("link"); return MASK; });
  // Telefon dahulu: jika tidak, penapis media sosial boleh "makan" separuh nombor dan baki digit terlepas.
  text = text.replace(PHONE_RE, (m) => { flags.add("phone"); return m.trim() ? `${MASK} ` : m; }).trim();
  text = text.replace(SOCIAL_RE, (m) => { flags.add("social"); return m.trim() ? MASK : m; });
  text = text.replace(HANDLE_RE, () => { flags.add("social"); return MASK; });
  // Perkataan dipisah titik/ruang huruf demi huruf: "b a b i", "b.a.b.i"
  text = text.replace(/\b(?:[a-z0-9@$!](?:[\s.\-_*]+|$)){3,}/gi, (m) => (isBad(m) ? (flags.add("profanity"), `${MASK} `) : m)).trim();
  text = text.split(" ").map((tok) => (isBad(tok) ? (flags.add("profanity"), MASK) : tok)).join(" ");
  text = text.replace(/(?:\*{3}\s*){2,}/g, `${MASK} `).trim();
  return { text, flags: [...flags], empty: !text.replace(/\*/g, "").trim() };
}

/** Had kadar: maksimum `perMinute` mesej dalam 60 s dan jarak minimum `minGapMs`. Mengubah `times`. */
export function allowChat(times, now, perMinute = 20, minGapMs = 600) {
  while (times.length && now - times[0] >= 60_000) times.shift();
  if (times.length >= perMinute) return "rate";
  if (times.length && now - times[times.length - 1] < minGapMs) return "fast";
  times.push(now);
  return "ok";
}
