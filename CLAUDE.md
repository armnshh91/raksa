# RAKSA — panduan projek untuk Claude

RAKSA ialah game virtual pet gaya digivice/Tamagotchi dalam bentuk PWA, untuk pemain di Malaysia, Indonesia, Singapura dan Brunei.
Tagline: **Tetas. Bela. Lawan.** Bahasa UI: Bahasa Melayu (campur English yang biasa dipakai). Balas pengguna dalam Bahasa Melayu santai.

Reka bentuk penuh: `docs/design.md`. Spesifikasi sprite: `docs/sprites.md`. Baca dulu sebelum buat ciri baru.

## Stack
- Vite + TypeScript, `vite-plugin-pwa`. UI ringan (vanilla TS sekarang; Preact jika perlu komponen).
- Grafik: HTML Canvas, pixel art, **skala integer sahaja**, `imageSmoothingEnabled = false`.
- Simpan setempat: IndexedDB (`idb-keyval`). Backend: Supabase Auth + Postgres (`supabase/schema.sql`), RLS wajib.
- Battle online (fasa 3): satu bilik server bagi setiap kod (Cloudflare Durable Objects atau Colyseus), rantau Singapura.

## Data (sumber kebenaran — jangan hardcode angka dalam kod)
- `src/data/creatures.json` — 75 watak: telur, tahap, kod laluan (`A`/`B`, contoh `ABA`), `parent`, `evolvesTo`, jenis watak, stat `base`, super, sprite.
  `base` = stat pada level terakhir tahap itu (Dewasa = Lv40), sudah termasuk bonus telur dan pengganda tahap.
- `src/data/archetypes.json` — 6 jenis watak dan pasif.
- `src/data/supers.json` — meter super, 10 super, kesan status, faktor jenis watak.
- `src/data/eggs.json` — 5 telur, bonus, roda elemen, bayi setiap telur.
- `src/game/rules.ts` — formula level, EXP, tenaga, damage. Logik game mesti fungsi tulen yang boleh diuji tanpa UI.

## Peraturan game yang TIDAK boleh dilanggar
- **Tiada bentuk buruk/gagal.** Setiap evolve (Lv6, Lv20, Lv26) pemain pilih A (laluan Serang) atau B (laluan Tahan); semua bentuk sama kuat.
- Kurang jaga = EXP lambat sahaja (care mistake: −10% EXP selama 24 jam, paling rendah 50%). **Pet tidak mati.** Sakit = EXP berhenti sampai diberi ubat.
- Offline catch-up: kira dari `lastSeen` dengan `step(state, dt)` yang sama untuk live dan catch-up. Server boleh betulkan jam peranti.
- EXP tidak dijual. Hanya kostum dijual (harga tetap, **tiada gacha/loot box**).
- Kostum = lapisan aksesori pada slot (kepala, muka, leher, badan, latar, kesan), bukan lukisan baru setiap watak.
- Barang bernilai (wallet, inventory, trade) hanya diubah di server. Trade: kunci 7 hari, akaun ≥3 hari + email disahkan, had 10/hari, amaran bayaran luar app.
- Chat: report/block, penapis carutan BM/BI/English, tapis nombor telefon & link, had 20 mesej/minit, umur ≥13.
- Battle kawan: gaya fighting side-view, maks 2v2, **masuk bilik dengan kod sahaja (tiada matchmaking)**, kod luput 15 minit, pilihan "Stat disamakan".

## Imbangan
Angka dalam `supers.json`, `archetypes.json` dan stat sudah ditala dengan simulasi (`tools/sim/sim4.py`, Python).
Sebelum ubah mana-mana angka battle, jalankan `npm run sim` dan pastikan kadar menang setiap Dewasa kekal dalam 42–57%.

## Sprite
- Saiz: Bayi & Kecil 16×16, Remaja 20×20, Dewasa 24×24, telur 16×16, kesan super 16×16 (jalur 4 frame), ikon status 12×12.
- Setiap watak ada `-depan.png` (pandang skrin: menu, rumah, evolve) dan `-kanan.png` (side-scroll bandar & battle).
  **Tiada `-kiri.png`**: flip mendatar dalam kod (`ctx.scale(-1,1)`).
- Gaya: outline gelap 1px, highlight kiri-atas, bayang kanan-bawah. Elakkan rupa yang mirip Digimon, Pokémon, BoBoiBoy atau watak terkenal lain; elakkan nama "-mon"/"Digi-".

## Jenama
Logo & ikon dalam `public/brand/`. Warna: Leafy #5BBF5A, Splash #6EC1F0, Ember #FF8A3D, Zap #FFD84A, Moonlit #9A7BD8, garisan #1E1B16, latar #FAF7F0.
Font: Press Start 2P (tajuk), Inter (teks). Kad: border 2px + bayang keras 4px.
