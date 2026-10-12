import { defineConfig } from "vite";

export default defineConfig({
  server: {
    // tablet/telefon aynı Wi-Fi'dan bağlanabilsin
    host: "0.0.0.0",
    port: 5173,
    strictPort: true,
  },
  preview: {
    host: "0.0.0.0",
    port: 5173,
    strictPort: true,
  },
  build: {
    target: "es2022",
  },
});
