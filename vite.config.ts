import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

// Versi binaan (tarikh-masa UTC) dipapar dalam Settings supaya pemain boleh sahkan app dah dikemas kini.
const BUILD = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "").slice(2);

export default defineConfig({
  define: { __BUILD__: JSON.stringify(BUILD) },
  // Backend local (npm run server): app panggil /api, Vite hantar ke server Node.
  server: { proxy: { "/api": { target: "http://127.0.0.1:8787", ws: true } } },
  preview: { proxy: { "/api": { target: "http://127.0.0.1:8787", ws: true } } },
  plugins: [
    VitePWA({
      registerType: "autoUpdate",
      workbox: { navigateFallbackDenylist: [/^\/api\//] }, // jangan layan /api dari cache
      includeAssets: ["sprites/*.png", "fx/*.png", "brand/*"],
      manifest: {
        id: "/",
        name: "RAKSA",
        short_name: "RAKSA",
        description: "Hatch. Raise. Battle.",
        theme_color: "#FFD84A",
        background_color: "#FFD84A", // skrin pembuka Android: latar kuning + ikon
        start_url: "/",
        scope: "/",
        lang: "en",
        categories: ["games", "entertainment"],
        display: "standalone",
        orientation: "portrait",
        icons: [
          { src: "/brand/raksa-icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
          { src: "/brand/raksa-icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
          { src: "/brand/raksa-maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
          { src: "/brand/raksa-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }
        ]
      }
    })
  ]
});
