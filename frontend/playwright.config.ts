import { defineConfig } from "@playwright/test";

/**
 * End-to-end tests. Requires the API on :8000 (uvicorn) and runs `vite preview` itself.
 * Uses an installed Chrome if PW_CHROME is set (e.g. /usr/bin/google-chrome), otherwise Playwright's Chromium
 * (`npx playwright install chromium`).
 */
export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:4173",
    viewport: { width: 1600, height: 960 },
    launchOptions: {
      executablePath: process.env.PW_CHROME || undefined,
      args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    },
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "npx vite preview --host 127.0.0.1 --port 4173",
    url: "http://127.0.0.1:4173",
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
