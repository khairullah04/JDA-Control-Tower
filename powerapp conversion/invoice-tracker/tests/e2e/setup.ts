import { expect, type Page } from "@playwright/test";

// What every screen test starts from: an empty database, and the app open on Approvals. There is no sign-in in
// this copy of the Invoice Tracker. The emulator address is read from the settings, never fixed to the usual
// port: a run meant for separate test emulators must never empty someone's running ones (2026-11-23).
const FIRESTORE = `http://${process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080"}`;
const PROJECT = "demo-test"; // never the working copy's demo-jda (see playwright.config.ts)

export async function freshStart() {
  await fetch(`${FIRESTORE}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: "DELETE" });
}

export async function openApp(page: Page) {
  await page.goto("/");
  await page.waitForLoadState("networkidle"); // the page must have come to life before it is used (a cold start is slow)
  await expect(page).toHaveURL(/\/list/); // the tracker opens on Approvals
}
