// Muat dan lukis sprite pixel art pada skala integer (CLAUDE.md: tiada smoothing).
const cache = new Map<string, Promise<HTMLImageElement>>();

export function loadImage(src: string): Promise<HTMLImageElement> {
  let p = cache.get(src);
  if (!p) {
    p = new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = src; });
    cache.set(src, p);
  }
  return p;
}

export function pixelCanvas(w: number, h: number, cls = ""): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w; c.height = h; if (cls) c.className = cls;
  const g = c.getContext("2d")!;
  g.imageSmoothingEnabled = false;
  return [c, g];
}

const silhouettes = new Map<string, HTMLCanvasElement>();
const imgKey = new WeakMap<HTMLImageElement, number>();
let nextKey = 0;
/** Siluet gelap sprite (untuk skrin pilih evolve). */
export function silhouette(im: HTMLImageElement, color = "#1E1B16"): HTMLCanvasElement {
  if (!imgKey.has(im)) imgKey.set(im, nextKey++);
  const key = `${imgKey.get(im)}|${color}`; // cache ikut gambar DAN warna (siluet gelap, kilat putih)
  let c = silhouettes.get(key);
  if (!c) {
    const [cv, g] = pixelCanvas(im.width, im.height);
    g.drawImage(im, 0, 0);
    g.globalCompositeOperation = "source-in";
    g.fillStyle = color;
    g.fillRect(0, 0, im.width, im.height);
    silhouettes.set(key, (c = cv));
  }
  return c;
}

/** Lukis pada skala integer; `flip` = pandang kiri (sprite kanan diterbalikkan). */
export function drawSprite(
  g: CanvasRenderingContext2D, src: CanvasImageSource & { width: number; height: number },
  x: number, y: number, scale: number, flip = false,
) {
  const w = src.width * scale, hgt = src.height * scale;
  g.save();
  if (flip) { g.translate(x + w, y); g.scale(-1, 1); g.drawImage(src, 0, 0, w, hgt); }
  else g.drawImage(src, x, y, w, hgt);
  g.restore();
}


/**
 * Kanvas "dunia" yang memenuhi bekas: setiap piksel seni = k piksel CSS (k integer, kira-kira bekas/targetW).
 * Pulangkan saiz semasa (dikemas kini bila bekas berubah saiz) dan fungsi untuk berhenti memerhati.
 */
/**
 * Kanvas dunia pixel memenuhi `box`. `targetShort` = saiz sisi pendek dalam piksel seni
 * (potret: lebar; landskap: tinggi), supaya pet sama besar dalam kedua-dua orientasi.
 * Guna saiz susun atur (clientWidth/Height), bukan getBoundingClientRect, supaya putaran CSS tak mengganggu.
 */
/**
 * `minShort`: jika diberi, pilih skala integer terbesar yang masih tunjuk sekurang-kurangnya `minShort` piksel dunia
 * pada sisi pendek (contoh bandar: tinggi dunia + ruang HUD/butang). Jika tidak, skala terdekat dengan `targetShort`.
 */
export function fitWorldCanvas(cv: HTMLCanvasElement, g: CanvasRenderingContext2D, box: HTMLElement, targetShort: number, minShort?: number) {
  const size = { W: targetShort, H: Math.round(targetShort * 16 / 9), k: 1 };
  const fit = () => {
    const w = box.clientWidth, hgt = box.clientHeight;
    if (!w) return;
    const short = Math.min(w, hgt);
    const k = Math.max(1, minShort ? Math.floor(short / minShort) : Math.round(short / targetShort));
    size.k = k; size.W = Math.ceil(w / k); size.H = Math.ceil(hgt / k);
    if (cv.width !== size.W || cv.height !== size.H) { // set semula saiz = kanvas dikosongkan
      cv.width = size.W; cv.height = size.H;
      g.imageSmoothingEnabled = false;
    }
    cv.style.width = `${size.W * k}px`;
    cv.style.height = `${size.H * k}px`;
    cv.style.left = `${Math.floor((w - size.W * k) / 2)}px`;
  };
  const ro = new ResizeObserver(fit);
  ro.observe(box);
  fit();
  return { size, stop: () => ro.disconnect() };
}
