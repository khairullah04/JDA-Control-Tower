import { expect, test } from "@playwright/test";
import { freshStart, openApp } from "./setup";

// The whole path one invoice takes, in a browser: sign in, add a project and a sanctioned amount, enter
// the invoice, approve it, upload the CJI3 file that pays it, and see it in the Payment Table and the
// audit log. Runs on the emulators (npm run test:e2e).
test.beforeAll(freshStart);

// A CJI3 export with one line, under the real export's 22 headings: the payment of invoice IN-1,
// RM 1,000.00 before tax, RM 1,080.00 with it.
const LINE: Record<string, string> = {
  "WBS Element": "C-26-001",
  "CO Object Name": "AA",
  "Cost Element": "52999900",
  "Cost element descr.": "Contract services",
  Name: "TriCipta AI - AA(IBM)",
  "Object Currency": "MYR",
  "Value in Obj. Crcy": "1,000.00",
  "Document Type": "KR",
  "Fiscal Year": "2026",
  Period: "9",
  "Posting Date": "09/15/2026",
  "Document Date": "08/10/2026",
  "Recovery Indicator": "",
  "User Name": "AINA",
  "Transaction Currency": "MYR",
  "Value TranCurr": "1,000.00",
  "Document Header Text": "IBM Aug",
  "Val/COArea Crcy": "1,080.00",
  "Created on": "09/15/2026",
  Reference: "IN-1",
  Remarks: "",
  "Forex Confidential - For PETRONAS Staff Only&1#": "",
};
const cell = (v: string) => (/[",]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const CJI3_CSV = [Object.keys(LINE), Object.values(LINE)].map((r) => r.map(cell).join(",")).join("\r\n");

test("an invoice goes from Pending to Approved to Paid by CJI3", async ({ page }) => {
  test.setTimeout(300_000); // the longest screen test: every step of an invoice, on a small 2-core machine
  await openApp(page);

  await test.step("add a project", async () => {
    await page.goto("/projects");
    await page.locator("#jdaId").selectOption("jda1");
    await page.locator("#name").fill("aa");
    await page.getByRole("button", { name: "Add project" }).click();
    await expect(page.getByText("Project AA added.")).toBeVisible();
  });

  await test.step("add a sanctioned amount", async () => {
    await page.goto("/sanctioned");
    await page.locator("#jdaId").selectOption("jda1");
    await page.locator("#projectId").selectOption({ label: "AA" });
    await page.locator("#partner").fill("IBM");
    await page.locator("#month").fill("2026-08");
    await page.locator("#amount").fill("2000");
    await page.locator("#mvp").fill("MVP 1: Data lake");
    await page.getByRole("button", { name: "Save sanctioned amount" }).click();
    await expect(page.getByRole("link", { name: "IBM-2608" })).toBeVisible();
  });

  await test.step("enter an invoice: it starts Pending; a refusal keeps what was typed", async () => {
    await page.goto("/invoices/new");
    await page.locator("#jdaId").selectOption("jda1");
    await page.locator("#projectId").selectOption({ label: "AA" });
    await page.locator("#partner").fill("IBM");
    await page.locator("#invoiceNo").fill("IN-1");
    await page.locator("#documentDate").fill("2026-08-10");
    await page.locator("#amount").fill("abc");
    await page.getByRole("button", { name: "Save invoice" }).click();
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page.locator("#invoiceNo")).toHaveValue("IN-1"); // still there
    await page.locator("#amount").fill("1000");
    await page.getByRole("button", { name: "Save invoice" }).click();
    await expect(page.getByText("Invoice IN-1 saved, Pending.")).toBeVisible();
  });

  await test.step("approve it", async () => {
    await page.goto("/invoices");
    await page.getByRole("link", { name: "IN-1" }).click();
    await expect(page.getByRole("heading", { name: "Invoice IN-1" })).toBeVisible();
    await page.getByRole("button", { name: "Approve" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
    await expect(page.getByRole("button", { name: "Undo approval" })).toBeVisible();
    await expect(page.getByText("No CJI3 line matches it yet.")).toBeVisible();
  });

  await test.step("upload the CJI3 file: a preview saves nothing; Upload and match makes the invoice Paid", async () => {
    await page.goto("/cji3");
    await page.locator("#file").setInputFiles({
      name: "cji3.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(CJI3_CSV),
    });
    await page.getByRole("button", { name: "Preview only (nothing is saved)" }).click();
    await expect(page.getByText("nothing has been saved yet")).toBeVisible();
    await expect(page.getByText("1 new")).toBeVisible();
    await page.getByRole("button", { name: "Upload and match" }).click();
    await expect(page.getByText(/Uploaded into JDA 1 \+ JDA 2 and matched: 1 new.* 1 paid;/)).toBeVisible();
    // three tabs (owner, 2026-11-20): the paid line is under Paid, not under Not paid yet
    await expect(page.getByRole("link", { name: "Not paid yet (0)" })).toHaveAttribute("aria-current", "true");
    await page.getByRole("link", { name: "Paid (1)" }).click();
    await expect(page.getByText("Matched: invoice Paid")).toBeVisible();
    await page.getByRole("link", { name: /^All \(1\)/ }).click();
    await expect(page.getByText("Matched: invoice Paid")).toBeVisible();
  });

  await test.step("Invoice history shows the payment: the Paid tab, and what CJI3 paid and when", async () => {
    await page.goto("/invoices");
    await expect(page.getByRole("link", { name: "Paid (1)" })).toBeVisible();
    await page.getByRole("link", { name: "Paid (1)" }).click();
    const row = page.getByRole("row", { name: /IN-1/ });
    await expect(row).toContainText("1,080.00");
    await expect(row).toContainText("Sep 2026");
    await page.getByRole("link", { name: /^Not paid yet/ }).click();
    await expect(page.getByRole("row", { name: /IN-1/ })).toHaveCount(0);
    await page.goto("/cji3?show=all");
  });

  await test.step("the CJI3 filters: by what became of the line, and by search", async () => {
    await page.getByLabel("What became of it").selectOption("none");
    await page.getByRole("button", { name: "Apply filters" }).click();
    await expect(page.getByText("No line matches these filters.")).toBeVisible();
    await page.getByLabel("What became of it").selectOption("paid");
    await page.getByLabel("Search").fill("in-1");
    await page.getByRole("button", { name: "Apply filters" }).click();
    await expect(page.getByText("1 line matches the filters (among all lines).")).toBeVisible();
    await expect(page.getByText("Matched: invoice Paid")).toBeVisible();
    await page.getByRole("link", { name: "Clear filters" }).click();
    await expect(page.getByRole("link", { name: "Clear filters" })).toHaveCount(0);
  });

  await test.step("the Payment Table counts it, and downloads", async () => {
    // the owner's layout (2026-11-23): a tab per JDA, each vendor and its projects, the sheet's columns
    await page.goto("/payments?jda=jda1");
    await expect(page.getByRole("navigation", { name: "JDA" }).getByRole("link", { name: "JDA 1" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    // one table per partner; the project codes were stand-ins, so the row is the partner's month
    await expect(page.getByText("IBM", { exact: true }).first()).toBeVisible(); // the partner's table
    const row = page.getByRole("row", { name: /IBM-2608/ });
    await expect(row).toContainText("Aug 2026");
    await expect(row).toContainText("2,000.00"); // PT amount
    await expect(row).toContainText("2,160.00"); // with 8% tax
    await expect(row).toContainText("1,080.00"); // invoiced, and paid as CJI3 shows it; and remaining
    await expect(row).toContainText("MVP 1: Data lake");
    await expect(page.getByRole("row", { name: /Total for IBM/ })).toContainText("2,160.00");
    const csv = await page.request.get("/payments/export?jda=jda1&format=csv");
    expect(csv.status()).toBe(200);
    const text = await csv.text();
    expect(text).toContain("IBM-2608,2026-08,IBM,");
    expect(text).toContain("Total Amt Invoiced,Remaining,MVP");
    expect(text).toContain("MVP 1: Data lake");
    const xlsx = await page.request.get("/payments/export?jda=jda1&format=xlsx");
    expect(xlsx.headers()["content-disposition"]).toContain("payment-table-jda1.xlsx");
    expect((await xlsx.body()).subarray(0, 2).toString()).toBe("PK"); // a real workbook
  });

  await test.step("a Paid invoice is locked, and everything is in the audit log", async () => {
    await page.goto("/invoices?status=paid");
    await page.getByRole("link", { name: "IN-1" }).click();
    await expect(
      page.getByText("This invoice is Paid: its amounts, month and project come from CJI3 and are locked."),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Delete" })).toHaveCount(0);
    await page.goto("/audit");
    await expect(page.getByRole("link", { name: "Invoice IN-1" }).first()).toBeVisible();
    await expect(page.getByText("Project AA").first()).toBeVisible();
  });

  await test.step("undo the match: the invoice is no longer Paid", async () => {
    await page.goto("/cji3?show=all");
    await page.getByRole("button", { name: "Undo match" }).click();
    await expect(page.getByRole("cell", { name: "No invoice with this Reference" })).toBeVisible();
    await page.goto("/invoices?status=approved");
    await expect(page.getByRole("link", { name: "IN-1" })).toBeVisible();
  });
});
