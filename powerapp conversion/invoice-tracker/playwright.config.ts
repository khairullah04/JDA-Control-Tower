import { defineConfig } from "@playwright/test";

// Screen tests: a real browser against the app, on the Firebase emulators (nothing real is touched).
//   npm run test:e2e      starts the emulators, builds the app and runs it on port 3100, runs the tests, stops it
// First time on a machine: npx playwright install chromium
const PORT = 3100;

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 180_000,
  expect: { timeout: 30_000 },
  workers: 1,
  // One retry on CI: a screen test has failed once under load and passed when run again.
  retries: process.env.CI ? 1 : 0, // one emulator database, shared
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    // a Codespace gives the browser only 64 MB of shared memory (/dev/shm), and heavy pages crashed it
    // ("Page crashed", 2026-11-20): use ordinary memory instead
    // PW_CHROMIUM_PATH: a Chrome already on the machine, when Playwright's own cannot be downloaded (the
    // nightly cloud run, 2026-11-22: its network blocks the download, and it has an older build installed)
    launchOptions: {
      args: ["--disable-dev-shm-usage"],
      ...(process.env.PW_CHROMIUM_PATH && { executablePath: process.env.PW_CHROMIUM_PATH }),
    },
  },
  // The app as it runs live, built first (2026-11-20): compiling each page during the tests overloaded this
  // 2-core Codespace and crashed the browser. On CI the build step before has built it already.
  webServer: {
    command: process.env.CI ? `npm run start -- --port ${PORT}` : `npm run build && npm run start -- --port ${PORT}`,
    url: `http://localhost:${PORT}/list`,
    reuseExistingServer: !process.env.CI,
    timeout: 600_000,
    // The app under test runs as its own project, demo-test, never the working copy's demo-jda: the Firebase tools
    // find running emulators by project name, and on 2026-12-09 a shared name let the working copy's save on exit
    // take the tests' data. Start the emulators with --project demo-test (npm run test:e2e does).
    env: {
      ...(process.env as Record<string, string>),
      FIREBASE_PROJECT_ID: "demo-test",
    },
  },
});
