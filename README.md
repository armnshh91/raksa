# RAKSA — Tetas. Bela. Lawan.

Starter kit untuk game virtual pet PWA RAKSA.

## Mula
```bash
npm install
npm run dev
```
Buka alamat yang dipaparkan. Demo: 5 telur, dan Kumbattle berjalan kiri-kanan (kiri = flip) serta berhenti pandang skrin.

## Supabase
1. Cipta projek di supabase.com (rantau Singapura).
2. SQL Editor → tampal `supabase/schema.sql` → Run.
3. Salin `.env.example` ke `.env.local` dan isi URL serta anon key.

## Simulasi imbangan
```bash
npm run sim   # perlu Python 3
```

## Guna dengan Claude Code (VS Code)
Buka folder ini dalam VS Code. Claude akan baca `CLAUDE.md` secara automatik.
Contoh arahan pertama:
- "Buat skrin pilih telur guna data dalam src/data/eggs.json"
- "Tulis fungsi step(state, dt) untuk lapar, tenaga dan catch-up offline ikut docs/design.md"
- "Sambungkan Supabase Auth: register, login, pilih nama pemain"

## Struktur
```
public/sprites   sprite watak 1x (depan, kanan) dan telur
public/fx        kesan super & ikon status
public/brand     logo dan ikon app
src/data         creatures, archetypes, supers, eggs (JSON)
src/game         rules.ts (formula)
supabase         schema.sql
tools/sim        simulasi battle (Python)
docs             design.md, sprites.md
```
