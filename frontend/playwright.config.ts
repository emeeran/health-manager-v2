import { defineConfig } from "@playwright/test";

// Ports are env-overridable so e2e can run beside a busy dev machine
// (the default 8000 is commonly taken by another project's backend).
const FRONT_PORT = process.env.E2E_FRONT_PORT ?? "3000";
const BACK_PORT = process.env.E2E_BACK_PORT ?? "8000";
const CI = !!process.env.CI;

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  timeout: 30_000,
  fullyParallel: true,
  // CI: one retry to separate flakes from failures (traces kept for both),
  // a stray test.only fails the run, and an HTML report is uploaded.
  retries: CI ? 1 : 0,
  forbidOnly: CI,
  reporter: CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${FRONT_PORT}`,
    // The app's service worker claims pages on first visit and the app then
    // reloads itself — a mid-test reload breaks otherwise-stable flows.
    serviceWorkers: "block",
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: `npx vite --port ${FRONT_PORT} --strictPort`,
      port: Number(FRONT_PORT),
      env: { API_URL: `http://localhost:${BACK_PORT}` },
      reuseExistingServer: !CI,
    },
    {
      // Run from an isolated working dir: the app resolves data/ (backups,
      // attachments, staging, restore requests) relative to the CWD, so
      // running from backend/ would write e2e uploads and backups into the
      // developer's real data.
      command:
        // Fresh DB each start so the global setup's account is the first
        // one registered, i.e. the instance admin (backups are admin-only).
        "mkdir -p ../backend/.e2e/data && cd ../backend/.e2e && " +
        "rm -f data/e2e-test.db data/e2e-test.db-wal data/e2e-test.db-shm && " +
        "uv run --project .. uvicorn app.main:app --app-dir .. --port " +
        BACK_PORT,
      port: Number(BACK_PORT),
      env: {
        SECRET_KEY: "e2e-secret-key-not-used-in-prod-32-bytes-min",
        ALLOW_REGISTRATION: "true",
        APP_ENV: "development",
        // Dedicated e2e database inside backend/.e2e (never the real one).
        DATABASE_URL: "sqlite+aiosqlite:///./data/e2e-test.db",
        RUN_SCHEDULER: "false",
        // Parallel workers register/login many users from one IP — the
        // per-IP sliding-window limiters (10/min auth, 100/min general)
        // would otherwise 429 the suite.
        RATE_LIMIT_AUTH: "1000",
        RATE_LIMIT_GENERAL: "5000",
      },
      reuseExistingServer: !CI,
      timeout: 60_000,
    },
  ],
});
