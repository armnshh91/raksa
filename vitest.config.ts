import { defineConfig } from "vitest/config";

// Konfigurasi berasingan supaya plugin PWA tidak dimuat semasa ujian.
export default defineConfig({
  test: { environment: "node", include: ["src/**/*.test.ts", "server/**/*.test.mjs"] },
});
