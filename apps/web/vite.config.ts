import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
// @ts-ignore - tailwind v4 plugin, optional at type level
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@kessef/ma-cgnc": fileURLToPath(new URL("../../packages/ma-cgnc/src/index.ts", import.meta.url)),
      "@kessef/ma-edi": fileURLToPath(new URL("../../packages/ma-edi/src/index.ts", import.meta.url)),
      "@kessef/ledger-engine": fileURLToPath(new URL("../../packages/ledger-engine/src/index.ts", import.meta.url)),
      "@kessef/import-engine": fileURLToPath(new URL("../../packages/import-engine/src/index.ts", import.meta.url)),
      "@kessef/ma-payroll": fileURLToPath(new URL("../../packages/ma-payroll/src/index.ts", import.meta.url)),
    },
  },
  server: {
    // Dependabot #30/#35 hardening (dev-server only): serve only the
    // monorepo root, and always deny secrets dotfiles.
    fs: {
      strict: true,
      allow: [fileURLToPath(new URL("../../", import.meta.url))],
      deny: ["**/.env", "**/.env.*", "**/.dev.vars", "**/.git/**"],
    },
    // Secure default: localhost only. The patched Vite dev server must not be
    // network-exposed by default (Dependabot #53). Preview sandboxes pass
    // `--host 0.0.0.0` explicitly on the CLI instead.
    host: process.env.VITE_DEV_HOST || "127.0.0.1",
    port: 5173,
    allowedHosts: true, // dev-server only; production is static assets on Pages
    proxy: {
      "/api": { target: "http://127.0.0.1:8787", changeOrigin: true },
      "/health": { target: "http://127.0.0.1:8787", changeOrigin: true },
    },
  },
});
