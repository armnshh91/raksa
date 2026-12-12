# RAKSA — kajian game virtual pet PWA

Dec 11, 2026 · @armnshhhhh

## Ringkasan

Game ni boleh dibuat sebagai PWA dengan backend ringan (Supabase) untuk akaun dan sync save. Logik masa dikira dari timestamp bila app dibuka semula, jadi game tetap boleh dimainkan offline selepas login. Di iPhone, notifikasi "pet lapar" hanya berfungsi selepas user tambah app ke Home Screen.

Konsep: pemain register akaun, kemudian pilih satu daripada 5 telur. Telur menetas dan pet melalui 4 tahap (Bayi → Kecil → Remaja → Dewasa). Pada setiap evolve, pemain pilih satu daripada dua bentuk yang sama kuat, jadi setiap telur ada 8 bentuk dewasa untuk dikumpul. Tiada bentuk gagal: pemain yang kurang menjaga cuma lambat naik level.

Kenapa PWA: satu codebase untuk Android, iPhone dan desktop. Tak perlu lalu App Store review, update boleh dihantar serta-merta, dan app boleh dimainkan offline.

## Mekanik game asal

Digimon V-Pet Ver.1 (Bandai, Jun 1997) menentukan evolution dengan pembilang tersembunyi yang di-reset setiap kali pet evolve. Jadi hanya cara jaga dalam bentuk semasa yang dikira, bukan sejarah penuh.

| Pembilang | Apa yang menambahnya | Kesan pada evolution |
| --- | --- | --- |
| Care mistakes | Tak respon "call" bila hati lapar atau kuat habis, tak tutup lampu bila tidur | Faktor utama: 0–3 biasanya ke laluan baik, 4+ ke laluan lemah |
| Training | Setiap sesi training, berjaya atau gagal | Banyak training = bentuk kuat (contoh Agumon 0–3 mistakes + 32+ training) |
| Overfeed | Bagi makan bila perut dah penuh | Mengubah cabang dalam laluan lemah |
| Sleep disturbances | Ganggu pet semasa tidur | Membezakan cabang dalam laluan lemah |
| Battle (menang/kalah) | Bertarung dengan pet lain | Syarat naik ke tahap Perfect/Ultimate |

**Bentuk "gagal".** Kalau pet tak memenuhi syarat mana-mana cabang lain, ia jatuh ke bentuk default, iaitu Numemon dalam Ver.1. Dalam sesetengah versi, bentuk gagal ini masih boleh naik ke Perfect jika syarat lain dipenuhi. Ini memberi pemain peluang untuk menebus kesilapan.

**Tamagotchi pula** menggunakan meter lapar dan gembira (dalam bentuk hati), meter disiplin, berat badan, sakit dan najis. Snek menambah gembira tetapi juga menambah berat. Ada versi yang memberi bentuk khas jika pemain overfeed 3 kali, contohnya Osumotchi.

**Pengajaran untuk game kita:**

- Hadkan kepada 4–5 pembilang. Lebih dari tu, pemain tak faham kenapa pet jadi macam tu.
- Reset pembilang setiap evolve supaya pemain boleh baiki kesilapan di tahap seterusnya.
- Sentiasa ada bentuk default untuk setiap tahap, supaya pet tak pernah "tersangkut".
- Berbeza dengan Digimon asal, RAKSA tiada bentuk gagal: pemain pilih cabang sendiri, dan jagaan hanya menentukan laju naik level.

Sumber: [With the Will – V-Pet Ver.1 evo chart](https://lcd.withthewill.net/VpetEvo1), [Wikimon – Digital Monster Ver.1](https://wikimon.net/Digital_Monster_Ver._1), [Wikimon – Ver.20th](https://www.wikimon.net/Digital_Monster_Ver.20th), [Humulos DMC](https://humulos.com/digimon/dmc), [Tamagotchi Wiki – Care](https://tamagotchi.fandom.com/wiki/Care)

## Rekaan sistem evolution

Setiap telur ada pokok evolution bercabang dua. Pada setiap evolve, pemain pilih sendiri cabang A atau B, dan kedua-duanya sama kuat. Jadi satu telur ada 15 makhluk (1 bayi, 2 kecil, 4 remaja, 8 dewasa), dan 5 telur ada 75 makhluk. Kod laluan seperti ABA menunjukkan pilihan pada setiap evolve. Matlamat pemain ialah mengumpul kesemua 8 bentuk dewasa bagi setiap telur.

&#91;embedded content: pokok evolution contoh · 5 tahap, 3 laluan\]

Tiada bentuk gagal. Jagaan hanya menentukan berapa laju pet naik level: pemain yang cuai tetap dapat bentuk yang sama, cuma lebih lambat. Kod laluan dipaparkan di skrin "Ensiklopedia" supaya pemain nampak cabang mana yang belum dicuba.

**Bila pemain pilih:**

| Evolve | Bila | Pilihan |
| --- | --- | --- |
| Bayi → Kecil | Capai Lv6 | A (laluan Serang) atau B (laluan Tahan) |
| Kecil → Remaja | Capai Lv20 | A atau B lagi. Jenis Remaja: AA Penyerang, AB Seimbang, BA Pejuang, BB Kebal |
| Remaja → Dewasa | Capai Lv35 | A atau B lagi. 8 bentuk dewasa; jenisnya berbeza ikut telur (lihat tab Stat watak) |

Sebelum memilih, game tunjuk siluet dan jenis kedua-dua bentuk, supaya pemain tahu apa yang dipilih.

**Peraturan lain:**

1. Pemain boleh tangguhkan evolve. Pet kekal di level terakhir tahapnya sampai pemain pilih.
2. Care mistakes tidak menentukan bentuk. Setiap care mistake kurangkan EXP 10% selama 24 jam, paling rendah 50%.
3. Overfeed dan ganggu tidur menambah berat dan risiko sakit.
4. Pet yang sakit tidak dapat EXP sehingga diberi ubat. Pet tidak pernah mati.
5. Bentuk dewasa terus naik level hingga Lv50. Pemain boleh tetaskan telur baru bila-bila masa untuk cuba laluan lain.
6. Setiap bentuk dewasa yang pernah dicapai disimpan dalam Ensiklopedia akaun pemain.
7. Battle untuk MVP ialah lawan CPU. Battle dengan kawan (gaya Street Fighter, melalui kod bilik) datang di fasa 3, dikira di server.

**Format syarat dalam JSON (contoh):**

```json
{
  "egg": "ember",
  "evolveAt": { "kecil": 6, "remaja": 13, "dewasa": 26 },
  "forms": {
    "": "sparkcik",
    "A": "flamebara", "B": "asapuff",
    "AA": "kadalfire", "AB": "biawakburn", "BA": "sootkadal", "BB": "cicaksmog",
    "AAA": "infernaga", "AAB": "nagabara", "ABA": "lavawak", "ABB": "biawarang",
    "BAA": "arangster", "BAB": "ashkadal", "BBA": "chimnecak", "BBB": "abuboo"
  }
}
```

Bentuk seterusnya ialah `forms[kodLaluan + pilihan]`, dengan pilihan "A" atau "B". Tak perlu kod khas untuk setiap makhluk.

## Level, EXP dan latihan

Pet naik level dengan EXP daripada training, battle dan penjagaan yang baik. Bila capai level tertentu, pet sedia untuk evolve, dan pemain pilih satu daripada dua bentuk baru. Tenaga mengehadkan berapa banyak training dan battle sehari, jadi pemain yang rajin naik lebih cepat tetapi tak boleh habiskan semuanya dalam sehari.

**Level dan tahap:**

| Tahap | Level | Evolve bila capai | Masa anggaran (pemain aktif) | Masa anggaran (pemain santai) |
| --- | --- | --- | --- | --- |
| Bayi | 1–5 | Lv6 (pilih A atau B) | Kurang 1 jam | Hari pertama |
| Kecil | 6–19 | Lv20 (pilih A atau B), minimum 1 hari sebagai Kecil | Kira-kira 2–3 hari | Kira-kira 6–7 hari |
| Remaja | 20–34 | Lv35 (pilih A atau B), minimum 3 hari sebagai Remaja | Kira-kira 12 hari | Kira-kira 4 minggu |
| Dewasa | 35–50 | – (level maksimum 50) | Kira-kira 3–4 minggu | Kira-kira 2 bulan |

**Formula EXP ke level seterusnya:** 5 × level (Bayi, Lv1–5), 15 × level (Kecil, Lv6–19), 30 × level (Remaja, Lv20–34), 40 × level (Dewasa, Lv35–49). Jumlah: 75, 2 625, 12 150 dan 25 200 EXP. Selain EXP, pet mesti kekal sekurang-kurangnya 1 hari sebagai Kecil dan 3 hari sebagai Remaja sebelum evolve (`EVOLVE_MIN_STAGE_MS`). Anggaran masa di atas guna lebih kurang 1 000 EXP sehari untuk pemain aktif dan 400 EXP untuk pemain santai (tenaga pulih +1 seminit). Pengiraan penuh ada dalam spreadsheet [RAKSA stat dan simulasi battle](https://claude.ai/artifact/3ba9Ybaz3oDs1UdhadZuQ3), helaian Level dan EXP.

**Sumber EXP:**

| Aktiviti | EXP | Tenaga | Nota |
| --- | --- | --- | --- |
| Training (mini-game) | 10–30, ikut skor | −20 | EXP separuh jika pet lapar atau sedih |
| Battle lawan CPU | Menang 40, kalah 15 | −25 | Latihan battle sebelum lawan kawan |
| Battle kawan | Menang 60, kalah 25 | −25 | Had 10 battle berganjaran sehari |
| Makan nasi | 5 | +15 | Isi 1 hati lapar dan tambah berat. Makan bila kenyang = overfeed |
| Snek | 0 | 0 | Isi 1 hati gembira dan tambah berat 2 |
| Sehari tanpa care mistake | Bonus 50 | – | Sekali sehari |
| Tidur dengan lampu ditutup | – | Penuh semula | Lampu dibiarkan = care mistake |
| Bangunkan pet semasa tidur | – | −20 setiap kali, dan tak pulih semasa berjaga dalam waktu tidur | Berjaga 2 jam, kemudian tidur semula. Masa berjaga dalam waktu tidur jadi hutang tidur (maks 4 jam): esok pagi bangun lewat sebanyak itu |

Tenaga maksimum 100 dan pulih 60 setiap jam (+1 setiap minit) semasa pet berjaga; tidur dengan lampu ditutup = penuh semula. EXP tambahan tidak dijual, supaya battle antara kawan kekal adil; yang dijual hanya kostum.

**Jagaan dan EXP:** Setiap care mistake (lambat bagi makan, tak bersihkan najis, lampu tak ditutup) kurangkan EXP 10% selama 24 jam, paling rendah 50%. Jadi pemain yang cuai tetap sampai ke bentuk yang sama, cuma ambil masa lebih lama.

**Level dan stat:** Dalam setiap tahap, stat bermula pada ×0.85 di level pertama tahap itu dan naik sekata ke ×1.00 di level terakhir. Angka dalam tab Stat watak ialah stat pada level terakhir (Dewasa = Lv50). Beza level beri kesan besar dalam battle, jadi pilihan "Stat disamakan" dalam bilik kawan juga samakan semua pet ke level maksimum.

**Pet dewasa tidak mati.** Pemain boleh simpan sehingga 3 pet dewasa dalam Kandang, untuk koleksi dan untuk dibawa ke battle. Telur baru boleh ditetaskan bila-bila masa untuk cuba laluan lain.

## 5 telur

Setiap telur ada element, bonus stat dan cara jaga sendiri. Kelima-lima element membentuk satu bulatan: setiap element kuat lawan satu element lain (damage ×1.1). Semua nama boleh difahami di Malaysia, Indonesia, Singapura dan Brunei.

| Telur | Element | Kuat lawan | Bonus stat | Ciri unik cara jaga | Kesusahan | Bayi |
| --- | --- | --- | --- | --- | --- | --- |
| Telur Leafy | Tumbuhan | Zap | DEF +25% | Lapar perlahan | Mudah (sesuai pemula) | Sproutcuk |
| Telur Splash | Air | Ember | HP +8% | Najis lebih kerap; mesti selalu dibersihkan | Sederhana | Bubbu |
| Telur Ember | Api | Leafy | ATK +8% | Cepat lapar | Sederhana | Sparkcik |
| Telur Zap | Petir | Moonlit | SPD +8% | Gembira cepat turun jika tidak training setiap hari | Susah | Cetarzap |
| Telur Moonlit | Bulan / gelap | Splash | Elak +8% | Tidur waktu siang; battle hanya pada waktu malam | Paling susah (dibuka selepas dapat 1 dewasa) | Twinkip |

**Tahap Kecil dan Remaja:**

| Kod | Leafy | Splash | Ember | Zap | Moonlit |
| --- | --- | --- | --- | --- | --- |
| A | Daunly | Gelembubble | Flamebara | Zapbulu | Mistykabut |
| B | Lumutty | Lumpo | Asapuff | Kapasfluff | Bayangkid |
| AA | Kumbahorn | Penyurf | Kadalfire | Elangbolt | Pelitaglow |
| AB | Kupuleaf | Buntalbomb | Biawakburn | Musangvolt | Moonkucing |
| BA | Shroomdawan | Kerangguard | Sootkadal | Kalongspark | Topengvoid |
| BB | Mosscreep | Siputlow | Cicaksmog | Ayamshock | Gloomgelap |

**Tahap Dewasa (8 setiap telur):**

| Kod | Leafy | Splash | Ember | Zap | Moonlit |
| --- | --- | --- | --- | --- | --- |
| AAA | Kumbattle | Samudrake | Infernaga | Thundawali | Eclipsakti |
| AAB | Kumbawood | Penyushield | Nagabara | Elangstorm | Bluepelita |
| ABA | Kupuqueen | Buntalblast | Lavawak | Harimauvolt | Kucingnova |
| ABB | Ulatchonky | Buntalbloat | Biawarang | Lazymusang | Sleepykucing |
| BAA | Rafflezilla | Kerangtank | Arangster | Kalongzap | Shadowlayang |
| BAB | Toxishroom | Kerangcrack | Ashkadal | Dizzykalong | Topengcrack |
| BBA | Pokokwalk | Siputiron | Chimnecak | Champayam | Bayangknight |
| BBB | Mossmoy | Bakaugard | Abuboo | Thunderayam | Nightloom |

**Beban kerja seni:** 75 sprite makhluk + 5 telur, setiap satu dengan 2 frame idle serta frame makan, gembira dan sakit. Untuk MVP, mula dengan 2 telur (Leafy dan Ember, 30 makhluk). Tambah telur lain sebagai update supaya pemain ada sebab untuk kembali.

**Perkataan yang dielak:** ketam, kelawar, wau dan kabus (Indonesia guna perkataan lain); bela dan budak (lain maksud di Indonesia); Garuda (lambang negara Indonesia); Halilintar, Blaze, Thorn dan Solar (nama element BoBoiBoy); serta akhiran "-mon" dan awalan "Digi-".

## Stat dan battle

Setiap watak dewasa tergolong dalam salah satu daripada 6 jenis. Setiap jenis ada kekuatan, kelemahan dan satu kebolehan khas. Dalam simulasi 5,000 battle bagi setiap pasangan, purata kadar menang setiap jenis ialah 47–52%. Tiada jenis yang menang mutlak, dan pertembungan paling berat sebelah ialah 74%.

| Jenis | HP | ATK | DEF | SPD | Kebolehan khas | Gaya |
| --- | --- | --- | --- | --- | --- | --- |
| Seimbang | 115 | 20 | 20 | 20 | Fokus: crit 15% | Tiada kelemahan jelas |
| Penyerang | 72 | 30 | 12 | 22 | Ganas: crit 30% | HP rendah, damage tinggi |
| Lincah | 74 | 18 | 20 | 30 | Elak: 15% peluang elak serangan | HP rendah, DEF sederhana, paling laju |
| Kebal | 144 | 16 | 32 | 15 | Perisai: tolak 2 damage setiap pukulan | HP dan DEF tinggi, damage rendah |
| Pejuang | 127 | 20 | 18 | 16 | Semangat: ATK ×1.5 bila HP bawah 35% | HP tinggi, damage biasa |
| Penghentam | 98 | 28 | 16 | 15 | Tembus: abaikan 50% DEF lawan | Damage tinggi, perlahan |

Angka di atas ialah stat asas tahap Dewasa. Stat sebenar setiap watak didarab dengan tahap, bonus telur dan gred bentuk.

**Serangan jauh:** Penyerang dan Lincah menembak peluru tenaga (jarak ~80px, kena musuh pertama di tingkat sama, boleh dielak dengan lompat). Mulai tahap Kecil, laluan A juga menembak dari jauh (`"attack": "range"` dalam `creatures.json`); laluan B kekal melee. Damage peluru dalam arena ditala ikut tahap (`rangedDamageByStage` dalam `arena.json`: Kecil 1.0, Remaja 1.1, Dewasa 1.3) supaya jauh lawan melee menang 45–55% dalam simulasi `STAGE=Kecil npx vite-node tools/sim/arena-kids.ts`.

**Siapa kalahkan siapa (kadar menang baris lawan lajur):**

|  | Seimbang | Penyerang | Lincah | Kebal | Pejuang | Penghentam |
| --- | --- | --- | --- | --- | --- | --- |
| Seimbang | – | 51% | 51% | 43% | 53% | 56% |
| Penyerang | 49% | – | 47% | 59% | 46% | 54% |
| Lincah | 49% | 52% | – | 41% | 51% | 59% |
| Kebal | 57% | 41% | 59% | – | 54% | 26% |
| Pejuang | 47% | 54% | 49% | 47% | – | 63% |
| Penghentam | 44% | 48% | 42% | 74% | 37% | – |

Kitaran utama: Penghentam pecahkan Kebal, Kebal tahan Lincah, Lincah dan Pejuang tewaskan Penghentam. Pemain ada sebab untuk bela lebih dari satu jenis.

**Formula damage:**

```latex
\text{Damage} = \text{ATK} \times \frac{50}{50 + \text{DEF}} \times \text{rawak}(0.85,\ 1.15) \times \text{element} \times \text{crit} - \text{perisai}
```

- Damage minimum 1. Crit asas 10%, damage ×1.5.
- Giliran: setiap watak ada meter yang diisi ikut SPD. Bila meter penuh (100), watak menyerang. Watak yang lebih laju menyerang lebih kerap.
- Element: penyerang dapat damage ×1.1 jika element dia kuat lawan element musuh.
- Had masa: selepas 80 serangan, watak dengan baki HP (dalam %) lebih tinggi menang.

**Pendarab stat:**

| Faktor | Nilai |
| --- | --- |
| Tahap | Bayi ×0.30 · Kecil ×0.50 · Remaja ×0.75 · Dewasa ×1.00 |
| Level dalam tahap | ×0.85 pada level pertama tahap, naik sekata ke ×1.00 pada level terakhir |
| Bonus telur | Leafy DEF +25% · Splash HP +8% · Ember ATK +8% · Zap SPD +8% · Moonlit elak +8% |

**Liga simulasi 40 bentuk dewasa** (setiap pasangan 300 battle, termasuk kesan element):

| Kumpulan | Kadar menang |
| --- | --- |
| Semua 40 bentuk dewasa | 43–58%, purata 50% |
| Purata setiap telur | 49–52% |
| Purata setiap jenis | 49–55% |
| Laluan AAA dan BBB | Kedua-duanya purata 49% |

Tiada telur atau laluan yang lebih kuat daripada yang lain. Pilihan pemain hanya menentukan gaya main.

**Nota untuk tala semula:**

- Battle ini sensitif. Tambah +5% pada semua stat sudah cukup untuk menang kira-kira 90% dalam pertembungan cermin. Ubah stat 1–2 mata sahaja setiap kali.
- Jenis Seimbang menang sedikit lebih kerap (purata 55%). Jika playtest mengesahkannya, turunkan crit Fokus dari 15% ke 12%.
- Tiada carian lawan rawak. Battle hanya antara kawan melalui kod bilik, dan host boleh hidupkan "Stat disamakan" supaya pet level tinggi tak membuli pet level rendah.

Stat penuh untuk kesemua 75 watak: Stat watak

## Battle kawan gaya Street Fighter

Battle antara kawan dimainkan gaya Street Fighter: pandangan sisi, bar HP di atas, jam 60 saat, dan setiap pemain kawal pet sendiri secara langsung. Maksimum 2 lawan 2. Tiada carian lawan rawak: pemain masuk bilik dengan kod yang dikongsi, sebab sasaran awal ialah main sesama kawan.

**Mod:**

| Mod | Pemain | Peraturan |
| --- | --- | --- |
| 1 lawan 1 | 2 | Terbaik 3 pusingan |
| 2 lawan 2 | 4, dalam 2 pasukan | Setiap pemain kawal 1 pet. Pasukan kalah bila kedua-dua pet KO |
| Lawan CPU | 1 | Untuk latihan dan EXP; boleh main offline |

**Masuk bilik dengan kod:**

1. Host tekan "Cipta bilik" dan pilih mod: 1v1 atau 2v2.
2. Game jana kod 6 aksara (contoh HT-7K2Q) dan butang "Kongsi" ke WhatsApp atau Telegram, dengan pautan terus ke bilik.
3. Kawan masukkan kod atau tekan pautan, kemudian pilih pet dan pasukan.
4. Semua tekan "Sedia", dan host mulakan battle.
5. Kod luput selepas 15 minit, atau bila battle bermula. Bilik penuh pada 2 atau 4 pemain.
6. Host boleh keluarkan pemain, dan boleh hidupkan "Stat disamakan" supaya pet level tinggi tak membuli pet level rendah.

**Kawalan skrin sentuh:**

| Butang | Fungsi | Stat yang terlibat |
| --- | --- | --- |
| ◀ ▶ | Gerak ke kiri dan kanan | SPD (laju gerak) |
| Serang | Pukulan biasa. Tekan berturut-turut untuk kombo 3 pukulan | ATK, dan SPD (laju pukulan) |
| Tahan | Block: damage jadi 20% sahaja. Tahan terlalu lama, meter block pecah dan pet terpinga-pinga 1 saat | DEF |
| Super | Menyala bila meter Super penuh. Lepaskan Super watak itu, dengan kesan status pada lawan | Kebolehan Super (lihat bawah) |

**Kebolehan pasif setiap jenis** (sentiasa aktif, tiada butang):

| Jenis | Kebolehan pasif |
| --- | --- |
| Seimbang | Fokus: crit 15% |
| Penyerang | Ganas: crit 30% |
| Lincah | Elak: 15% peluang elak pukulan biasa |
| Kebal | Perisai: tolak 2 damage setiap pukulan |
| Pejuang | Semangat: ATK ×1.5 bila HP bawah 35% |
| Penghentam | Tembus: abaikan 50% DEF lawan |

**Meter Super:** Setiap kali pukulan biasa kena lawan, meter naik 1 mata. Setiap kali pet sendiri kena pukul, meter naik ½ mata, supaya jenis yang perlahan tidak ketinggalan. Bila meter capai 5, butang Super menyala dan pemain boleh lepaskan 1 Super. Selepas itu meter kosong semula.

**10 Super** (setiap element ada 2; Super dibuka di tahap Dewasa):

| Super | Element | Damage | Kesan pada lawan | Watak |
| --- | --- | --- | --- | --- |
| Spora Berbisa (Racun) | Leafy | ×1.74 | Hilang 3% HP setiap saat selama 5 saat | Kupuqueen, Ulatchonky, Toxishroom |
| Cengkam Akar (Akar) | Leafy | ×1.38 | SPD −40% selama 2 saat | Kumbattle, Kumbawood, Rafflezilla, Pokokwalk, Mossmoy |
| Gelombang Besar (Ombak) | Splash | ×1.65 | Tertolak jauh, meter gerak lawan berkurang | Samudrake, Buntalblast, Kerangcrack, Bakaugard |
| Hujan Lebat (Basah) | Splash | ×2.00 | DEF −20% selama 4 saat | Penyushield, Buntalbloat, Kerangtank, Siputiron |
| Semburan Bara (Terbakar) | Ember | ×1.52 | Hilang 2% HP setiap saat dan ATK −10%, selama 4 saat | Infernaga, Nagabara, Lavawak, Arangster |
| Kepulan Asap (Asap) | Ember | ×1.48 | 25% pukulan lawan tersasar selama 3 saat | Biawarang, Ashkadal, Chimnecak, Abuboo |
| Panahan Petir (Kaku) | Zap | ×1.39 | Kaku kira-kira 0.5 saat | Thundawali, Elangstorm, Harimauvolt, Thunderayam |
| Medan Elektrik (Cas) | Zap | ×1.85 | Setiap kali lawan menyerang, dia hilang 2% HP, selama 4 saat | Lazymusang, Kalongzap, Dizzykalong, Champayam |
| Gerhana (Silau) | Moonlit | ×1.60 | Skrin lawan gelap, 30% pukulannya tersasar selama 3 saat | Eclipsakti, Bluepelita, Topengcrack, Nightloom |
| Langkah Bayang (Bayang) | Moonlit | ×1.09, pasti crit | Pet sendiri ghaib 0.5 saat dan muncul di belakang lawan | Kucingnova, Sleepykucing, Shadowlayang, Bayangknight |

Damage Super = damage pukulan biasa × pendarab di atas × pendarab jenis: Lincah ×1.19, Penghentam ×1.09, Seimbang ×0.97, Penyerang ×0.96, Pejuang ×0.96, Kebal ×0.87. Pendarab jenis ini mengimbangi jenis yang lebih kerap atau lebih jarang mengisi meter.

**Peraturan kesan status:**

- Lepas kesan status tamat, lawan kebal daripada kesan yang sama selama 3 saat. Tiada kaku berulang-ulang.
- Jenis Kebal: tempoh semua kesan status separuh sahaja.
- Kesan yang sama tidak bertindan; kena lagi cuma set semula tempohnya.

**Rupa kesan di skrin:** Setiap Super ada 3 bahagian dalam piksel 16×16, ikut warna element: persediaan (2 frame, pet bersinar), serangan (4 frame: buih spora, akar, ombak, titis hujan, bara, asap, panah petir, medan elektrik, gerhana, bayang) dan kesan kena. Lawan yang kena berkelip warna kesan, ikon kesan dengan jam undur muncul di sebelah bar HP, dan partikel kecil keluar dari badannya selagi kesan aktif (contoh buih ungu untuk Racun, api kecil untuk Terbakar).

**Keseimbangan dengan Super:** Dalam liga simulasi 40 bentuk dewasa (300 battle setiap pasangan), semua menang 42–57%, purata 50%. Setiap Super, setiap jenis dan setiap telur purata 50%. Rafflezilla asalnya diberi Racun tetapi jadi terlalu liat (64%), jadi Supernya ditukar kepada Akar.

**Gerak yang dibuka ikut tahap:**

| Tahap | Gerak yang ada |
| --- | --- |
| Bayi dan Kecil | Gerak dan Serang sahaja (battle hanya untuk latihan) |
| Remaja | + Tahan, dan Super asas (damage ×1.5 tanpa kesan status) |
| Dewasa | Super penuh watak itu, dengan kesan status |

**Peraturan battle:**

- Damage guna formula yang sama dengan bahagian Stat dan battle, termasuk element ×1.1.
- Setiap pusingan 60 saat. Bila masa tamat, pet dengan baki HP (dalam %) lebih tinggi menang.
- Dalam 2v2, serangan kena lawan terdekat, dan pet tak boleh cederakan rakan sepasukan.
- Battle kawan beri sedikit Syiling, dengan had harian (contoh 10 battle berganjaran) supaya kawan tak farming sesama sendiri.

**Rangkaian (netcode):** Satu server kecil bagi setiap bilik, contohnya Cloudflare Durable Objects atau Colyseus. Server jalankan logik battle 20 kali sesaat. Telefon hantar butang yang ditekan, dan server hantar balik kedudukan serta HP. Telefon teka pergerakan pet sendiri supaya rasa responsif. Letak server dekat Singapura supaya pemain di keempat-empat negara dapat lag yang rendah. Kerana server yang kira, pemain tak boleh tipu damage.

**Keseimbangan:** Simulasi dalam bahagian Stat dan battle menguji battle automatik. Bila pemain kawal sendiri, kemahiran juga menentukan menang. Stat dan kebolehan masih jadi asas, tapi perlu playtest dengan kawan sebenar dan tala semula. Mula dengan 1v1; 2v2 empat pemain lebih berat dari segi rangkaian dan boleh datang kemudian dalam fasa yang sama.

### Kejar-kejar (tag)
- Bilik kod yang sama dengan PvP (mod `tag`), 2–4 pemain; tuan rumah tekan **Mula** bila ≥2 pemain. Ada juga latihan lawan 3 CPU.
- Seorang dipilih rawak jadi **IT** (tanda merah atas kepala, beku 2 s pada mula). IT sentuh pemain lain (tingkat sama) = tanda berpindah; yang baru kena beku 1.5 s (tiada tag balik serta-merta). IT lari 12% lebih laju.
- 60 saat. Siapa pegang tanda bila masa tamat = kalah. Keluar awal = kalah; yang lain teruskan.
- Kos 10 tenaga; **semua pemain dapat EXP sama** (10, ikut pengganda jaga) — menang atau kalah. Angka dalam `arena.json` → `tag` dan `rules.ts` → `EXP_SOURCES.tag`.
- Enjin tulen `src/game/tag.ts` (fizik & papan arena), server `server/pvp.mjs`.

## Had teknikal PWA

Masalah terbesar ialah PWA tak boleh jalankan kod bila app ditutup. Jadi pet tak boleh "hidup" di latar belakang, dan masa mesti dikira semula setiap kali app dibuka.

| Isu | Keadaan sekarang | Penyelesaian dalam game |
| --- | --- | --- |
| Kod di latar belakang | Safari iOS tiada Background Sync, Periodic Sync atau Background Fetch | Simpan `lastSeen` timestamp. Bila dibuka, simulasikan semua tick yang terlepas sekaligus |
| Push notification | Berfungsi di Android, desktop dan iOS 16.4+. Di iOS, hanya untuk app yang ditambah ke Home Screen, dan permission mesti diminta selepas user tekan butang | Server kecil + Web Push (VAPID). Tunjuk skrin "Install app" dulu di iPhone |
| Gambar/butang dalam notifikasi | Safari tak sokong gambar atau action button | Notifikasi teks sahaja: "Agumon lapar!" |
| Storage dipadam | Safari padam storage selepas 7 hari tak digunakan untuk laman web biasa. App di Home Screen dikecualikan | Galakkan install. Panggil `navigator.storage.persist()`. Save juga di-sync ke akaun |
| Storage berasingan | PWA di Home Screen iOS ada storage sendiri, tak dikongsi dengan tab Safari | Save dalam tab Safari tak ikut ke app yang di-install. Beritahu pemain awal-awal |
| Tipu jam peranti | Pemain boleh ubah jam telefon untuk percepatkan masa | Server semak masa setiap kali sync dan tolak lompatan masa yang tak munasabah (lihat Akaun dan login) |

**Cara kira masa offline.** Pada setiap tick (contohnya 1 minit permainan), jalankan fungsi `step(state)` yang tulen. Bila app dibuka, kira `elapsed = now - lastSeen`, kemudian ulang `step` untuk setiap tick yang terlepas. Hadkan maksimum (contoh 7 hari) supaya tak beku. Logik yang sama digunakan untuk main secara live dan untuk "catch-up", jadi tiada bug dua versi.

**Care mistake semasa offline.** Bila lapar mencecah 0 semasa offline, mulakan pembilang 10–15 minit. Kalau masa itu berlalu tanpa respon, kira satu care mistake. Waktu tidur pet (contoh 9 malam hingga 7 pagi) ditolak supaya pemain tak dihukum bila tidur.

Sumber: [MobiLoud – PWA push notifications](https://www.mobiloud.com/blog/pwa-push-notifications), [MobiLoud – PWA di iOS](https://www.mobiloud.com/blog/progressive-web-apps-ios), [Monterail – PWA untuk iOS](https://www.monterail.com/blog/pwa-for-apple-ios), [web.dev – Storage for the web](https://web.dev/storage-for-the-web/), [MDN – Storage quotas and eviction](https://developer.mozilla.org/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria)

## Akaun dan login

Pemain wajib register sebelum main, menggunakan Supabase Auth. Game tetap boleh dimainkan offline selepas login, dan save di-sync ke cloud setiap kali ada internet. Akaun juga menyelesaikan 3 masalah sekaligus: save tak hilang bila tukar telefon, server boleh semak masa sebenar, dan battle/kawan di fasa 3 sudah ada identiti.

**Aliran pemain:**

1. Buka app → skrin Register / Login (email + kata laluan, atau Google).
2. Pilih nama pemain (unik, untuk battle dan senarai kawan).
3. Pilih telur pertama.
4. Main. State disimpan dalam IndexedDB dan di-push ke server setiap beberapa minit atau bila app ditutup.
5. Login di telefon lain → tarik save dari server.

**Pangkalan data (Postgres dalam Supabase):**

| Jadual | Isi | Nota |
| --- | --- | --- |
| `profiles` | id (sama dengan id auth), nama pemain, tarikh daftar | Nama pemain unik |
| `pets` | id, pemilik, telur, kod laluan, state JSON, `server_updated_at` | Satu pet aktif bagi setiap pemain untuk MVP |
| `dex` | pemilik, id makhluk, tarikh pertama dicapai | Ensiklopedia: 75 slot |
| `push_subscriptions` | pemilik, endpoint Web Push | Untuk notifikasi fasa 2 |

Hidupkan Row Level Security supaya setiap pemain hanya boleh baca dan tulis data sendiri.

**Kos:** Pelan percuma Supabase merangkumi 50,000 pengguna aktif sebulan dan pangkalan data 500 MB, cukup untuk beta. Projek percuma akan di-pause selepas seminggu tiada aktiviti. Pelan Pro bermula $25 sebulan, dengan 100,000 pengguna aktif. ([Harga Supabase](https://supabase.com/pricing))

**Anti-tipu jam:** Setiap kali sync, server bandingkan masa yang dilaporkan peranti dengan masa server. Jika jam peranti melompat ke hadapan secara tak munasabah, gunakan masa server.

**Undang-undang data peribadi (Malaysia):** Simpan data sesedikit mungkin (email dan nama pemain sahaja), dan sediakan notis privasi serta butang "padam akaun". Pindaan PDPA 2024 mewajibkan pemberitahuan kepada Pesuruhjaya jika berlaku kebocoran data, dan memberi pengguna hak mudah alih data (export save). Ini bukan nasihat undang-undang; dapatkan semakan peguam sebelum lancar, terutamanya jika sasaran pemain ialah kanak-kanak. ([Baker McKenzie](https://insightplus.bakermckenzie.com/bm/data-technology/malaysia-personal-data-protection-amendment-act-2024-to-come-into-force), [FPF](https://fpf.org/blog/malaysia-charts-its-digital-course-a-guide-to-the-new-frameworks-for-data-protection-and-ai-ethics/))

**Pilihan:** Wajib register menambah halangan untuk pemain baru. Alternatifnya ialah mod tetamu yang boleh disambung ke akaun kemudian (Supabase menyokong anonymous sign-in). Rekaan ini ikut permintaan asal, iaitu wajib register.

## Kostum, trade dan chat

Kostum dijual dalam game dan boleh dihantar antara pemain. Pemain boleh letak harga, tetapi bayaran berlaku di luar app. Semua barang bernilai disimpan dan disahkan di server sahaja, sebab save dalam peranti senang diubah.

**Rekaan kostum: aksesori berlapis.** Kostum tidak dilukis untuk setiap watak. Setiap kostum ialah satu lapisan pada slot tertentu: kepala, muka, leher, badan, latar dan kesan. Setiap sprite watak simpan titik "kepala" dan "badan", jadi satu kostum muat untuk kesemua 75 watak. 20 kostum = 20 gambar, bukan 1,500.

**Mata wang dan sumber kostum:**

| Sumber | Mata wang | Boleh dihantar? |
| --- | --- | --- |
| Kedai (beli dengan wang sebenar) | Permata | Ya, selepas tempoh kunci |
| Kedai (beli dengan hasil main) | Syiling | Tidak |
| Hadiah event dan log masuk harian | – | Tidak |
| Kostum edisi terhad event | – | Ya, jika ditanda "boleh trade" |

Jual dengan harga tetap. Elakkan kotak rawak berbayar (gacha atau loot box), sebab ia boleh dianggap judi di sesetengah negara. Untuk bayaran Permata, guna gateway tempatan: Billplz atau ToyyibPay (MY), Xendit atau Midtrans (ID), dan Stripe (SG).

**Aliran hantar kostum:**

1. Pengirim buka profil penerima dan pilih kostum.
2. Pengirim boleh letak "harga tanda" (paparan sahaja; tiada bayaran dalam app).
3. Penerima tengok tawaran, kemudian kedua-dua pihak tekan "Sahkan".
4. Server pindahkan pemilikan dalam satu transaksi, dan rekod dalam log.

**Perlindungan trade:**

- Kostum baru dibeli dikunci 7 hari sebelum boleh dihantar. Ini kurangkan kes akaun dicuri dan kostum terus dilarikan.
- Akaun baru hanya boleh trade selepas email disahkan dan akaun berumur 3 hari.
- Had 10 trade sehari bagi setiap akaun.
- Amaran jelas sebelum sahkan: "Bayaran di luar app bukan tanggungjawab RAKSA. Trade tidak boleh dibatalkan."
- Pasukan sokongan boleh semak log jika ada aduan penipuan.

**Chat:**

| Jenis | Fasa | Nota |
| --- | --- | --- |
| Chat dalam tawaran trade | 3 | Terhad kepada 2 pihak dalam trade |
| Mesej terus (DM) antara kawan | 3 | Hanya selepas kedua-dua pihak tambah kawan |
| Saluran ikut negara | 4 | Perlu moderator; buka selepas sistem laporan stabil |

Kawalan wajib untuk chat:

- Butang report dan block pada setiap mesej dan profil.
- Penapis carutan dalam BM, BI dan English, termasuk slang.
- Tapis nombor telefon, link dan akaun media sosial secara automatik. Ini lindungi budak-budak dan kurangkan scam.
- Had mesej (contoh 20 seminit), dan pilihan "chat dengan kawan sahaja".
- Umur minimum untuk chat (contoh 13 tahun). Untuk pemain lebih muda, chat ditutup secara automatik.

**Jadual tambahan dalam pangkalan data:**

| Jadual | Isi |
| --- | --- |
| `items` | Katalog kostum: slot, harga, boleh trade atau tidak |
| `inventory` | Setiap kostum yang dimiliki: id unik, pemilik, sumber, `tradeable_after` |
| `trades` | Pengirim, penerima, kostum, harga tanda, status, masa |
| `ownership_log` | Sejarah pemilikan setiap kostum |
| `wallets` | Baki Syiling dan Permata (diubah oleh server sahaja) |
| `friends`, `messages`, `reports`, `blocks` | Kawan, chat (melalui Supabase Realtime), laporan dan block |

Terma penggunaan perlu nyatakan kostum tiada nilai wang sebenar, dan urusan di luar app bukan tanggungjawab game. Dapatkan semakan peguam di setiap negara sebelum buka trade dan chat.

## Tech stack cadangan

Guna stack ringan: Vite + TypeScript, render pet dengan Canvas pixel art, dan simpan dalam IndexedDB. Tak perlu game engine berat sebab skrin game kecil dan statik, macam LCD digivice.

| Lapisan | Pilihan | Sebab |
| --- | --- | --- |
| Build | Vite + TypeScript | Cepat, ada plugin PWA siap |
| PWA | `vite-plugin-pwa` (Workbox) | Jana service worker dan manifest, cache untuk offline |
| UI | Preact atau Svelte | Kecil (bawah 10 KB), cukup untuk menu dan butang |
| Grafik | HTML Canvas, sprite 32×32 pixel art, skala integer | Rupa "LCD" klasik, ringan, senang dilukis |
| Simpan data | IndexedDB (melalui `idb-keyval` atau Dexie) | Tahan lebih lama daripada localStorage, boleh simpan banyak pet |
| Logik game | Modul TypeScript tulen: `step(state, dt)` dan `evolve(state)` | Boleh diuji tanpa UI, sama untuk live dan catch-up |
| Data evolution | Fail JSON: senarai pet + syarat setiap cabang | Tambah pet baru tanpa ubah kod |
| Backend | Supabase Auth + Postgres (akaun, sync save) dan Edge Function + Web Push (notifikasi fasa 2) | Hampir percuma, simpan subscription dan jadual "lapar pada jam X" |
| Battle online (fasa 3) | Cloudflare Durable Objects atau Colyseus: satu server kecil bagi setiap bilik kod | QR tak perlu server, rasa macam "sambung digivice" |
| Hosting | Cloudflare Pages / Netlify / Vercel | Percuma, HTTPS automatik (wajib untuk PWA) |

**Struktur state pet (contoh):**

```json
{
  "species": "sparkcik",
  "stage": 2,
  "bornAt": 1765420800000,
  "stageStartedAt": 1765442400000,
  "lastSeen": 1765450000000,
  "hunger": 3,
  "strength": 2,
  "weight": 15,
  "poop": 1,
  "asleep": false,
  "counters": { "careMistakes": 1, "training": 12, "overfeed": 0, "sleepDisturb": 0, "battles": 0, "wins": 0 }
}
```

## Penambahbaikan awal

Perkara ni perlu diputuskan sebelum kod pertama ditulis, sebab susah nak ubah kemudian. Tiga yang pertama paling penting: kalau terlepas, sistem inventori perlu ditulis semula.

| # | Penambahbaikan | Kenapa | Bila |
| --- | --- | --- | --- |
| 1 | Kostum sebagai aksesori berlapis | 20 gambar, bukan 1,500 | Sebelum lukis sprite |
| 2 | Inventori, mata wang dan battle PvP dikira di server | Save dalam peranti senang diubah | Sebelum reka pangkalan data |
| 3 | Perlindungan trade (kunci 7 hari, had harian, log) | Pemain deal duit di luar app | Sebelum buka trade |
| 4 | Mod Taska: hantar pet ke taska sehingga 8 jam sehari, masa berhenti | Ramai pemain ke sekolah atau bekerja | MVP |
| 5 | Pet tak pernah mati: sakit hanya hentikan EXP sehingga diberi ubat | Pet mati buat pemain berhenti main | MVP |
| 6 | Teks dalam Bahasa Malaysia, Bahasa Indonesia dan English dari awal | BM dan BI lain perkataan (contoh ketam/kepiting) | MVP |
| 7 | Kitaran tidur ikut zon masa pemain | Indonesia sahaja ada 3 zon (UTC+7 hingga +9) | MVP |
| 8 | Saiz app bawah 2 MB, sprite dalam satu atlas | Ramai pemain guna Android bajet dan data mahal | MVP |
| 9 | Analitik (contoh PostHog) | Tahu pemain berhenti di mana, kostum mana laku | MVP |
| 10 | Daftar domain dan handle TikTok, Instagram, X untuk "Raksa" | Elak nama diambil orang | Sekarang |
| 11 | Landing page dan senarai menunggu (waitlist) | Ada pemain menunggu masa lancar | Sekarang |

## Skop MVP dan langkah seterusnya

MVP = akaun wajib, 2 telur (Leafy dan Ember, 30 makhluk), battle lawan CPU, dan main offline dengan sync ke cloud. Notifikasi, 3 telur lagi dan battle antara pemain datang kemudian.

**Fasa 1 – MVP (offline, tanpa server)**

- [x] Register / login (Supabase Auth: email + Google) dan pilih nama pemain
- [x] Jadual `profiles`, `pets`, `dex` dengan Row Level Security; sync save
- [x] Skrin pilih telur (Leafy dan Ember dahulu)
- [x] Gelung masa: `step()`, catch-up offline, kitaran tidur siang/malam
- [x] Aksi: makan, snek, train (mini-game tekan butang), bersih najis, ubat, tutup lampu
- [x] Skrin pilih evolve A/B (dengan siluet) + data laluan dalam JSON
- [x] Battle ringkas lawan CPU (untuk EXP dan latihan)
- [x] Sprite pixel art untuk 30 makhluk + animasi idle 2 frame
- [x] Ensiklopedia (dex) dan galeri pet yang pernah dibela
- [x] Manifest + service worker, boleh install dan main offline
- [x] Notis privasi dan butang padam akaun

**Fasa 2 – Notifikasi**

- [x] Server kecil untuk Web Push; jadualkan "lapar" berdasarkan state yang di-sync
- [x] Skrin panduan install untuk iPhone (Share → Add to Home Screen)
- [x] Telur Splash, Zap dan Moonlit (45 makhluk lagi), serta kedai kostum dengan Syiling dan Permata

**Fasa 3 – Sosial**

- [x] Battle kawan gaya Street Fighter (1v1, kemudian 2v2) melalui kod bilik, hantar kostum, chat trade dan DM kawan
- [x] Telur tambahan, pokok evolution baru, event bermusim

**Soalan terbuka:**

- Laju masa: 1 jam sebenar = 1 jam game, atau dipercepatkan supaya pet sampai dewasa dalam kira-kira 4 hari?
- Umur sasaran pemain? Ini menentukan peraturan chat dan bayaran.
- Harga Permata dan senarai kostum pertama (cadangan: 20 kostum, 6 slot).
- Siapa yang akan melukis 30 sprite MVP: sendiri, freelancer, atau alat AI dengan semakan manual?
