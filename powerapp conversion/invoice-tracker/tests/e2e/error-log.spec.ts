import { expect, test } from "@playwright/test";
import { freshStart, openApp } from "./setup";

// The error log, in a browser: a page that really breaks shows a reference, and that reference finds what
// went wrong on the Error log page. Runs on the emulators.
test.beforeAll(freshStart);

test("a page that breaks shows a reference, and the error log has it", async ({ page }) => {
  await openApp(page);
  await page.locator(".sidebar").getByRole("link", { name: "Error log" }).click();
  await expect(page.getByText("Nothing has gone wrong. No errors are recorded.")).toBeVisible();

  // an invoice whose stored data is damaged (a list replaced by a word), written straight into the database
  const made = await page.request.patch(
    `http://${process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080"}/v1/projects/demo-test/databases/(default)/documents/invoices/damaged-1`,
    {
      headers: { Authorization: "Bearer owner" },
      data: {
        fields: {
          id: { stringValue: "damaged-1" },
          jdaId: { stringValue: "jda1" },
          invoiceNo: { stringValue: "DAMAGED" },
          status: { stringValue: "pending" },
          missing: { stringValue: "not a list" },
        },
      },
    },
  );
  expect(made.ok()).toBe(true);

  await page.goto("/invoices/damaged-1");
  await expect(page.getByRole("heading", { name: "Something went wrong" })).toBeVisible();
  await expect(page.getByText("Nothing you saved before is lost.")).toBeVisible();
  const reference = (await page.locator("code").filter({ visible: true }).first().innerText()).trim();
  expect(reference).not.toBe("");
  // (in development Next.js also shows its own overlay with the detail; a built site shows only this screen)

  await page.goto(`/errors?q=${encodeURIComponent(reference)}`);
  const entry = page.getByRole("listitem").filter({ hasText: reference });
  await expect(entry).toBeVisible();
  await expect(entry).toContainText("Showing a page");
  await expect(entry).toContainText("/invoices/damaged-1");
  await expect(entry).toContainText(/is not a function/);
  await entry.getByText("Where in the code").click();
  // the function that broke (in the built app its name is shortened, so only that one is named)
  await expect(entry.locator("pre")).toContainText(/\bat [\w$.]+ \(/);
  await expect(entry).toContainText("/invoices/[id]"); // and the page file it belongs to
});
