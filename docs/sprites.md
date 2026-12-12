# Spesifikasi sprite RAKSA

| Jenis | Saiz | Fail |
|---|---|---|
| Telur | 16×16 | `public/sprites/telur-{telur}.png` |
| Bayi, Kecil | 16×16 | `public/sprites/{id}-depan.png`, `{id}-kanan.png` |
| Remaja | 20×20 | sama |
| Dewasa | 24×24 | sama |
| Kesan super | 16×16 × 4 frame (64×16) | `public/fx/fx-{super}.png` |
| Ikon status | 12×12 | `public/fx/ikon-{super}.png` |
| Logo, ikon app | – | `public/brand/` |

**Pandangan:** `depan` = pandang ke skrin (menu, rumah, skrin evolve). `kanan` = side-scroll (bandar, battle).
Kiri ialah `kanan` yang di-flip mendatar oleh kod.

**Lukis pada skala integer** (×3, ×4, ×5…) dengan `imageSmoothingEnabled = false` dan CSS `image-rendering: pixelated`.
Untuk watak berlainan saiz dalam satu babak, jajarkan kaki (bawah sprite) pada garisan tanah yang sama.

**Belum ada (cadangan seterusnya):** animasi jalan 2–4 frame untuk `kanan`, frame serang, frame kena pukul, dan titik lekat kostum (kepala, badan) bagi setiap watak.
