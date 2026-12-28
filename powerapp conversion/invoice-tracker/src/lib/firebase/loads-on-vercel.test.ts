import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";

// Vercel's servers cannot require() an ES module (live site, 2026-11-24: every page failed with ERR_REQUIRE_ESM
// because firebase-admin's jwks-rsa 4 requires jose 6, which is ES-module only). package.json "overrides" pins
// jwks-rsa 3.2.2 (jose 4, CommonJS). This loads the Firebase parts the app uses as Vercel does.
describe("Firebase on Vercel", () => {
  it("loads without require() of ES modules", () => {
    const out = execFileSync(
      process.execPath,
      [
        "--no-experimental-require-module",
        "-e",
        "require('firebase-admin/app'); require('firebase-admin/auth'); require('firebase-admin/firestore'); require('firebase-admin/storage'); require('firebase-admin/app-check'); console.log('ok')",
      ],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    );
    expect(out.trim()).toBe("ok");
  }, 30_000);
});
