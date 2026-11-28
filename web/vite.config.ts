import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { existsSync, readFileSync } from "node:fs";
const path = new URL("../shared/config.json", import.meta.url);
const config = JSON.parse(
  readFileSync(
    existsSync(path)
      ? path
      : new URL("../shared/config.example.json", import.meta.url),
    "utf8",
  ),
);
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "prompt",
      includeAssets: ["icon.svg"],
      manifest: {
        name: "NixCredo",
        short_name: "NixCredo",
        description: "Your shop credit book",
        theme_color: "#080808",
        background_color: "#080808",
        display: "standalone",
        start_url: "/shop",
        icons: [
          {
            src: "/icon.svg",
            sizes: "any",
            type: "image/svg+xml",
            purpose: "any",
          },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,woff2}"],
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/gateway/, /^\/relay/, /^\/health/],
      },
    }),
  ],
  define: { __SHARED_CONFIG__: JSON.stringify(config) },
});
