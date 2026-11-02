import path from "node:path";
import { defineConfig } from "vitest/config";

/* Unit tests for the pure validation layer — the rules a signup/login can only
   be trusted to once they are pinned. No DOM, no network: every function here
   takes a string and returns an error or undefined. */
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
  resolve: {
    alias: { "@": path.resolve(process.cwd(), "src") },
  },
});
