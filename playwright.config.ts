import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";

// Credentials and Supabase URL come from .env (never committed).
if (existsSync(".env")) process.loadEnvFile(".env");

const chrome = existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : undefined;

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:5173",
    viewport: { width: 1440, height: 950 },
    launchOptions: chrome ? { executablePath: chrome } : undefined,
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "setup", testMatch: /auth\.setup\.ts/ },
    { name: "public", testMatch: /(auth|security)\.spec\.ts/ },
    {
      name: "staff",
      testMatch: /(navigation|hostels|residents|guardians|finance|attendance-leave|compliance|operations|system)\.spec\.ts/,
      dependencies: ["setup"],
      use: { storageState: "e2e/.auth/owner.json" },
    },
    { name: "portal", testMatch: /portal\.spec\.ts/ },
  ],
  webServer: {
    command: "npm run dev -- --port 5173",
    url: "http://localhost:5173",
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
