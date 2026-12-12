# Publish RAKSA untuk testing (percuma)

Sasaran: 4–5 orang kawan main melalui satu link. Kos: RM0.

```
Telefon/PC ──https──▶ Render (Node: game + API + bandar/PvP)  ──TLS──▶  MySQL percuma (Aiven / TiDB)
```

## 0. Apa yang kau perlukan
- Akaun **GitHub** (simpan kod), **Render** (jalankan server), dan satu MySQL percuma: **Aiven** atau **TiDB Cloud Serverless**.
- Semua daftar guna email biasa. Jangan letak kata laluan dalam kod: semua rahsia masuk di dashboard Render.

## 1. Naikkan kod ke GitHub
Repo local dah ada commit pertama. Di GitHub, cipta repo baru **Private** (contoh `raksa`), kosong, kemudian:
```bash
git remote add origin https://github.com/<username-kau>/raksa.git
git push -u origin main
```
`server/.env` (admin local) dan `node_modules`/`dist` tak masuk git (`.gitignore`).

## 2. MySQL percuma
**Pilihan A: Aiven.** Create service → MySQL → plan Free. Bila siap, ambil *Service URI* (bentuk `mysql://avnadmin:...@...:port/defaultdb?ssl-mode=REQUIRED`) dan muat turun **CA certificate**.

**Pilihan B: TiDB Cloud Serverless.** Create cluster (rantau Singapura jika ada) → Connect → pilih *General*, jana kata laluan. Port biasanya `4000`. TLS wajib; sijil CA sistem biasanya cukup (DB_CA boleh kosong).

Jadual dicipta automatik bila server mula (`server/schema.sql`). Jika penyedia tak benarkan cipta database baru, guna nama database dalam URL (contoh `defaultdb`): server akan teruskan.

## 3. Render
1. Render → **New → Blueprint** → sambung GitHub → pilih repo `raksa`. Render baca `render.yaml`.
2. Isi env yang diminta:
   | Key | Nilai |
   |---|---|
   | `DATABASE_URL` | URI dari langkah 2, contoh `mysql://user:pass@host:port/defaultdb` (buang `?ssl-mode=...`) |
   | `DB_CA` | Isi penuh fail CA (`-----BEGIN CERTIFICATE-----` …). Aiven: wajib. TiDB: biar kosong dulu |
   | `ADMIN_EMAIL` | Email admin kau |
   | `ADMIN_PASSWORD` | Kata laluan admin, **min 10 aksara**, jangan guna semula kata laluan lain |
3. Deploy. Log patut tunjuk `[raksa] production ... (TLS) · daftar: approval` dan `[admin] akaun admin dicipta`.
4. Link game: `https://raksa-xxxx.onrender.com`.

Tukar kata laluan admin: ubah `ADMIN_PASSWORD` di Render → redeploy (sesi admin lama dibuang).

## 4. Cara testing dengan kawan
1. Kawan buka link → **Register** (username, email, kata laluan) → nampak "Account created! An admin will approve…".
2. Kau log masuk dengan akaun admin → panel admin → tab **Pending** → **Approve**.
3. Kawan log masuk → pilih telur → beri nama pet (kekal) → main.
4. Pasang sebagai app: Chrome Android "Install app" / iPhone Safari → Share → *Add to Home Screen*.
5. PvP: masuk **Town** → butang **PvP** → *Create room* → beri kod 4 digit (atau tekan pet kawan → *Challenge to PvP* untuk bisik kod) → kawan masukkan kod → 3-2-1 → lawan.

Panel admin: luluskan/tolak pendaftaran, set semula kata laluan pemain (beritahu dia sendiri), gantung/padam, semak report chat bandar, tutup pendaftaran atau chat bandar.

## Had pelan percuma (penting)
- **Render free tidur** selepas ~15 minit tiada orang. Pemain pertama tunggu ~1 minit untuk ia bangun. Battle/bandar yang sedang berjalan tak terjejas selagi ada orang.
- Satu server sahaja (bilik bandar & PvP dalam memori): deploy semula = semua orang terputus sekejap dan bilik PvP hilang. Akaun & pet selamat dalam MySQL.
- Tiada email sebenar: pengesahan diganti kelulusan admin (`SIGNUP_MODE=approval`).

## Jalankan local (Laragon)
```bash
npm install
npm run server   # API + bandar di :8787 (baca server/.env: ADMIN_EMAIL/ADMIN_PASSWORD)
npm run dev      # game di :5173, /api di-proxy ke :8787
```
Uji mod production local: `npm run build && NODE_ENV=production node --env-file=server/.env server/index.mjs` → http://localhost:8787
