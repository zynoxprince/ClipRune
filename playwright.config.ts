import { defineConfig, devices } from "@playwright/test";
import { SECTION_IDS, SECTIONS_KEY } from "./src/lib/open-sections";

/** Somebody has opened every part of the tools before, so it stays open. */
const ALL_OPEN = Object.fromEntries(SECTION_IDS.map((id) => [id, true]));

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  timeout: 60000,
  expect: { timeout: 10000 },
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: "http://localhost:3000",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    // Tests watch and change requests, so all of them have to reach the server.
    serviceWorkers: "block",
    // Scribe v2 is the product default but needs a key; tests exercise Whisper.
    storageState: {
      cookies: [],
      origins: [
        {
          origin: "http://localhost:3000",
          localStorage: [
            { name: "cliprune:speech-model", value: "tiny" },
            { name: SECTIONS_KEY, value: JSON.stringify(ALL_OPEN) },
          ],
        },
      ],
    },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    // CI tests what people get: `E2E_SERVER="npm run start"` after a build.
    command: process.env.E2E_SERVER || "npm run dev",
    url: "http://localhost:3000",
    reuseExistingServer: !process.env.CI,
    timeout: 120000,
  },
});
