import { defineConfig } from "@playwright/test"
process.env.PW_CHROMIUM_ATTACH_TO_OTHER = "1"
export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "*.spec.ts",
  workers: 1,
  fullyParallel: false,
  timeout: 55000,
  expect: { timeout: 7500 },
  reporter: "line",
  retries: 0,
  use: { trace: "off", screenshot: "off", actionTimeout: 10000 },
})
