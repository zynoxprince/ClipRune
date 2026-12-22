import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    // Some tests work through hours of sound or faces. This only ends those
    // that hang, and not those on a busy machine.
    testTimeout: 30_000,
  },
});
