import { expect, test } from "@playwright/test";
import { freshStart, openApp } from "./setup";

// Every page of the Invoice Tracker opens, with no sign-in, and its downloads work.
test.beforeAll(freshStart);

const PAGES = [
  "/list",
  "/cji3",
  "/invoices",
  "/invoices/new",
  "/payments",
  "/sanctioned",
  "/projects",
  "/audit",
  "/errors",
];
const DOWNLOADS = ["/payments/export?jda=jda1&year=2026&format=csv", "/invoices/export?jda=jda1"];

test("the front door opens on Approvals", async ({ page }) => {
  await openApp(page);
  await expect(page.locator(".sidebar").getByRole("link", { name: "Approvals" })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

test("every page opens", async ({ page }) => {
  for (const path of PAGES) {
    const res = await page.goto(path);
    expect([path, res?.status()]).toEqual([path, 200]);
    await expect(page.locator("main h1").first()).toBeVisible();
  }
});

test("every download works", async ({ request }) => {
  for (const path of DOWNLOADS) {
    const res = await request.get(path);
    expect([path, res.status()]).toEqual([path, 200]);
  }
});

test("nothing of the old sign-in or the other parts is left", async ({ request }) => {
  for (const path of ["/login", "/public", "/progress/jda1", "/site"]) {
    expect([path, (await request.get(path)).status()]).toEqual([path, 404]);
  }
});
