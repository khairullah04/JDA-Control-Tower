import { expect, test } from "@playwright/test";
import { freshStart, openApp } from "./setup";

// Invoices from the Microsoft List, in a browser: read this week's List file (Markdown), choose a JDA's invoices,
// write the approval request, download it for Outlook, say it has gone, and complete the invoice the
// List started. Runs on the emulators (npm run test:e2e).
test.beforeAll(freshStart);

// The weekly file (owner, 2026-11-18: invoice tracking files come in weekly, in Markdown).
const LIST_MD = [
  "# Microsoft List, week 47",
  "",
  "| ID | Invoice Number | Vendor | Project | Invoice Date | Invoice Amount | Currency | Description | JDA | Supporting Documents |",
  "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  "| 1 | INV-L1 | IBM | AA | 2026-09-01 | RM 1,000.00 | | September work | JDA 1 | [Timesheet](https://example.sharepoint.com/ts.pdf) |",
  "| 2 | INV-L2 | TAI | AA | 2026-10-01 | USD 250.00 | | October work | JDA 1 | [Invoice](https://example.sharepoint.com/l2.pdf) |",
  "| 3 | | IBM | AA | 2026-10-01 | 70.00 | MYR | No number | JDA 1 | |",
  "| 4 | INV-J3 | IBM | CA | 2026-10-01 | 90.00 | MYR | Another JDA | JDA 3 | |",
  "| 5 | INV-X | IBM | AA | 2026-10-01 | 10.00 | MYR | Which JDA | JDA 9 | |",
].join("\n");

test("invoices from the Microsoft List are emailed for approval", async ({ page }) => {
  await openApp(page);

  await test.step("a List without a JDA column is refused, naming the column", async () => {
    await page.locator(".sidebar").getByRole("link", { name: "Approvals" }).click(); // the Microsoft List page
    // the tests run without Microsoft (LIST_SOURCE=file): the List comes in as a weekly file
    await expect(page.getByText("No List file has been uploaded yet. Upload this week's file below.")).toBeVisible();
    await expect(page.getByText("The List has not been read yet.")).toBeVisible();
    await page.locator("#file").setInputFiles({
      name: "no-jda.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("Invoice Number,Vendor,Invoice Amount\r\nA-1,IBM,100.00\r\n"),
    });
    await page.getByRole("button", { name: "Read this file" }).click();
    await expect(page.getByText("No column for: JDA")).toBeVisible();
  });

  await test.step("read this week's Markdown file: invoices appear under their JDA", async () => {
    await page.goto("/projects");
    await page.locator("#jdaId").selectOption("jda1");
    await page.locator("#name").fill("aa");
    await page.getByRole("button", { name: "Add project" }).click();
    await expect(page.getByText("Project AA added.")).toBeVisible();
    await page.goto("/list");
    await page
      .locator("#file")
      .setInputFiles({ name: "list-week-47.md", mimeType: "text/markdown", buffer: Buffer.from(LIST_MD) });
    await page.getByRole("button", { name: "Read this file" }).click();
    // the complete one goes into the tracker by itself (owner, 2026-12-08: no button for it)
    await expect(
      page.getByText(/Read 5 invoices from the file\. 1 could not be placed.*2 taken into the tracker\./),
    ).toBeVisible();
    await expect(page.getByText(/from a file \(list-week-47\.md\): 5 invoices/)).toBeVisible();
    await expect(page.getByRole("link", { name: "JDA 1 (3)" })).toBeVisible();
    await expect(page.getByRole("link", { name: "JDA 3 (1)" })).toBeVisible();
    // two tabs: Ready (can be emailed) and Incomplete (waiting, out of the tracker)
    await expect(page.getByRole("link", { name: "Ready (2)" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Incomplete (1)" })).toBeVisible();
    const row = page.getByRole("row", { name: /INV-L1/ });
    await expect(row).toContainText("MYR 1,000.00");
    await expect(row.getByRole("link", { name: "Timesheet" })).toHaveAttribute("href", /ts\.pdf$/);
    await expect(page.getByLabel("Choose invoice INV-L1")).toBeEnabled();
    // in US dollars, and no rate asked: it stays in USD until CJI3 pays it (owner, 2026-12-08)
    await expect(page.getByRole("row", { name: /INV-L2/ })).toContainText("USD 250.00");
    await expect(page.getByRole("button", { name: /to the tracker/ })).toHaveCount(0);
  });

  await test.step("Incomplete: fill in what is missing, Verify; complete, it opens Ready with the invoice there", async () => {
    await page.getByRole("link", { name: "Incomplete (1)" }).click();
    const none = page.getByRole("region", { name: "Complete (no number)" });
    await expect(none).toContainText("Missing: Invoice No.; Supporting documents.");
    // Verify with nothing filled in: refused, nothing saved, what is missing said
    await none.getByRole("button", { name: "Verify" }).click();
    await expect(none.getByRole("alert")).toContainText("Not complete yet. Still missing:");
    await expect(none.getByRole("alert")).toContainText("Invoice No.");
    // filled in: in the tracker, and the Ready tab opens with it there
    await none.getByLabel(/Invoice No\./).fill("INV-L3");
    await none.getByLabel(/Supporting documents/).fill("Quote | https://example.sharepoint.com/q.pdf");
    await none.getByRole("button", { name: "Verify" }).click();
    await expect(page).toHaveURL(/view=ready/);
    await expect(page.getByText("INV-L3 is complete and now in the tracker.", { exact: false })).toBeVisible();
    await expect(page.getByLabel("Choose invoice INV-L3")).toBeEnabled();
    await expect(page.getByRole("link", { name: "Ready (3)" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Incomplete (0)" })).toBeVisible();
  });

  await test.step("with weekly files there is no Refresh: uploading the new file is the refresh", async () => {
    await expect(page.getByRole("button", { name: "Refresh" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Download a template" })).toHaveAttribute(
      "href",
      "/templates/list-weekly.md",
    );
  });

  await test.step("write the request: nothing chosen is refused; then three invoices", async () => {
    await page.goto("/list");
    await page.locator("#to").fill("lead@petronas.com");
    await page.locator("#leadName").fill("Farid");
    await page.locator("#senderName").fill("Aina Abdullah");
    await page.locator("#senderTitle").fill("Executive, JDA Programme");
    await page.getByRole("button", { name: "Write the approval request" }).click();
    await expect(page.getByText("Please select at least one invoice from the List.")).toBeVisible();
    await page.getByLabel("Choose every invoice that can be emailed").check();
    await expect(page.getByText("3 chosen.")).toBeVisible();
    await page.getByRole("button", { name: "Write the approval request" }).click();
    await expect(page.getByText(/The email for 3 invoices is written\./)).toBeVisible();
    await expect(page.getByRole("row", { name: /INV-L1/ }).first()).toContainText("not yet sent");
  });

  await test.step("download it for Outlook: an unsent draft with the three invoices", async () => {
    const waiting = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download for Outlook" }).click();
    const file = await waiting;
    expect(file.suggestedFilename()).toMatch(/^JDA-1-Invoice-Approval-Request-3-invoices.*\.eml$/);
    const stream = await file.createReadStream();
    const chunks: Buffer[] = [];
    for await (const c of stream) chunks.push(c as Buffer);
    const eml = Buffer.concat(chunks).toString("utf8");
    expect(eml).toContain("X-Unsent: 1");
    expect(eml).toContain("To: lead@petronas.com");
    const html = Buffer.from(eml.split("\r\n\r\n")[1].replace(/\r\n/g, ""), "base64").toString("utf8");
    expect(html).toContain("Dear Farid,");
    expect(html).toMatch(/INV-L1[\s\S]*INV-L2[\s\S]*INV-L3/);
    expect(html).toContain("MYR 1,070.00<br>USD 250.00");
    expect(html).toContain("Yours sincerely,<br><br><b>Aina Abdullah</b><br>Executive, JDA Programme");
  });

  await test.step("mark as sent: the invoices become Pending Lead approval", async () => {
    await page.getByRole("button", { name: "Mark as sent" }).click();
    await expect(page.getByText(/Marked as sent\. 3 invoices are now Pending Lead approval\./)).toBeVisible();
    await expect(page.getByRole("row", { name: /INV-L1/ }).first()).toContainText("Pending Lead approval");
    await expect(page.locator("#to")).toHaveValue("lead@petronas.com"); // remembered for next time
  });

  await test.step("Invoices: choose several, Approve or Reject them at once from the bottom right", async () => {
    await page.goto("/invoices");
    // the documents are links; amounts stay in their own currency
    await expect(page.getByRole("row", { name: /INV-L1/ }).getByRole("link", { name: "Timesheet" })).toHaveAttribute(
      "href",
      /ts\.pdf$/,
    );
    await expect(page.getByRole("row", { name: /INV-L2/ })).toContainText("USD 250.00");
    await page.getByLabel("Choose invoice INV-L1").check();
    await page.getByLabel("Choose invoice INV-L2").check();
    const bar = page.getByRole("region", { name: "Approve or reject the chosen invoices" });
    await expect(bar).toContainText("2 chosen");
    await bar.getByRole("button", { name: "Approve" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
    await expect(bar).toContainText("Approved 2 invoices.");
    await expect(page.getByRole("row", { name: /INV-L1/ })).toContainText("Approved");
    await expect(page.getByLabel("Choose invoice INV-L1")).toHaveCount(0); // no longer Pending
    // Reject needs a reason
    await page.getByLabel("Choose invoice INV-L3").check();
    await bar.getByRole("button", { name: "Reject" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Reject" }).click();
    await expect(dialog.getByText("Please give a reason before continuing.")).toBeVisible();
    await dialog.getByLabel(/Why/).fill("Quote, not an invoice");
    await dialog.getByRole("button", { name: "Reject" }).click();
    await expect(bar).toContainText("Rejected 1 invoice.");
    await expect(page.getByRole("row", { name: /INV-L3/ })).toContainText("Rejected");
  });

  await test.step("the audit log lists the reading of the List and the email", async () => {
    await page.goto("/audit");
    await expect(page.getByText("Microsoft List").last()).toBeVisible();
    await expect(page.getByText(/Email \[JDA 1\] Invoice Approval Request/).first()).toBeVisible();
  });
});
