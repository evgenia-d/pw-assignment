import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // `server-only` throws outside a React Server Components bundle; tests run plain Node.
      "server-only": fileURLToPath(new URL("./node_modules/server-only/empty.js", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    // Whole-run tests (Run now, Re-check, seed round trip) take 1–4 s alone and passed 5 s under load.
    testTimeout: 15_000,
    include: ["src/**/*.test.ts", "scripts/**/*.test.ts"],
  },
});
