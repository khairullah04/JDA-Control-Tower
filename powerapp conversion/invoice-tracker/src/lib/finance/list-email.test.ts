import { describe, expect, it } from "vitest";
import {
  autoMapping,
  listFileExpiry,
  listFileLastDay,
  cannotSend,
  inJda,
  isWebLink,
  itemsFrom,
  notFound,
  numberKey,
  parseProofs,
  rowsFromSheet,
  sameInvoice,
  selectionTotals,
} from "./list";
import { addresses, emailHtml, emlFile, escHtml, mailtoLink, subjectFor } from "./email";

// Invoices from the Microsoft List and the approval-request email: the column mapping, the proof links
// (web addresses only), what is missing, the selection, the HTML (escaped, totals, links by label) and
// the .eml. Ported from the previous system's list-email.test.mjs, assertions unchanged; the amount with
// its currency in front (JDAM-09) and the address list are new.
const HEAD = [
  "ID",
  "Invoice Number",
  "Vendor",
  "Invoice Amount",
  "Currency",
  "Description",
  "JDA",
  "Supporting Documents",
  "Created By",
];
const sheet = (...rows: string[][]) => [{ name: "Sheet1", rows: [["Invoices (List export)"], HEAD, ...rows] }];

describe("the Microsoft List", () => {
  it("reads the project and the invoice date (owner, 2026-12-08); a date that could be read two ways is not guessed", () => {
    const head = [
      "Invoice Number",
      "Vendor",
      "Project",
      "Invoice Date",
      "Amount",
      "Currency",
      "Description",
      "JDA",
      "Docs",
    ];
    const read = (...dates: string[]) => {
      const { headers, rows } = rowsFromSheet([
        {
          name: "L",
          rows: [
            head,
            ...dates.map((d, i) => [`INV-${i}`, "IBM", "aa", d, "100.00", "MYR", "x", "JDA 1", "https://sp.com/a.pdf"]),
          ],
        },
      ]);
      const mapping = autoMapping(headers, rows);
      return { mapping, items: itemsFrom(rows, mapping) };
    };
    const { mapping, items } = read("03/11/2026", "14/11/2026", "2026-11-05", "");
    expect([mapping.project, mapping.invoiceDate]).toEqual(["Project", "Invoice Date"]);
    // 14/11 proves day first for the whole column
    expect(items.map((i) => [i.project, i.invoiceDate, i.missing])).toEqual([
      ["aa", "2026-11-03", []],
      ["aa", "2026-11-14", []],
      ["aa", "2026-11-05", []],
      ["aa", "", ["Invoice date"]],
    ]);
    // every date could be either: not guessed, the person is asked to write it plainly
    expect(read("03/11/2026").items[0].missing).toEqual([
      'Invoice date ("03/11/2026" could be day or month first: please write it as YYYY-MM-DD in the List)',
    ]);
    expect(read("2026-13-45").items[0].missing).toEqual(['Invoice date ("2026-13-45" is not a date)']);
  });

  it("finds the columns automatically: by name, then by what a column holds; nothing is asked", () => {
    const { headers, rows } = rowsFromSheet(
      sheet(["7", "INV-1", "IBM", "1,000.00", "USD", "Sept", "JDA 1", "", "aina"]),
    );
    expect([headers.length, rows.length, rows[0]["Invoice Number"]]).toEqual([9, 1, "INV-1"]);
    expect(autoMapping(headers, rows)).toEqual({
      invoiceNo: "Invoice Number",
      partner: "Vendor",
      amount: "Invoice Amount",
      amountWithTax: "",
      currency: "Currency",
      description: "Description",
      jda: "JDA",
      proofs: "Supporting Documents",
      project: "",
      invoiceDate: "",
      id: "ID",
    });
    // other wordings: names containing a telling word
    expect(
      autoMapping([
        "Title",
        "Supplier Name",
        "Total Payable (incl. tax)",
        "Curr.",
        "Scope of work",
        "JDA No",
        "Attachments link",
      ]),
    ).toEqual({
      invoiceNo: "Title",
      partner: "Supplier Name",
      amount: "Total Payable (incl. tax)", // the only amount column: the amount, as it always was
      amountWithTax: "",
      currency: "Curr.",
      description: "Scope of work",
      jda: "JDA No",
      proofs: "Attachments link",
      project: "",
      invoiceDate: "",
      id: "",
    });
    // names that say nothing: found from the values
    const odd = [
      { A: "X-1", B: "https://sp.com/a.pdf", C: "MYR", D: "JDA 2", E: "12,500.00" },
      { A: "X-2", B: "https://sp.com/b.pdf", C: "USD", D: "JDA 1", E: "800" },
    ];
    const m = autoMapping(["A", "B", "C", "D", "E"], odd);
    expect([m.proofs, m.currency, m.jda, m.amount]).toEqual(["B", "C", "D", "E"]);
    expect(notFound(autoMapping(["Nothing"], []))).toEqual([
      "Invoice No.",
      "Partner",
      "Project",
      "Invoice date",
      "Amount",
      "Currency",
      "Description",
      "JDA",
      "Supporting documents",
    ]);
  });

  it('keeps http(s) proof links only: label | url, [label](url), "url, description" and Hyperlink objects', () => {
    expect([
      isWebLink("https://x.sharepoint.com/a"),
      isWebLink("http://a.b"),
      isWebLink("javascript:alert(1)"),
      isWebLink("ftp://a"),
      isWebLink("not a url"),
      isWebLink(""),
    ]).toEqual([true, true, false, false, false, false]);
    expect(
      parseProofs(
        "Timesheet | https://a.com/t.pdf\n[DO](https://a.com/do)\nhttps://a.com/bare;javascript:alert(1)\nhttps://sp.com/x.pdf, Delivery note",
      ),
    ).toEqual([
      { label: "Timesheet", url: "https://a.com/t.pdf" },
      { label: "DO", url: "https://a.com/do" },
      { label: "", url: "https://a.com/bare" },
      { label: "Delivery note", url: "https://sp.com/x.pdf" },
    ]);
    expect(parseProofs({ Url: "https://sp.com/y", Description: "https://sp.com/y" })).toEqual([
      { label: "", url: "https://sp.com/y" },
    ]);
    expect(parseProofs({ Url: "javascript:x", Description: "bad" })).toEqual([]);
  });

  it("reads amounts in their own currency, and says what each item is missing, in words", () => {
    const { headers, rows } = rowsFromSheet(
      sheet(
        ["1", "INV-1", "IBM", "USD 1,250.50", "usd", "Sept work", "JDA 1", "TS | https://a.com/ts", ""],
        ["2", "", "TAI", "n/a", "", "", "JDA 2", "", ""],
      ),
    );
    const m = autoMapping(headers, rows);
    const [a, b] = itemsFrom(rows, m);
    expect([a.key, a.amountMinor, a.currency, a.missing]).toEqual(["1", 125050, "USD", []]);
    expect(b.missing).toEqual([
      "Invoice No.",
      'Amount ("n/a" is not a number)',
      "Currency",
      "Description",
      "Supporting documents",
    ]);
    expect([
      inJda(a, "JDA 1", m),
      inJda(b, "JDA 1", m),
      inJda(b, "jda2", m),
      inJda(b, "JDA 1", { ...m, jda: "" }),
    ]).toEqual([true, false, true, true]);
  });

  it('reads "RM 1,234.50": the currency written in front of an amount counts when the row has none (JDAM-09)', () => {
    const { headers, rows } = rowsFromSheet(
      sheet(
        ["1", "INV-1", "IBM", "RM 1,234.50", "", "Sept", "JDA 1", "https://a.com/ts", ""],
        ["2", "INV-2", "IBM", "usd 800", "", "Oct", "JDA 1", "https://a.com/ts", ""],
        ["3", "INV-3", "IBM", "RM 10.00", "SGD", "Nov", "JDA 1", "https://a.com/ts", ""],
      ),
    );
    const items = itemsFrom(rows, autoMapping(headers, rows));
    expect(items.map((i) => [i.amountMinor, i.currency, i.missing])).toEqual([
      [123450, "MYR", []],
      [80000, "USD", []],
      [1000, "SGD", []], // the List's own currency column wins
    ]);
    // a column of such amounts is still recognised as the amount
    const odd = [
      { A: "X-1", B: "RM 12,500.00" },
      { A: "X-2", B: "RM 800.00" },
    ];
    expect(autoMapping(["A", "B"], odd).amount).toBe("B");
  });

  it("knows an invoice already in the tracker by its List id, or by JDA + partner + number (JDAM-06)", () => {
    const item = { listId: "7", partner: "IBM", invoiceNo: "inv 001" };
    const inv = (over: object) => ({ jdaId: "jda1", partner: "IBM", invoiceNo: "INV001", ...over });
    expect([
      sameInvoice(item, "jda1", inv({})), // spaces and capitals do not count
      sameInvoice(item, "jda1", inv({ partner: "TAI" })), // another partner's invoice with the same number
      sameInvoice(item, "jda2", inv({})), // another JDA's
      sameInvoice(item, "jda1", inv({ deletedAt: "2026-01-01" })),
      sameInvoice(item, "jda1", inv({ invoiceNo: "RENAMED", listItemId: "7" })), // renamed since: still that item
      sameInvoice({ ...item, listId: "" }, "jda1", inv({ invoiceNo: "X", listItemId: "" })), // no id is not a match
      sameInvoice({ listId: "", partner: "", invoiceNo: "" }, "jda1", inv({ partner: "", invoiceNo: "" })),
    ]).toEqual([true, false, false, false, true, false, false]);
    expect(numberKey(" inv - 0 1 ")).toBe("INV-01");
    // every field must be complete before an invoice goes to the Project Lead (owner, 2026-11-20)
    expect(cannotSend({ invoiceNo: "", partner: "IBM", amountMinor: null })).toEqual([
      "Invoice No.",
      "Amount",
      "Currency",
      "Description",
      "Supporting documents",
    ]);
    const complete = {
      invoiceNo: "A",
      partner: "IBM",
      amountMinor: 100,
      amountText: "1.00",
      currency: "MYR",
      description: "Sept",
      jda: "JDA 1",
      proofs: [{ label: "Invoice", url: "https://sp.com/a.pdf" }],
    };
    expect(cannotSend({ ...complete, missing: [] })).toEqual([]);
    expect(cannotSend({ ...complete, amountMinor: 0, missing: [] })).toEqual(["Amount (it must be more than zero)"]);
  });

  it("totals a selection per currency (mixed currencies are never added together)", () => {
    const items = [
      { key: "a", amountMinor: 100000, currency: "MYR" },
      { key: "b", amountMinor: 5000, currency: "USD" },
      { key: "c", amountMinor: 25050, currency: "MYR" },
      { key: "d", amountMinor: null, currency: "MYR" },
    ];
    const t = selectionTotals(items, new Set(["a", "b", "c", "d"]));
    expect([t.count, t.byCurrency]).toEqual([
      4,
      [
        { currency: "MYR", minor: 125050 },
        { currency: "USD", minor: 5000 },
      ],
    ]);
    expect(selectionTotals(items, new Set()).count).toEqual(0);
  });
});

describe("the approval email", () => {
  it("shows both amounts, and both totals, when the List gives the amount with tax", () => {
    const html = emailHtml({
      jdaName: "JDA 1",
      items: [
        {
          invoiceNo: "A",
          partner: "IBM",
          description: "x",
          amountMinor: 1000000,
          withTaxMinor: 1080000,
          currency: "MYR",
        },
        { invoiceNo: "B", partner: "IBM", description: "y", amountMinor: 50000, withTaxMinor: 54000, currency: "MYR" },
      ],
    });
    expect(html).toContain("Amount before tax");
    expect(html).toContain("Amount with tax");
    expect(html).toContain("MYR 10,500.00"); // total before tax
    expect(html).toContain("MYR 11,340.00"); // total with tax
    const one = emailHtml({
      jdaName: "JDA 1",
      items: [{ invoiceNo: "A", partner: "IBM", description: "x", amountMinor: 1, currency: "MYR" }],
    });
    expect(one).not.toContain("Amount with tax");
    // a formal close, signed with the full name and designation (owner, 2026-11-20)
    const signed = emailHtml({
      jdaName: "JDA 1",
      items: [{ invoiceNo: "A", partner: "IBM", description: "x", amountMinor: 1, currency: "MYR" }],
      recipient: "Puan Ina",
      sender: "Khairullah Khairul Hisyam",
      senderTitle: "Executive, JDA Programme",
    });
    expect(signed).toContain("Dear Puan Ina,");
    expect(signed).toContain("please do not hesitate to contact me");
    expect(signed).toContain("Yours sincerely,<br><br><b>Khairullah Khairul Hisyam</b><br>Executive, JDA Programme");
    expect(signed).not.toContain("Best regards");
  });

  it('escapes text, numbers rows, totals per currency, links by label or "Document n", never a raw address', () => {
    const html = emailHtml({
      jdaName: "JDA 1",
      items: [
        {
          invoiceNo: "INV-1<script>",
          partner: 'A & B "Co"',
          description: "<img src=x onerror=alert(1)>",
          amountMinor: 100000,
          currency: "MYR",
          proofs: [
            { label: "Timesheet", url: "https://a.com/t?x=1&y=2" },
            { label: "", url: "https://a.com/second" },
          ],
        },
        { invoiceNo: "INV-2", partner: "IBM", description: "Sept", amountMinor: 50050, currency: "MYR", proofs: [] },
        { invoiceNo: "INV-3", partner: "IBM", description: "USD one", amountMinor: 1000, currency: "USD", proofs: [] },
      ],
    });
    expect(html).not.toMatch(/<script>|<img src=x/);
    expect(html).toMatch(/INV-1&lt;script&gt;/);
    expect(html).toMatch(/A &amp; B &quot;Co&quot;/);
    expect(html).toMatch(/<a href="https:\/\/a\.com\/t\?x=1&amp;y=2"[^>]*>Timesheet<\/a>/);
    expect(html).toMatch(/>Document 2<\/a>/);
    expect(html.replace(/href="[^"]*"/g, "")).not.toMatch(/https?:\/\//); // no raw address shown as text
    expect(html).toMatch(/TOTAL<\/td><td[^>]*>MYR 1,500\.50<br>USD 10\.00<\/td>/);
    expect(html).not.toMatch(/display:\s*(flex|grid)|<link|<style/); // Outlook-safe: tables and inline styles only
    expect(html).toMatch(/background-color:#013d39/);
    expect(escHtml(`<'">&`)).toEqual("&lt;&#39;&quot;&gt;&amp;");
  });

  it("makes the subject, the .eml (an unsent draft for Outlook) and the mailto link", () => {
    const subject = subjectFor("JDA 2", 3, new Date(2026, 9, 22));
    expect(subject).toEqual("[JDA 2] Invoice Approval Request – 3 invoices – 22/10/2026");
    expect(subjectFor("JDA 2", 1, new Date(2026, 0, 5))).toEqual(
      "[JDA 2] Invoice Approval Request – 1 invoice – 05/01/2026",
    );
    const eml = emlFile({ to: "lead@x.com", cc: "a@x.com\r\nBcc: evil@x.com", subject, html: "<p>Hi ✓</p>" });
    const [head, body] = eml.split("\r\n\r\n");
    const lines = head.split("\r\n");
    expect(lines[0]).toEqual("X-Unsent: 1");
    expect(lines).toContain("Content-Type: text/html; charset=utf-8");
    expect(lines).toContain("To: lead@x.com");
    expect(lines).toContain("Cc: a@x.com Bcc: evil@x.com"); // a line break in a field cannot add a header
    expect(lines.some((l) => /^Bcc:/.test(l))).toBe(false);
    expect(lines.find((l) => l.startsWith("Subject:"))).toMatch(/^Subject: =\?UTF-8\?B\?.+\?=$/);
    expect(Buffer.from(body.replace(/\r\n/g, ""), "base64").toString("utf8")).toEqual("<p>Hi ✓</p>");
    expect(emlFile({ subject: "s", html: "" })).not.toContain("Cc:"); // blank recipients for now: no Cc line
    const mt = mailtoLink({ to: "", cc: "", subject });
    expect(mt).toMatch(/^mailto:\?subject=/);
    expect(mt).not.toMatch(/body=/);
    expect(addresses("lead@x.com; pm@x.com, , a@x.com")).toEqual(["lead@x.com", "pm@x.com", "a@x.com"]);
  });
});

it("a List with both amounts: before tax is the amount, with tax is read too, and checked", () => {
  const head = ["ID", "Invoice Number", "Vendor", "Amount before tax", "Amount with tax", "JDA", "Currency"];
  const { headers, rows } = rowsFromSheet([
    {
      rows: [
        head,
        ["1", "INV-1", "IBM", "10,000.00", "10,800.00", "JDA 1", "MYR"],
        ["2", "INV-2", "IBM", "500.00", "", "JDA 1", "MYR"],
        ["3", "INV-3", "IBM", "500.00", "450.00", "JDA 1", "MYR"],
      ],
    },
  ]);
  const map = autoMapping(headers, rows);
  expect([map.amount, map.amountWithTax]).toEqual(["Amount before tax", "Amount with tax"]);
  const [a, b, c] = itemsFrom(rows, map);
  expect([a.amountMinor, a.withTaxMinor, a.missing.includes("Amount with tax")]).toEqual([1000000, 1080000, false]);
  expect(b.missing).toContain("Amount with tax");
  expect(c.missing).toContain("Amount with tax (it is less than the amount before tax)");
  // other names for the two columns
  const m2 = autoMapping(["Invoice No", "Vendor", "Amount (excl. SST)", "Amount (incl. SST)", "JDA"]);
  expect([m2.amount, m2.amountWithTax]).toEqual(["Amount (excl. SST)", "Amount (incl. SST)"]);
});

it("currency symbols are read as their codes, so one currency is one total", () => {
  const { headers, rows } = rowsFromSheet([
    {
      rows: [
        ["Invoice Number", "Vendor", "Invoice Amount", "Currency", "Description", "JDA"],
        ["A", "BFL", "270,085.00", "€", "x", "JDA 1"],
        ["B", "BFL", "277,605.00", "EUR", "y", "JDA 1"],
        ["C", "BFL", "€ 1,000.00", "", "z", "JDA 1"],
        ["D", "IBM", "RM 500.00", "", "w", "JDA 1"],
        ["E", "IBM", "US$ 20.00", "", "v", "JDA 1"],
        ["F", "IBM", "5.00", "Dollars", "u", "JDA 1"],
      ],
    },
  ]);
  const items = itemsFrom(rows, autoMapping(headers, rows));
  expect(items.map((i) => i.currency)).toEqual(["EUR", "EUR", "EUR", "MYR", "USD", "DOLLARS"]);
  expect(items[5].missing).toContain('Currency ("DOLLARS" is not a currency code)');
  const html = emailHtml({
    jdaName: "JDA 1",
    items: items.slice(0, 2).map((i) => ({ ...i, proofs: [] })),
  });
  expect(html).toContain("EUR 547,690.00"); // one total, not two
});

it("an uploaded List file is kept until the end of Sunday, Malaysia time; a Sunday upload is the new week's", () => {
  const until = (iso: string) => [listFileExpiry(iso), listFileLastDay(iso)];
  // Thursday 19/11/2026, 10:00 in Malaysia: kept through Sunday 22/11 (cleared at Monday 00:00 MYT = Sunday 16:00 UTC)
  expect(until("2026-11-19T02:00:00Z")).toEqual(["2026-11-22T16:00:00.000Z", "22/11/2026"]);
  // Sunday 22/11, 07:30 and 23:59 in Malaysia: the new week's file, kept through Sunday 29/11
  expect(until("2026-11-21T23:30:00Z")).toEqual(["2026-11-29T16:00:00.000Z", "29/11/2026"]);
  expect(until("2026-11-22T15:59:00Z")).toEqual(["2026-11-29T16:00:00.000Z", "29/11/2026"]);
  // Monday 23/11, 00:00 in Malaysia (still Sunday in UTC): kept through Sunday 29/11
  expect(until("2026-11-22T16:00:00Z")).toEqual(["2026-11-29T16:00:00.000Z", "29/11/2026"]);
});
