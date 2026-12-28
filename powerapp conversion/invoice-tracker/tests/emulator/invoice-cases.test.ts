import { beforeEach, describe, expect, it } from "vitest";
import { FinanceError } from "@/lib/data/base";
import { confirmPaid, deleteImport, importCji3, linkLine, listLines } from "@/lib/data/cji3";
import { createProject, listProjects } from "@/lib/data/projects";
import {
  createRecord,
  createRecords,
  getRecord,
  listRecords,
  removeRecord,
  restoreRecord,
  updateRecord,
} from "@/lib/data/records";
import { moveStage, stageHistory } from "@/lib/data/stages";
import { paymentTable } from "@/lib/finance/core";
import { ACTOR, cji3File, cji3Line, clearDatabase, invoice, projects } from "./helpers";

// The invoice tracker's test cases (owner, 2026-12-09: "as many as you can … both positive and negative … covers
// the entirety of the system"). INV-P: what must work; INV-N: what must be refused, and how. On the emulator.
// The invoice used throughout: JDA 3 project CA, IBM, INV-CA-101, 1 Sep 2026, RM 1,000.00 + 8% tax.
const LEAD = "lead@petronas.com";
const refusal = async (work: Promise<unknown>): Promise<FinanceError> => {
  try {
    await work;
  } catch (e) {
    if (e instanceof FinanceError) return e;
    throw e;
  }
  throw new Error("expected a refusal");
};
const why = async (work: Promise<unknown>) => {
  const e = await refusal(work);
  return [e.message, ...e.details].join(" | ");
};
const approve = (ids: string[], note = "Approved by the Lead") => moveStage(ids, "to_be_paid", { note }, LEAD);
const upload = (fileName: string, ...rows: string[][]) =>
  importCji3({ group: "jda3", fileName, sheets: cji3File(...rows) }, ACTOR);

describe("invoice tracker: positive cases", () => {
  beforeEach(clearDatabase);

  it("INV-P01 a MYR invoice: 8% tax added, Pending at Received, its month from the invoice date", async () => {
    const { ca } = await projects();
    const r = await createRecord("entry", invoice(ca.id), ACTOR);
    expect([r.status, r.stage, r.month, r.netMinor, r.grossMinor, r.grossMyrMinor]).toEqual([
      "pending",
      "received",
      "2026-09",
      100000,
      108000,
      108000,
    ]);
  });

  it("INV-P02 a USD invoice needs no rate: it stays in USD, and its MYR comes later from CJI3", async () => {
    const { ca } = await projects();
    const r = await createRecord("entry", invoice(ca.id, { currency: "USD", amount: "1000" }), ACTOR);
    expect([r.currency, r.netMinor, r.grossMinor, r.grossMyrMinor, r.rate]).toEqual(["USD", 100000, 108000, 0, null]);
  });

  it("INV-P03 a yen invoice has no decimals: 1,000 yen is stored as 1000", async () => {
    const { ca } = await projects();
    const r = await createRecord("entry", invoice(ca.id, { currency: "JPY", amount: "1,000" }), ACTOR);
    expect([r.netMinor, r.grossMinor]).toEqual([1000, 1080]);
  });

  it("INV-P04 a tax rate of 0% and an explicit payment month are kept", async () => {
    const { ca } = await projects();
    const r = await createRecord("entry", invoice(ca.id, { taxRate: "0", month: "2026-10" }), ACTOR);
    expect([r.taxRateBps, r.grossMinor, r.month]).toEqual([0, 100000, "2026-10"]);
  });

  it("INV-P05 every optional field is kept: posting and due dates, link, vendor, description, remarks", async () => {
    const { ca } = await projects();
    const r = await createRecord(
      "entry",
      invoice(ca.id, {
        postingDate: "2026-09-10",
        dueDate: "2026-10-01",
        fileUrl: "https://petronas.sharepoint.com/inv.pdf",
        vendor: "IBM Malaysia",
        description: "September services",
        remarks: "Second half of the PO",
      }),
      ACTOR,
    );
    expect(r).toMatchObject({
      postingDate: "2026-09-10",
      dueDate: "2026-10-01",
      fileUrl: "https://petronas.sharepoint.com/inv.pdf",
      vendor: "IBM Malaysia",
      description: "September services",
      remarks: "Second half of the PO",
    });
  });

  it("INV-P06 the vendor is the partner unless one is given", async () => {
    const { ca } = await projects();
    expect((await createRecord("entry", invoice(ca.id), ACTOR)).vendor).toBe("IBM");
  });

  it("INV-P07 an edit changes only what was sent; an approved invoice that is edited goes back to Pending", async () => {
    const { ca } = await projects();
    const r = await createRecord("entry", invoice(ca.id), ACTOR);
    await approve([r.id]);
    const edited = await updateRecord("entry", r.id, { amount: "1200" }, ACTOR);
    expect([edited.netMinor, edited.partner, edited.stage, edited.status]).toEqual([
      120000,
      "IBM",
      "pending_lead",
      "pending",
    ]);
    expect((await stageHistory(r.id)).at(-1)).toMatchObject({
      to: "pending_lead",
      note: expect.stringMatching(/approve it again/),
    });
  });

  it("INV-P08 a delete only hides the invoice; restoring brings it back as it was", async () => {
    const { ca } = await projects();
    const r = await createRecord("entry", invoice(ca.id), ACTOR);
    await removeRecord("entry", r.id, ACTOR);
    expect(await listRecords("entry", { jdaId: "jda3" })).toEqual([]);
    expect((await listRecords("entry", { jdaId: "jda3", deleted: true })).map((x) => x.id)).toEqual([r.id]);
    await restoreRecord("entry", r.id, ACTOR);
    expect((await listRecords("entry", { jdaId: "jda3" }))[0]).toMatchObject({ id: r.id, invoiceNo: "INV-CA-101" });
  });

  it("INV-P09 approve several invoices at once (bulk), each with its history line", async () => {
    const { ca } = await projects();
    const a = await createRecord("entry", invoice(ca.id), ACTOR);
    const b = await createRecord("entry", invoice(ca.id, { invoiceNo: "INV-CA-102" }), ACTOR);
    const out = await approve([a.id, b.id, a.id]); // a twice: moved once
    expect([out.changed.length, out.refused.length]).toEqual([2, 0]);
    expect(out.changed.every((r) => r.status === "approved")).toBe(true);
    expect((await stageHistory(a.id)).length).toBe(1);
  });

  it("INV-P10 reject several invoices at once with one reason", async () => {
    const { ca } = await projects();
    const a = await createRecord("entry", invoice(ca.id), ACTOR);
    const b = await createRecord("entry", invoice(ca.id, { invoiceNo: "INV-CA-102" }), ACTOR);
    const out = await moveStage([a.id, b.id], "rejected", { note: "Duplicate billing" }, LEAD);
    expect(out.changed.map((r) => r.status)).toEqual(["rejected", "rejected"]);
  });

  it("INV-P11 the validation route: Received -> PM -> Project Lead -> Approved; returned with a reason", async () => {
    const { ca } = await projects();
    const r = await createRecord("entry", invoice(ca.id), ACTOR);
    await moveStage([r.id], "with_pm", {}, ACTOR);
    await moveStage([r.id], "received", { note: "Wrong PO attached" }, ACTOR);
    await moveStage([r.id], "with_pm", {}, ACTOR);
    await moveStage([r.id], "pending_lead", {}, ACTOR);
    await moveStage([r.id], "with_pm", { note: "Check the hours" }, LEAD);
    await moveStage([r.id], "pending_lead", {}, ACTOR);
    await approve([r.id]);
    expect((await stageHistory(r.id)).map((h) => h.to)).toEqual([
      "with_pm",
      "received",
      "with_pm",
      "pending_lead",
      "with_pm",
      "pending_lead",
      "to_be_paid",
    ]);
  });

  it("INV-P12 a rejected invoice is restored to the Project Lead with a reason", async () => {
    const { ca } = await projects();
    const r = await createRecord("entry", invoice(ca.id), ACTOR);
    await moveStage([r.id], "rejected", { note: "Wrong partner" }, LEAD);
    await moveStage([r.id], "pending_lead", { note: "Partner corrected" }, LEAD);
    expect((await getRecord("entry", r.id))?.stage).toBe("pending_lead");
  });

  it("INV-P13 an approved invoice is Paid by its CJI3 line, paying what CJI3 paid in MYR", async () => {
    const { ca } = await projects();
    const r = await createRecord("entry", invoice(ca.id), ACTOR);
    await approve([r.id]);
    await upload("cji3-sep.xlsx", cji3Line({ "Value TranCurr": "1,080.00", "Val/COArea Crcy": "1,080.00" }));
    const paid = await getRecord("entry", r.id);
    expect([paid?.status, paid?.stage, paid?.paidMinor]).toEqual(["paid", "paid", 108000]);
  });

  it("INV-P14 a CJI3 line uploaded before approval waits, and pays the invoice the moment it is approved", async () => {
    const { ca } = await projects();
    const r = await createRecord("entry", invoice(ca.id), ACTOR);
    await upload("cji3-early.xlsx", cji3Line({ "Value TranCurr": "1,080.00", "Val/COArea Crcy": "1,080.00" }));
    expect((await getRecord("entry", r.id))?.status).toBe("pending");
    await approve([r.id]);
    expect((await getRecord("entry", r.id))?.status).toBe("paid");
  });

  it("INV-P15 several invoices saved together, all or none", async () => {
    const { ca, cb } = await projects();
    const saved = await createRecords(
      "entry",
      [invoice(ca.id), invoice(cb.id), invoice(ca.id, { invoiceNo: "INV-CA-102" })],
      ACTOR,
    );
    expect(saved.length).toBe(3);
  });

  it("INV-P16 projects: a code is kept in capitals, per JDA, and the same code may exist in another JDA", async () => {
    await createProject("jda1", "ab", ACTOR);
    await createProject("jda2", "AB", ACTOR);
    expect((await listProjects("jda1")).map((p) => p.name)).toEqual(["AB"]);
    expect((await listProjects("jda2")).map((p) => p.name)).toEqual(["AB"]);
  });

  it("INV-P17 the Payment Table: sanctioned against paid, by partner and month", async () => {
    const { ca } = await projects();
    await createRecord(
      "sanctioned",
      {
        jdaId: "jda3",
        projectId: ca.id,
        partner: "IBM",
        month: "2026-09",
        currency: "MYR",
        amount: "2000",
        taxRate: "8",
      },
      ACTOR,
    );
    const r = await createRecord("entry", invoice(ca.id), ACTOR);
    await approve([r.id]);
    await upload("cji3-pt.xlsx", cji3Line({ "Value TranCurr": "1,080.00", "Val/COArea Crcy": "1,080.00" }));
    const rows = paymentTable(await listRecords("sanctioned"), await listRecords("entry"));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ month: "2026-09" });
  });
});

describe("invoice tracker: negative cases", () => {
  beforeEach(clearDatabase);

  it.each([
    ["no partner", { partner: "" }, "Partner is required"],
    ["no invoice number", { invoiceNo: "" }, "Invoice number is required"],
    ["no invoice date", { documentDate: "" }, "Invoice date must be a valid date"],
    ["an invoice date that does not exist", { documentDate: "2026-02-30" }, "Invoice date must be a valid date"],
    ["an invoice date written day first", { documentDate: "01/09/2026" }, "Invoice date must be a valid date"],
    ["a bad posting date", { postingDate: "soon" }, "Posting date must be a valid date"],
    ["a bad due date", { dueDate: "2026-13-01" }, "Due date must be a valid date"],
    ["a currency that is not a 3-letter code", { currency: "RM" }, "Currency must be a 3-letter code"],
    ["a currency with digits", { currency: "US1" }, "Currency must be a 3-letter code"],
    ["an amount of 0", { amount: "0" }, "Amount must be a positive number"],
    ["a negative amount", { amount: "-50" }, "Amount must be a positive number"],
    ["an amount that is text", { amount: "a lot" }, "Amount must be a positive number"],
    ["a tax rate over 100%", { taxRate: "150" }, "Tax rate must be a percentage between 0 and 100"],
    ["a negative tax rate", { taxRate: "-1" }, "Tax rate must be a percentage between 0 and 100"],
    [
      "a file link that is not a web address",
      { fileUrl: "file://C:/inv.pdf" },
      "File link must start with http:// or https://",
    ],
    ["a script as the file link", { fileUrl: "javascript:alert(1)" }, "File link must start with http:// or https://"],
    ["a payment month that does not exist", { month: "2026-13" }, "Payment month is required, as YYYY-MM"],
    ["a partner over 40 characters", { partner: "P".repeat(41) }, "Partner is too long (40 characters at most)"],
    ["an invoice number over 200 characters", { invoiceNo: "N".repeat(201) }, "too long (200 characters at most)"],
    [
      "a description over 1000 characters",
      { description: "d".repeat(1001) },
      "Description is too long (1000 characters at most)",
    ],
    ["an amount too large to keep exact", { amount: "99999999999999999" }, "Amount is too large"],
  ])("INV-N01 an invoice with %s is refused", async (_case, over, message) => {
    const { ca } = await projects();
    expect(await why(createRecord("entry", invoice(ca.id, over), ACTOR))).toContain(message);
    expect(await listRecords("entry")).toEqual([]); // nothing saved
  });

  it("INV-N02 an invoice for no JDA, no project, a project that does not exist or another JDA's project is refused", async () => {
    const { ca, aa } = await projects();
    expect(await why(createRecord("entry", invoice(ca.id, { jdaId: "" }), ACTOR))).toMatch(/JDA|project/);
    expect(await why(createRecord("entry", invoice("", {}), ACTOR))).toContain("Please select a project");
    expect(await why(createRecord("entry", invoice("jda3_NOPE"), ACTOR))).toMatch(/project/i);
    expect(await why(createRecord("entry", invoice(aa.id), ACTOR))).toContain("not one of JDA 3's");
  });

  it("INV-N03 the same invoice number twice for one project is refused (409), whatever its case or spaces", async () => {
    const { ca } = await projects();
    await createRecord("entry", invoice(ca.id), ACTOR);
    for (const invoiceNo of ["INV-CA-101", "inv-ca-101", " INV-CA-101 ", "INV-CA- 101"])
      expect((await refusal(createRecord("entry", invoice(ca.id, { invoiceNo }), ACTOR))).status).toBe(409);
  });

  it("INV-N04 a batch over 100 records, or with the same invoice twice, saves nothing", async () => {
    const { ca } = await projects();
    const many = Array.from({ length: 101 }, (_, i) => invoice(ca.id, { invoiceNo: `INV-${i}` }));
    expect(await why(createRecords("entry", many, ACTOR))).toContain("At most 100 records at a time");
    expect(await why(createRecords("entry", [invoice(ca.id), invoice(ca.id)], ACTOR))).toContain("appears twice");
    expect(await listRecords("entry")).toEqual([]);
  });

  it("INV-N05 editing, deleting or restoring an invoice that does not exist is refused", async () => {
    expect(await why(updateRecord("entry", "gone", { amount: "1" }, ACTOR))).toContain("no longer exists");
    expect(await why(removeRecord("entry", "gone", ACTOR))).toContain("no longer exists");
    expect(await why(restoreRecord("entry", "gone", ACTOR))).toContain("no longer exists");
  });

  it("INV-N06 a deleted invoice cannot be edited, nor moved until it is restored", async () => {
    const { ca } = await projects();
    const r = await createRecord("entry", invoice(ca.id), ACTOR);
    await removeRecord("entry", r.id, ACTOR);
    expect(await why(updateRecord("entry", r.id, { amount: "1" }, ACTOR))).toContain("no longer exists");
    expect((await approve([r.id])).refused[0].why).toContain("Restore it first");
  });

  it("INV-N07 an edit with a bad value is refused and changes nothing", async () => {
    const { ca } = await projects();
    const r = await createRecord("entry", invoice(ca.id), ACTOR);
    expect(await why(updateRecord("entry", r.id, { amount: "-1" }, ACTOR))).toContain(
      "Amount must be a positive number",
    );
    expect((await getRecord("entry", r.id))?.netMinor).toBe(100000);
  });

  it("INV-N08 an edit made on a stale page cannot overwrite someone else's change (409)", async () => {
    const { ca } = await projects();
    const r = await createRecord("entry", invoice(ca.id), ACTOR);
    await updateRecord("entry", r.id, { remarks: "first" }, ACTOR);
    const e = await refusal(
      updateRecord("entry", r.id, { remarks: "second" }, ACTOR, { expectedUpdatedAt: r.updatedAt }),
    );
    expect(e.status).toBe(409);
  });

  it.each([
    ["Undo approval with no reason", "to_be_paid", "pending_lead", "", /Please give a reason/],
    ["Reject with no reason", "received", "rejected", "", /Please give a reason/],
    ["a person marking it Paid", "to_be_paid", "paid", "Paid by hand", /cannot be moved to Paid/],
    ["approving a rejected invoice straight away", "rejected", "to_be_paid", "ok", /cannot be moved to/],
    ["sending a Pending invoice back to intake from the Lead", "pending_lead", "received", "x", /cannot be moved to/],
    ["a stage that does not exist", "received", "done", "", /Unknown stage/],
  ])("INV-N09 %s is refused", async (_case, from, to, note, message) => {
    const { ca } = await projects();
    const r = await createRecord("entry", invoice(ca.id), ACTOR);
    if (from === "to_be_paid") await approve([r.id]);
    if (from === "rejected") await moveStage([r.id], "rejected", { note: "No" }, LEAD);
    if (from === "pending_lead") {
      await moveStage([r.id], "with_pm", {}, ACTOR);
      await moveStage([r.id], "pending_lead", {}, ACTOR);
    }
    const out = await moveStage([r.id], to, { note }, LEAD);
    expect(out.changed).toEqual([]);
    expect(out.refused[0].why).toMatch(message);
  });

  it("INV-N10 an invoice that does not exist is reported, not fatal, in a bulk move; the others still move", async () => {
    const { ca } = await projects();
    const r = await createRecord("entry", invoice(ca.id), ACTOR);
    const out = await approve(["gone", r.id]);
    expect([out.changed.length, out.refused[0].why]).toEqual([1, "That invoice no longer exists."]);
  });

  it("INV-N11 an incomplete invoice (a draft with gaps) cannot be approved until it is completed", async () => {
    const { ca } = await projects();
    const r = await createRecord(
      "entry",
      invoice(ca.id, { invoiceNo: "INV-D-1", documentDate: "", draft: true }),
      ACTOR,
    );
    expect(r.missing).toContain("Invoice date must be a valid date");
    expect((await approve([r.id])).refused[0].why).toMatch(/incomplete/);
    await updateRecord("entry", r.id, { documentDate: "2026-09-01" }, ACTOR);
    expect((await approve([r.id])).changed).toHaveLength(1);
  });

  it("INV-N12 a Paid invoice cannot be deleted, and its amount cannot change", async () => {
    const { ca } = await projects();
    const r = await createRecord("entry", invoice(ca.id), ACTOR);
    await approve([r.id]);
    await upload("cji3-paid.xlsx", cji3Line({ "Value TranCurr": "1,080.00", "Val/COArea Crcy": "1,080.00" }));
    expect(await why(removeRecord("entry", r.id, ACTOR))).toContain("Please undo the match first");
    await refusal(updateRecord("entry", r.id, { amount: "5000" }, ACTOR));
    expect((await getRecord("entry", r.id))?.netMinor).toBe(100000);
  });

  it.each([
    ["an empty code", "", "A project code is 1 to 20 letters"],
    ["a code with a slash", "A/B", "A project code is 1 to 20 letters"],
    ["a code over 20 characters", "X".repeat(21), "A project code is 1 to 20 letters"],
  ])("INV-N13 a project with %s is refused", async (_case, code, message) => {
    expect(await why(createProject("jda1", code, ACTOR))).toContain(message);
  });

  it("INV-N14 a project code already in the JDA, or a JDA that does not exist, is refused", async () => {
    await createProject("jda1", "AA", ACTOR);
    expect(await why(createProject("jda1", "aa", ACTOR))).toContain("JDA 1 already has a project AA");
    expect(await why(createProject("jda9", "AA", ACTOR))).toContain("Please select a JDA");
  });

  it("INV-N15 a CJI3 upload with no file group, or a file that is not CJI3, is refused and saves nothing", async () => {
    expect(await why(importCji3({ group: "", fileName: "x.xlsx", sheets: cji3File() }, ACTOR))).toContain(
      "Please select which file this is",
    );
    expect(
      await why(
        importCji3(
          {
            group: "jda3",
            fileName: "x.xlsx",
            sheets: [
              {
                name: "S",
                rows: [
                  ["Invoice", "Amount"],
                  ["1", "2"],
                ],
              },
            ],
          },
          ACTOR,
        ),
      ),
    ).toContain("This is not a CJI3 file");
    expect(await listLines("jda3")).toEqual([]);
  });

  it("INV-N16 CJI3 amounts must agree to the sen: one sen more waits for a person", async () => {
    const { ca } = await projects();
    const r = await createRecord("entry", invoice(ca.id), ACTOR);
    await approve([r.id]);
    await upload("cji3-sen.xlsx", cji3Line({ "Value TranCurr": "1,080.01", "Val/COArea Crcy": "1,080.01" }));
    expect((await getRecord("entry", r.id))?.status).toBe("approved");
    expect((await listLines("jda3"))[0].matchState).toBe("amount_differs");
  });

  it("INV-N17 a CJI3 line naming another vendor does not pay the invoice by itself", async () => {
    const { ca } = await projects();
    const r = await createRecord("entry", invoice(ca.id), ACTOR);
    await approve([r.id]);
    await upload(
      "cji3-vendor.xlsx",
      cji3Line({ Name: "TriCipta AI - CA(AFED)", "Value TranCurr": "1,080.00", "Val/COArea Crcy": "1,080.00" }),
    );
    expect((await getRecord("entry", r.id))?.status).toBe("approved");
    expect((await listLines("jda3"))[0].matchState).toBe("vendor_differs");
  });

  it("INV-N18 a line that pays no invoice is left to match by hand", async () => {
    await projects();
    await upload("cji3-orphan.xlsx", cji3Line({ Reference: "INV-X-99" }));
    expect(["none", "ambiguous"]).toContain((await listLines("jda3"))[0].matchState);
  });

  it("INV-N19 matching by hand: a missing line or invoice is refused; Confirm Paid needs a matched, approved invoice", async () => {
    const { ca } = await projects();
    const r = await createRecord("entry", invoice(ca.id), ACTOR);
    await upload("cji3-hand.xlsx", cji3Line({ Reference: "INV-X-99" }));
    const [line] = await listLines("jda3");
    expect(await why(linkLine("gone", r.id, ACTOR))).toContain("That CJI3 line no longer exists");
    expect(await why(linkLine(line.id, "gone", ACTOR))).toContain("That invoice no longer exists");
    expect(await why(confirmPaid("gone", "", ACTOR))).toContain("That invoice no longer exists");
    expect(await why(confirmPaid(r.id, "", ACTOR))).toMatch(/No CJI3 line is matched|not approved yet/);
  });

  it("INV-N20 deleting a CJI3 upload that does not exist is refused", async () => {
    expect(await why(deleteImport("gone", ACTOR))).toContain("That upload no longer exists");
  });

  it("INV-N21 a sanctioned amount with no month, no partner or a zero amount is refused", async () => {
    const { ca } = await projects();
    const base = {
      jdaId: "jda3",
      projectId: ca.id,
      partner: "IBM",
      month: "2026-09",
      currency: "MYR",
      amount: "100",
      taxRate: "8",
    };
    expect(await why(createRecord("sanctioned", { ...base, month: "" }, ACTOR))).toContain(
      "Month is required, as YYYY-MM",
    );
    expect(await why(createRecord("sanctioned", { ...base, partner: "" }, ACTOR))).toContain("Partner is required");
    expect(await why(createRecord("sanctioned", { ...base, amount: "0" }, ACTOR))).toContain(
      "Amount must be a positive number",
    );
  });
});
