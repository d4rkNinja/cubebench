import path from "node:path";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vitest/config";

export default defineConfig(({ mode }) => ({
  // GitHub Pages serves this project repo from /cubebench/. Local dev and
  // tests stay at /, production builds get the subpath base.
  base: mode === "production" ? "/cubebench/" : "/",
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
  worker: {
    format: "es",
  },
  // Hot reload off: file changes no longer push updates into the page.
  // Refresh manually to see changes. Set to `true` to re-enable.
  server: {
    hmr: false,
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./tests/setup.ts"],
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    testTimeout: 20_000,
  },
}));
