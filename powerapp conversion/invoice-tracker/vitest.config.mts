import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

const alias = {
  "@": fileURLToPath(new URL("./src", import.meta.url)),
  // "server-only" refuses to load outside Next.js's server build; in tests the code is on the server anyway.
  "server-only": fileURLToPath(new URL("./tests/server-only-stub.ts", import.meta.url)),
};

export default defineConfig({
  test: {
    projects: [
      // Pure logic: no database, runs anywhere (npm test).
      { resolve: { alias }, test: { name: "unit", include: ["src/**/*.test.ts"], environment: "node" } },
      // Against the Firebase emulators (npm run test:emulator, which starts and stops them).
      {
        resolve: { alias },
        test: {
          name: "emulator",
          include: ["tests/emulator/**/*.test.ts"],
          environment: "node",
          env: {
            // its own project name, never the working copy's demo-jda: the Firebase tools find a running set of
            // emulators by project name, and a shared name let the working copy's save on exit take the tests'
            // data (2026-12-09)
            FIREBASE_PROJECT_ID: "demo-test",
            FIREBASE_CREDENTIALS: "emulator",
            METADATA_SERVER_DETECTION: "none",
          },
          fileParallelism: false, // one emulator, shared: one file at a time
          testTimeout: 60_000,
          hookTimeout: 90_000,
        },
      },
    ],
  },
});
