"""Jana ikon PWA RAKSA dari telur pixel 32x32 dalam public/brand/raksa-icon-512.png.
Hasil: ikon 512/192 (any + maskable), apple-touch 180, favicon 32/16, dan egg-32.png untuk skrin loading.
Guna: python tools/brand/make_icons.py"""
import math
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
BRAND = ROOT / "public" / "brand"
SRC = BRAND / "raksa-icon-512.png"
OUT = BRAND

BG = (0xFF, 0xD8, 0x4A)
RAY = (0xFF, 0xE3, 0x76)
SHADOW = (0xE0, 0xB0, 0x2A)
WHITE = (0xFF, 0xFF, 0xFF)

# 1) Baca telur asal sebagai grid 32x32 (piksel seni = 16 px). Simpan sumber asal sekali sahaja.
orig = BRAND / "raksa-icon-src-512.png"
if not orig.exists():
    Image.open(SRC).save(orig)
src = Image.open(orig).convert("RGB")
grid = src.resize((32, 32), Image.NEAREST)
egg = Image.new("RGBA", (32, 32), (0, 0, 0, 0))
for y in range(32):
    for x in range(32):
        c = grid.getpixel((x, y))
        if c != BG:
            egg.putpixel((x, y), c + (255,))
egg.save(OUT / "egg-32.png")

def art(size_px: int = 32) -> Image.Image:
    """Ikon pada grid 32x32: latar sinar, bayang, telur, kilauan."""
    im = Image.new("RGB", (32, 32), BG)
    cx, cy = 15.5, 15.5
    for y in range(32):
        for x in range(32):
            a = math.atan2(y - cy, x - cx)
            if int((a + math.pi) / (math.pi / 6)) % 2 == 0 and math.hypot(x - cx, y - cy) > 6:
                im.putpixel((x, y), RAY)
    # bayang keras di bawah telur
    for y in range(24, 27):
        for x in range(9, 23):
            if ((x - 15.5) / 7) ** 2 + ((y - 25) / 1.6) ** 2 <= 1:
                im.putpixel((x, y), SHADOW)
    im.paste(egg, (0, 0), egg)
    for x, y in [(6, 7), (25, 9), (5, 20), (26, 22), (24, 4)]:  # kilauan +
        for dx, dy in [(0, 0), (1, 0), (-1, 0), (0, 1), (0, -1)]:
            if 0 <= x + dx < 32 and 0 <= y + dy < 32 and egg.getpixel((x + dx, y + dy))[3] == 0:
                im.putpixel((x + dx, y + dy), WHITE)
    return im

icon = art()
for size, name in [(512, "raksa-icon-512.png"), (192, "raksa-icon-192.png"), (180, "apple-touch-icon.png"),
                   (512, "raksa-maskable-512.png"), (192, "raksa-maskable-192.png")]:
    icon.resize((size, size), Image.NEAREST).save(OUT / name, optimize=True)
icon.resize((32, 32), Image.NEAREST).save(OUT / "favicon-32.png")
icon.resize((64, 64), Image.NEAREST).save(OUT / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
print("ok", sorted(p.name for p in OUT.glob("*.png")))
