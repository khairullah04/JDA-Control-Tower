import { beforeEach, describe, expect, it } from "vitest";
import { outboxEml, outboxMessage } from "@/lib/adapters/mail-outbox";
import { FinanceError } from "@/lib/data/base";
import {
  clearListPull,
  getListPull,
  listView,
  markEmailSent,
  refreshListPull,
  requestApproval,
  saveListPull,
  syncListToTracker,
  verifyListItem,
} from "@/lib/data/list";
import { COLL, ref } from "@/lib/data/base";
import type { ListSource } from "@/lib/adapters";
import { createRecord, getRecord, listRecords, removeRecord } from "@/lib/data/records";
import { moveStage, stageHistory } from "@/lib/data/stages";
import { listAudit } from "@/lib/data/audit";
import { rowsFromSheet } from "@/lib/finance/list";
import { stageOf } from "@/lib/finance/workflow";
import { ACTOR, clearDatabase, invoice, projects } from "./helpers";

// Invoices from the Microsoft List and the approval request, on the Firestore emulator. Replaces the
// previous system's sendListToLead test, with what the reviews asked for: a JDA column is required
// (JDAL-07), an invoice is known by JDA + partner + number (JDAM-06), and invoices are marked "Pending
// Lead approval" only once the email has gone, and can be emailed again (JDAM-03).
const HEAD = [
  "ID",
  "Invoice Number",
  "Vendor",
  "Invoice Amount",
  "Currency",
  "Description",
  "JDA",
  "Supporting Documents",
];
// The List's Project and Invoice Date columns (owner, 2026-12-08): every row is project AA, invoiced 1 Sep 2026,
// unless a test says otherwise.
const list = (...rows: string[][]) =>
  rowsFromSheet([
    {
      name: "List",
      rows: [
        [...HEAD.slice(0, 3), "Project", "Invoice Date", ...HEAD.slice(3)],
        ...rows.map((r) => (r.length > HEAD.length ? r : [...r.slice(0, 3), "AA", "2026-09-01", ...r.slice(3)])),
      ],
    },
  ]);
const ROWS = [
  ["1", "INV-L1", "IBM", "1,000.00", "MYR", "Sept work", "JDA 1", "TS | https://sp.com/ts.pdf"],
  ["2", "INV-L2", "TAI", "USD 250.00", "", "Oct work", "JDA 1", "Invoice | https://sp.com/l2.pdf"],
  ["3", "INV-OLD", "IBM", "500.00", "MYR", "Old", "JDA 1", "Invoice | https://sp.com/old.pdf"],
  ["4", "", "IBM", "70.00", "MYR", "No number", "JDA 1", "Quote | https://sp.com/q.pdf"],
  ["5", "INV-J3", "IBM", "90.00", "MYR", "Another JDA", "jda3", ""],
  ["6", "INV-X", "IBM", "10.00", "MYR", "Which JDA?", "JDA 9", ""],
];
const me = { email: ACTOR, name: "aina" };
// every field of a request is needed (owner, 2026-11-20)
const NAMES = {
  to: "lead@petronas.com",
  leadName: "Farid",
  senderName: "Aina Abdullah",
  senderTitle: "Executive, JDA Programme",
};
const refusal = async (work: Promise<unknown>) => {
  try {
    await work;
  } catch (e) {
    return e as FinanceError;
  }
  throw new Error("expected a refusal");
};

describe("invoices from the Microsoft List", () => {
  beforeEach(clearDatabase);

  it("keeps what was read, by JDA; refuses a List with no JDA or amount column, naming what is missing", async () => {
    await projects();
    const none = await refusal(
      saveListPull(
        rowsFromSheet([
          {
            rows: [
              ["Invoice Number", "Vendor", "Notes"],
              ["A", "IBM", "x"],
            ],
          },
        ]),
        { source: "file" },
        ACTOR,
      ),
    );
    expect(none.details).toEqual([
      "No column for: Project",
      "No column for: Invoice date",
      "No column for: Amount",
      "No column for: JDA",
    ]);
    expect(await getListPull()).toBeNull();

    const out = await saveListPull(list(...ROWS), { source: "file", fileName: "list.csv" }, ACTOR);
    expect(out).toEqual({
      total: 6,
      perJda: { jda1: 4, jda2: 0, jda3: 1 },
      unplaced: 1,
      changes: { added: 6, changed: 0, removed: 0, first: true },
    });
    const view = await listView("jda1");
    expect(view.rows.map((r) => [r.item.invoiceNo, r.item.amountMinor, r.item.currency, r.cannot])).toEqual([
      // only read (nothing taken into the tracker yet): complete ones wait to be taken in; the others say what
      // they lack. INV-L2 is in US dollars and needs no rate: it stays in USD until CJI3 pays it (2026-12-08)
      ["INV-L1", 100000, "MYR", ["Not in the tracker yet"]],
      ["INV-L2", 25000, "USD", ["Not in the tracker yet"]],
      ["INV-OLD", 50000, "MYR", ["Not in the tracker yet"]],
      ["", 7000, "MYR", ["Invoice No."]],
    ]);
    expect((await listView("jda3")).rows.map((r) => r.item.invoiceNo)).toEqual(["INV-J3"]);
    const [line] = await listAudit({ entityId: "current" });
    expect([line.kind, line.action, line.changes[0].new]).toEqual(["list", "import", "6"]);
    // reading again replaces the last reading
    await saveListPull(list(ROWS[0]), { source: "file" }, ACTOR);
    expect((await getListPull())?.items.length).toBe(1);
  });

  // Owner, 2026-12-07: "can I draft the email before everything, and I mean everything, is complete?" No: an
  // invoice is added to the tracker and completed there (project, invoice date, month…) before it can be emailed.
  it("an invoice is added to the tracker and completed before it can be emailed; nothing else can go", async () => {
    const { aa } = await projects();
    // INV-OLD is already in the tracker and approved; another partner's INV-L1 is a different invoice
    const old = await createRecord(
      "entry",
      invoice(aa.id, { jdaId: "jda1", invoiceNo: "inv-old", amount: "500" }),
      ACTOR,
    );
    await moveStage([old.id], "to_be_paid", {}, ACTOR);
    const { createProject } = await import("@/lib/data/projects");
    const ab = await createProject("jda1", "AB", ACTOR);
    const other = await createRecord(
      "entry",
      invoice(ab.id, { jdaId: "jda1", partner: "SAP", invoiceNo: "INV-L1" }),
      ACTOR,
    );
    await saveListPull(list(...ROWS), { source: "file" }, ACTOR);

    // every field of the request is needed, the designation too; CC is not
    expect((await refusal(requestApproval({ jdaId: "jda1", keys: ["1"] }, me))).message).toBe(
      "Please fill in To (the Project Lead's email), the Project Lead's name, your full name, your designation before writing the request.",
    );
    const noTitle = { ...NAMES, senderTitle: "" };
    expect((await refusal(requestApproval({ jdaId: "jda1", keys: ["1"], ...noTitle }, me))).message).toMatch(
      /your designation/,
    );
    expect((await refusal(requestApproval({ jdaId: "jda1", keys: [], ...NAMES }, me))).message).toMatch(
      /Please select at least one/,
    );
    expect((await refusal(requestApproval({ jdaId: "jda1", keys: ["1"], ...NAMES, to: "lead" }, me))).details).toEqual([
      "Not an email address: lead",
    ]);

    // only read so far: nothing is in the tracker, so nothing can be emailed, and the email makes nothing
    const view0 = await listView("jda1");
    expect([view0.rows[0].cannot, view0.rows[0].ready]).toEqual([["Not in the tracker yet"], false]);
    expect(
      (await refusal(requestApproval({ jdaId: "jda1", keys: ["1", "2", "3", "4"], ...NAMES }, me))).details,
    ).toEqual([
      "INV-L1 is incomplete: Not in the tracker yet",
      "INV-L2 is incomplete: Not in the tracker yet",
      "INV-OLD is already Approved",
      "(no number) is incomplete: Not in the tracker yet",
    ]);
    expect((await listRecords("entry")).length).toBe(2); // the refusals created nothing

    // what is complete goes into the tracker by itself (when the List is read, or the page opens); what is not
    // stays out (owner, 2026-12-08). INV-L1 and INV-L2 (in USD, no rate needed) are complete; one has no number
    expect(await syncListToTracker(ACTOR)).toEqual({ added: ["INV-L1", "INV-L2"] });
    const view = await listView("jda1");
    const l1 = (await getRecord("entry", view.rows[0].invoices[0].id))!;
    expect(view.rows[0].invoices[0].id).not.toBe(other.id); // not the other partner's INV-L1
    expect([
      l1.status,
      stageOf(l1),
      l1.grossMyrMinor,
      l1.source,
      l1.listItemId,
      l1.fileUrl,
      l1.projectId,
      l1.documentDate,
      l1.month,
      l1.missing,
    ]).toEqual([
      "pending",
      "received",
      100000,
      "list",
      "1",
      "https://sp.com/ts.pdf",
      aa.id,
      "2026-09-01",
      "2026-09",
      [],
    ]);
    expect([view.rows[0].cannot, view.rows[0].ready]).toEqual([[], true]);
    // INV-L2 stays in US dollars: its amount with tax is in USD, and it has no MYR until CJI3 pays it
    const l2 = (await listRecords("entry", { jdaId: "jda1" })).find((e) => e.invoiceNo === "INV-L2")!;
    expect([l2.currency, l2.netMinor, l2.grossMinor, l2.grossMyrMinor, l2.rate, l2.missing]).toEqual([
      "USD",
      25000,
      25000, // one amount column: taken as it stands, 0% tax
      0,
      null,
      [],
    ]);
    // the one with no number waits on the Incomplete tab, not in the tracker, saying what is missing
    expect([view.rows[3].cannot, view.rows[3].ready, view.rows[3].invoices]).toEqual([["Invoice No."], false, []]);
    // Verify with it still missing: refused, nothing saved
    const notYet = await refusal(verifyListItem({ jdaId: "jda1", key: "4", fix: {} }, ACTOR));
    expect([notYet.message, notYet.details]).toEqual(["Not complete yet. Still missing:", ["Invoice No."]]);
    expect((await listView("jda1")).rows.slice(0, 2).map((r) => r.cannot)).toEqual([[], []]);
    const out = await requestApproval({ jdaId: "jda1", keys: ["1", "2", "3"], ...NAMES, cc: "pm@petronas.com" }, me);
    expect([out.delivered, out.included, out.created, out.skipped]).toEqual([
      false,
      2,
      0,
      [{ invoiceNo: "INV-OLD", why: "is already Approved" }],
    ]);
    expect(out.subject).toMatch(/^\[JDA 1\] Invoice Approval Request – 2 invoices – \d\d\/\d\d\/\d{4}$/);

    // the email, waiting in the outbox as an Outlook draft, signed with the name and designation
    const mail = await outboxMessage(out.emailId);
    expect([mail.to, mail.cc, mail.sentAt, mail.jdaId]).toEqual(["lead@petronas.com", "pm@petronas.com", null, "jda1"]);
    expect(mail.html).toMatch(/Dear Farid,/);
    expect(mail.html).toMatch(/INV-L1[\s\S]*INV-L2/);
    expect(mail.html).not.toMatch(/INV-OLD/);
    expect(mail.html).toMatch(/Aina Abdullah<\/b><br>Executive, JDA Programme/);
    expect((await outboxEml(out.emailId)).content).toContain("X-Unsent: 1");

    // sent from Outlook: now they are Pending Lead approval, with their history
    expect(await markEmailSent(out.emailId, ACTOR)).toEqual({ moved: 2, refused: [] });
    const after = (await getRecord("entry", l1.id))!;
    expect([after.status, stageOf(after)]).toEqual(["pending", "pending_lead"]);
    const history = await stageHistory(l1.id);
    expect(history.map((h) => [h.from, h.to, h.by])).toEqual([
      ["received", "with_pm", ACTOR],
      ["with_pm", "pending_lead", ACTOR],
    ]);
    expect(await markEmailSent(out.emailId, ACTOR)).toEqual({ moved: 0, refused: [] }); // again: nothing moves

    // emailing again: the same invoices; adding again adds nothing
    const again = await requestApproval({ jdaId: "jda1", keys: ["1"], ...NAMES }, me);
    expect([again.included, again.created]).toEqual([1, 0]);
    expect(await syncListToTracker(ACTOR)).toEqual({ added: [] });
    expect((await listRecords("entry", { jdaId: "jda1" })).length).toBe(4);
    const { approvalRecipients } = await import("@/lib/data/list");
    expect(await approvalRecipients("jda1", ACTOR)).toMatchObject({
      to: "lead@petronas.com",
      leadName: "Farid",
      senderName: "Aina Abdullah",
      senderTitle: "Executive, JDA Programme",
    });
  });

  it("a List project that is not one of the JDA's projects is said on the List, and not added", async () => {
    await projects();
    await saveListPull(
      list([...ROWS[0].slice(0, 3), "ZZ", "2026-09-01", ...ROWS[0].slice(3)]),
      { source: "file" },
      ACTOR,
    );
    const why = `Project "ZZ" is not one of this JDA's projects (add it in Projects, or correct it here)`;
    expect(await syncListToTracker(ACTOR)).toEqual({ added: [] });
    const [row] = (await listView("jda1")).rows;
    expect([row.cannot, row.ready]).toEqual([[why], false]);
    expect(await listRecords("entry")).toEqual([]);
    // completed with a project of the JDA, and verified: in the tracker
    expect((await verifyListItem({ jdaId: "jda1", key: "1", fix: { project: "AA" } }, ACTOR)).projectCode).toBe("AA");
    expect((await listView("jda1")).rows[0].ready).toBe(true);
  });

  it("a deleted invoice is not taken in again, and cannot be verified; it is restored in Invoices", async () => {
    await projects();
    await saveListPull(list(ROWS[0]), { source: "file" }, ACTOR);
    expect(await syncListToTracker(ACTOR)).toEqual({ added: ["INV-L1"] });
    const [l1] = await listRecords("entry");
    await removeRecord("entry", l1.id, ACTOR);
    expect(await syncListToTracker(ACTOR)).toEqual({ added: [] });
    expect((await listView("jda1")).rows[0].cannot).toEqual(["Deleted in Invoices (restore it there to email it)"]);
    expect((await refusal(verifyListItem({ jdaId: "jda1", key: "1", fix: {} }, ACTOR))).message).toMatch(
      /was deleted in Invoices/,
    );
  });

  it("an invoice completed on the Incomplete tab is emailed as it was completed, and found again", async () => {
    await projects();
    await saveListPull(list(ROWS[3]), { source: "file" }, ACTOR); // no invoice number
    expect(await syncListToTracker(ACTOR)).toEqual({ added: [] });
    const inv = await verifyListItem(
      { jdaId: "jda1", key: "4", fix: { invoiceNo: "INV-L4", description: "Quoted work, signed" } },
      ACTOR,
    );
    expect([inv.invoiceNo, inv.description]).toEqual(["INV-L4", "Quoted work, signed"]);
    const [row] = (await listView("jda1")).rows;
    expect([row.ready, row.item.invoiceNo, row.invoices[0].id]).toEqual([true, "INV-L4", inv.id]);
    expect((await refusal(verifyListItem({ jdaId: "jda1", key: "4", fix: {} }, ACTOR))).message).toMatch(
      /already in the tracker/,
    );
    const out = await requestApproval({ jdaId: "jda1", keys: ["4"], ...NAMES }, me);
    const mail = await outboxMessage(out.emailId);
    expect(mail.html).toMatch(/INV-L4[\s\S]*Quoted work, signed/);
  });

  it("read where it lives when the page opens: at most once a minute, logged only when it changed, kept when Microsoft fails", async () => {
    // a stand-in for the List read through Microsoft Graph: it counts its readings, and can be made to fail
    let rows = list(ROWS[0], ROWS[1]);
    let reads = 0;
    let fail = "";
    const graph: ListSource = {
      name: "graph",
      needsFile: false,
      rows: async () => {
        reads++;
        if (fail) throw new FinanceError(fail, 502);
        return rows;
      },
    };
    const lines = async () => (await listAudit({ entityId: "current" })).length;

    expect(await refreshListPull(graph, ACTOR)).toMatchObject({ read: true }); // the page opens: read
    expect([(await getListPull())?.source, (await getListPull())?.items.length, await lines()]).toEqual([
      "graph",
      2,
      1,
    ]);
    expect(await refreshListPull(graph, ACTOR)).toEqual({ read: false }); // a minute has not passed: not read again
    expect(reads).toBe(1);

    // Refresh, with nothing changed in the List
    expect(await refreshListPull(graph, ACTOR, { force: true })).toEqual({
      read: true,
      changes: { added: 0, changed: 0, removed: 0, first: false },
    });
    expect([reads, await lines()]).toEqual([2, 1]); // nothing changed in the List: no new audit line

    // someone added an invoice to the List, changed another's amount, and the third is as it was
    rows = list(ROWS[0], [...ROWS[1].slice(0, 3), "USD 260.00", ...ROWS[1].slice(4)], ROWS[2]);
    expect(await refreshListPull(graph, ACTOR, { maxAgeMs: 0 })).toEqual({
      read: true,
      changes: { added: 1, changed: 1, removed: 0, first: false },
    });
    expect([(await getListPull())?.items.length, await lines()]).toEqual([3, 2]);

    fail = "Microsoft could not be reached at the moment. Please try again in a minute.";
    expect(await refreshListPull(graph, ACTOR, { force: true })).toEqual({ read: false, problem: fail });
    expect((await getListPull())?.items.length).toBe(3); // the last reading stays

    // an export uploaded meanwhile counts as a different reading: the next opening reads the List again
    await saveListPull(list(ROWS[0]), { source: "file", fileName: "export.csv" }, ACTOR);
    fail = "";
    expect(await refreshListPull(graph, ACTOR)).toMatchObject({ read: true });
    expect((await getListPull())?.source).toBe("graph");
    // an invoice taken off the List is counted as gone
    rows = list(ROWS[0], ROWS[2]);
    expect((await refreshListPull(graph, ACTOR, { force: true })).changes).toMatchObject({
      removed: 1,
      added: 0,
      changed: 0,
    });
  });

  it("a List file is kept until the end of Sunday, then cleared; Delete empties it at once and keeps the invoices", async () => {
    await projects();
    await saveListPull(list(...ROWS), { source: "file", fileName: "week-47.csv" }, ACTOR);
    expect(await syncListToTracker(ACTOR)).toEqual({ added: ["INV-L1", "INV-L2", "INV-OLD"] });
    const ask = await requestApproval({ jdaId: "jda1", keys: ["1"], ...NAMES, cc: "" }, me, () => "");
    expect(ask.included).toBe(1);
    // Delete: the table is empty, the invoice taken in stays, the audit log says so
    expect(await clearListPull(ACTOR)).toBe(true);
    expect(await getListPull()).toBeNull();
    expect((await listView("jda1")).rows).toEqual([]);
    expect((await listRecords("entry")).map((e) => e.invoiceNo).sort()).toEqual(["INV-L1", "INV-L2", "INV-OLD"]);
    expect(await clearListPull(ACTOR)).toBe(false); // nothing left to delete
    // a file read last week is cleared the first time it is asked for after Sunday ends
    await saveListPull(list(...ROWS), { source: "file", fileName: "week-46.csv" }, ACTOR);
    await ref(COLL.listPulls, "current").update({ at: "2026-11-12T02:00:00.000Z" }); // Thursday of the week before
    expect(await getListPull()).toBeNull();
    const log = await listAudit({});
    expect(
      log.some((a) => a.kind === "list" && a.action === "delete" && /the week ended/.test(a.changes?.[0]?.new ?? "")),
    ).toBe(true);
  });

  it("a List with both amounts: the invoice is the amount before tax, with the List's total with tax to the sen", async () => {
    await projects();
    const two = rowsFromSheet([
      {
        rows: [
          [
            "ID",
            "Invoice Number",
            "Vendor",
            "Project",
            "Invoice Date",
            "Amount before tax",
            "Amount with tax",
            "Currency",
            "JDA",
            "Description",
            "Supporting Documents",
          ],
          [
            "1",
            "INV-T1",
            "IBM",
            "AA",
            "2026-09-01",
            "10,000.00",
            "10,800.00",
            "MYR",
            "JDA 1",
            "Sept",
            "Inv | https://sp.com/t1.pdf",
          ],
          [
            "2",
            "INV-T2",
            "IBM",
            "AA",
            "2026-10-01",
            "333.33",
            "359.99",
            "MYR",
            "JDA 1",
            "Oct",
            "Inv | https://sp.com/t2.pdf",
          ],
        ],
      },
    ]);
    await saveListPull(two, { source: "file", fileName: "two.csv" }, ACTOR);
    expect((await syncListToTracker(ACTOR)).added).toEqual(["INV-T1", "INV-T2"]);
    const made = Object.fromEntries((await listRecords("entry")).map((e) => [e.invoiceNo, e]));
    expect([made["INV-T1"].netMinor, made["INV-T1"].taxRateBps, made["INV-T1"].grossMyrMinor]).toEqual([
      1000000, 800, 1080000,
    ]);
    // 333.33 at 8% would be 359.9964: the List's 359.99 is kept exactly, as CJI3 will show it
    expect([made["INV-T2"].netMinor, made["INV-T2"].grossMyrMinor]).toEqual([33333, 35999]);
  });
});
