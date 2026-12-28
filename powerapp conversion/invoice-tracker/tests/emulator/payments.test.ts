import { beforeEach, describe, expect, it } from "vitest";
import { FinanceError } from "@/lib/data/base";
import { confirmPaid, deleteImport, importCji3, linkLine, listImports, listLines, rematch } from "@/lib/data/cji3";
import { createRecord, getRecord, removeRecord, updateRecord } from "@/lib/data/records";
import { getSettings } from "@/lib/data/settings";
import { moveStage, stageHistory } from "@/lib/data/stages";
import { paymentTable } from "@/lib/finance/core";
import { listRecords } from "@/lib/data/records";
import { ACTOR, cji3File, cji3Line, clearDatabase, invoice, projects } from "./helpers";

// The approval steps and CJI3, saved: Pending -> Approved by hand -> Paid only from CJI3, on the emulator.
// Ported from the previous system's tests (server/workflow.test.mjs, server/cji3.test.mjs) and the fixes
// from its review.
const ACC2 = "farid@petronas.com";
const upload = (...rows: string[][]) =>
  importCji3({ group: "jda3", fileName: "cji3.xlsx", sheets: cji3File(...rows) }, ACC2);
const approve = (id: string) =>
  moveStage([id], "to_be_paid", { note: "Approved by the Lead by email" }, "lead@petronas.com");
const status = async (id: string) => (await getRecord("entry", id))?.status;
const lineStates = async () => Object.fromEntries((await listLines("jda3")).map((l) => [l.reference, l.matchState]));
const refusal = async (work: Promise<unknown>) => {
  try {
    await work;
  } catch (e) {
    return e as FinanceError;
  }
  throw new Error("expected a refusal");
};

describe("the approval steps, saved", () => {
  beforeEach(clearDatabase);

  it("Approve, Undo approval (with a reason), Reject (with a reason), Restore: each in the history", async () => {
    const { ca } = await projects();
    const inv = await createRecord("entry", invoice(ca.id), ACTOR);
    expect((await approve(inv.id)).changed[0].status).toBe("approved");
    const noReason = await moveStage([inv.id], "pending_lead", {}, "lead@petronas.com");
    expect(noReason.refused[0].why).toMatch(/Please give a reason/);
    await moveStage([inv.id], "pending_lead", { note: "Approved by mistake" }, "lead@petronas.com");
    await moveStage([inv.id], "rejected", { note: "Wrong partner" }, "lead@petronas.com");
    expect(await status(inv.id)).toBe("rejected");
    await moveStage([inv.id], "pending_lead", { note: "Corrected" }, "lead@petronas.com");
    expect((await stageHistory(inv.id)).map((h) => [h.from, h.to, h.note])).toEqual([
      ["received", "to_be_paid", "Approved by the Lead by email"],
      ["to_be_paid", "pending_lead", "Approved by mistake"],
      ["pending_lead", "rejected", "Wrong partner"],
      ["rejected", "pending_lead", "Corrected"],
    ]);
  });

  it("Paid is never a move a person makes, and a missing invoice is reported, not fatal", async () => {
    const { ca } = await projects();
    const inv = await createRecord("entry", invoice(ca.id), ACTOR);
    const out = await moveStage([inv.id, "nope"], "paid", {}, ACTOR);
    expect(out.refused.map((r) => r.why)).toEqual([
      expect.stringMatching(/cannot be moved to Paid by hand/),
      "That invoice no longer exists.",
    ]);
  });

  it("the role lists decide who may move (here: only the Lead approves)", async () => {
    const { ca } = await projects();
    const inv = await createRecord("entry", invoice(ca.id), ACTOR);
    const may = () => "Only the Project Manager or Project Lead may do this (Approve).";
    expect((await moveStage([inv.id], "to_be_paid", { may }, ACTOR)).refused[0].why).toMatch(
      /Only the Project Manager/,
    );
    expect(await status(inv.id)).toBe("pending");
  });
});

describe("CJI3 uploads and matching, saved", () => {
  beforeEach(clearDatabase);

  it("a preview saves nothing; an upload is logged; the same file again is refused", async () => {
    const preview = await importCji3({ group: "jda3", fileName: "sep.xlsx", sheets: cji3File(cji3Line()) }, ACC2, {
      dryRun: true,
    });
    expect([preview.added, (await listLines("jda3")).length]).toEqual([1, 0]);
    const first = await upload(cji3Line(), cji3Line({ Reference: "INV-CA-102" }));
    expect([first.added, first.repeats]).toEqual([2, 0]);
    // each file holds only new payments (owner, 2026-11-20): the same file twice is refused, naming the first
    const again = await refusal(upload(cji3Line(), cji3Line({ Reference: "INV-CA-102" })));
    expect(again.message).toMatch(/already uploaded on .* \(cji3\.xlsx\)/);
    expect((await listLines("jda3")).length).toBe(2);
    const log = await listImports("jda3");
    expect(log.map((i) => [i.status, i.added])).toEqual([["done", 2]]);
  });

  it("an approved invoice is Paid by its line, and counts what CJI3 paid in the Payment Table", async () => {
    const { ca } = await projects();
    const inv = await createRecord("entry", invoice(ca.id), ACTOR);
    await approve(inv.id);
    const out = await upload(cji3Line());
    expect(out.match).toEqual({ paid: 1 });
    const paid = await getRecord("entry", inv.id);
    expect([paid?.status, paid?.paidMinor, paid?.paidMonth]).toEqual(["paid", 108000, "2026-09"]);
    expect(paymentTable([], await listRecords("entry"))[0].actualMinor).toBe(108000);
    expect((await stageHistory(inv.id)).at(-1)).toMatchObject({ from: "to_be_paid", to: "paid", byCji3: true });
  });

  it("a line for an invoice not approved yet waits, and approving pays it at once", async () => {
    const { ca } = await projects();
    const inv = await createRecord("entry", invoice(ca.id), ACTOR);
    expect((await upload(cji3Line())).match).toEqual({ not_approved: 1 });
    expect(await status(inv.id)).toBe("pending");
    await approve(inv.id);
    expect([await status(inv.id), await lineStates()]).toEqual(["paid", { "INV-CA-101": "paid" }]);
  });

  it("no tolerance: 50 sen over waits for a person, who can confirm it; the paid figure is CJI3's", async () => {
    const { ca } = await projects();
    const inv = await createRecord("entry", invoice(ca.id), ACTOR);
    await approve(inv.id);
    expect((await upload(cji3Line({ "Val/COArea Crcy": "1,080.50" }))).match).toEqual({ amount_differs: 1 });
    expect(await status(inv.id)).toBe("approved");
    await confirmPaid(inv.id, "50 sen bank charge", ACC2);
    const paid = await getRecord("entry", inv.id);
    expect([paid?.status, paid?.paidMinor, (await lineStates())["INV-CA-101"]]).toEqual(["paid", 108050, "manual"]);
  });

  it("each file holds only new payments: a line identical to an earlier one is a second payment, and is flagged", async () => {
    const { ca } = await projects();
    const inv = await createRecord("entry", invoice(ca.id), ACTOR);
    await approve(inv.id);
    const half = { "Val/COArea Crcy": "540.00", "Value TranCurr": "500" };
    expect((await upload(cji3Line(half))).match).toEqual({ part_paid: 1 });
    // next week's file: a second payment of the same amount, same day (all its columns as the first)
    const week2 = await upload(cji3Line(half), cji3Line({ Reference: "INV-ZZ-9" }));
    expect([week2.added, week2.repeats]).toEqual([2, 1]);
    expect(await status(inv.id)).toBe("paid"); // 540.00 + 540.00 = 1,080.00
    expect((await listLines("jda3")).filter((l) => l.reference === "INV-CA-101").length).toBe(2);
  });

  it("a wrong amount is corrected the way SAP does it: reversed and posted again in a later file", async () => {
    const { ca } = await projects();
    const inv = await createRecord("entry", invoice(ca.id), ACTOR);
    await approve(inv.id);
    expect((await upload(cji3Line({ "Val/COArea Crcy": "1,100.00" }))).match).toEqual({ amount_differs: 1 });
    expect(await status(inv.id)).toBe("approved");
    await upload(
      cji3Line({ "Val/COArea Crcy": "-1,100.00", "Value TranCurr": "-1000", "Posting Date": "10/02/2026" }),
      cji3Line({ "Val/COArea Crcy": "1,080.00", "Posting Date": "10/03/2026", Remarks: "Re-posted" }),
    );
    expect([await status(inv.id), (await getRecord("entry", inv.id))?.paidMinor]).toEqual(["paid", 108000]);
  });

  it("a part payment waits for the rest; a reversal takes the invoice back to what is still paid", async () => {
    const { ca } = await projects();
    const inv = await createRecord("entry", invoice(ca.id), ACTOR);
    await approve(inv.id);
    expect((await upload(cji3Line({ "Val/COArea Crcy": "540.00", "Value TranCurr": "500" }))).match).toEqual({
      part_paid: 1,
    });
    await upload(cji3Line({ "Val/COArea Crcy": "540.00", "Value TranCurr": "500", "Posting Date": "10/01/2026" }));
    expect(await status(inv.id)).toBe("paid");
    // the bank reverses one of the two payments
    await upload(cji3Line({ "Val/COArea Crcy": "-540.00", "Value TranCurr": "-500", "Posting Date": "10/20/2026" }));
    const back = await getRecord("entry", inv.id);
    expect([back?.status, back?.stage, back?.paidMinor]).toEqual(["approved", "to_be_paid", null]);
    // one payment of RM 540 still stands: a part payment, and it counts (owner, 2026-12-07)
    expect(paymentTable([], await listRecords("entry"))[0].actualMinor).toBe(54000);
  });

  it("moving a line to another invoice unpays the first: one payment never pays two invoices", async () => {
    const { ca } = await projects();
    const a = await createRecord("entry", invoice(ca.id), ACTOR);
    const b = await createRecord("entry", invoice(ca.id, { invoiceNo: "INV-CA-102" }), ACTOR);
    await approve(a.id);
    await approve(b.id);
    await upload(cji3Line());
    expect([await status(a.id), await status(b.id)]).toEqual(["paid", "approved"]);
    const [l] = await listLines("jda3");
    await linkLine(l.id, b.id, ACC2);
    expect([await status(a.id), await status(b.id)]).toEqual(["approved", "paid"]);
    await linkLine(l.id, "", ACC2); // undone
    expect([await status(b.id), (await listLines("jda3"))[0].matchState]).toEqual(["approved", "none"]);
  });

  it("a hand match is refused for an unapproved invoice; a rejected invoice lets its waiting lines go", async () => {
    const { ca } = await projects();
    const inv = await createRecord("entry", invoice(ca.id), ACTOR);
    await upload(cji3Line({ Reference: "TT-0001" })); // the bank's reference, not the invoice number
    const [l] = await listLines("jda3");
    expect(l.matchState).toBe("none");
    expect((await refusal(linkLine(l.id, inv.id, ACC2))).message).toMatch(/not approved yet/);
    await upload(cji3Line()); // this one names it: it waits for approval
    await moveStage([inv.id], "rejected", { note: "Duplicate of another invoice" }, "lead@petronas.com");
    expect((await lineStates())["INV-CA-101"]).toBe("none");
  });

  it("one number billing two projects: several candidates are left for a person, the CO Object Name settles it", async () => {
    const { ca, cb } = await projects();
    const a = await createRecord("entry", invoice(ca.id), ACTOR);
    const b = await createRecord("entry", invoice(cb.id), ACTOR);
    await approve(a.id);
    await approve(b.id);
    await upload(
      cji3Line({ "CO Object Name": "" }),
      cji3Line({ "CO Object Name": "CB", "Document Header Text": "split" }),
    );
    const lines = await listLines("jda3");
    expect(lines.map((l) => [l.coObject, l.matchState]).sort()).toEqual([
      ["", "ambiguous"],
      ["CB", "paid"],
    ]);
    expect(await status(b.id)).toBe("paid");
  });

  it("a Paid invoice's amounts and project are locked, and it cannot be deleted; undo the match first", async () => {
    const { ca, cb } = await projects();
    const inv = await createRecord("entry", invoice(ca.id), ACTOR);
    await approve(inv.id);
    await upload(cji3Line());
    expect((await refusal(updateRecord("entry", inv.id, { amount: "2000" }, ACTOR))).status).toBe(409);
    expect((await refusal(updateRecord("entry", inv.id, { projectId: cb.id }, ACTOR))).status).toBe(409);
    expect((await refusal(removeRecord("entry", inv.id, ACTOR))).status).toBe(409);
    expect((await updateRecord("entry", inv.id, { remarks: "fine to change" }, ACTOR)).remarks).toBe("fine to change");
  });

  it("the date order a file proves is kept for the group, and a file proving the other order is refused", async () => {
    await upload(cji3Line({ "Posting Date": "13/09/2026", "Document Date": "01/09/2026" })); // can only be day first
    expect((await getSettings()).cji3DateOrder.jda3).toBe("dmy");
    expect((await listLines("jda3"))[0].documentDate).toBe("2026-09-01");
    const conflict = await refusal(upload(cji3Line({ "Posting Date": "09/15/2026" })));
    expect(conflict.message).toMatch(/month first/);
  });

  it("Match again picks up lines left waiting (it stays as a backup to the automatic matching)", async () => {
    const { ca } = await projects();
    const inv = await createRecord("entry", invoice(ca.id), ACTOR);
    await approve(inv.id);
    await upload(cji3Line());
    expect(await status(inv.id)).toBe("paid");
    expect(await rematch("jda3", ACC2)).toEqual({}); // nothing left waiting: Match again changes nothing
  });

  it("deleting an upload takes out the lines it added and unpays what they paid; the upload stays, marked deleted", async () => {
    const { ca } = await projects();
    const inv = await createRecord("entry", invoice(ca.id), ACTOR);
    await approve(inv.id);
    // week 1: half; week 2 (only its new payment): the balance, so the invoice is Paid
    const half = { "Val/COArea Crcy": "540.00", "Value TranCurr": "500" };
    const week1 = await upload(cji3Line(half));
    const week2 = await upload(cji3Line({ ...half, "Posting Date": "10/01/2026" }));
    expect([week2.added, await status(inv.id)]).toEqual([1, "paid"]);
    // deleting week 2 takes out its line: the invoice is part paid again, back to Approved
    const out = await deleteImport(week2.importId, ACC2);
    expect(out).toEqual({ removed: 1, unpaid: ["INV-CA-101"] });
    const back = await getRecord("entry", inv.id);
    expect([back?.status, back?.stage]).toEqual(["approved", "to_be_paid"]);
    expect((await listLines("jda3")).map((l) => l.matchState)).toEqual(["part_paid"]);
    const log = await listImports("jda3");
    expect(log.find((i) => i.id === week2.importId)).toMatchObject({ status: "deleted", removed: 1, deletedBy: ACC2 });
    // a deleted upload's file may be uploaded again: it pays the invoice again
    await upload(cji3Line({ ...half, "Posting Date": "10/01/2026" }));
    expect(await status(inv.id)).toBe("paid");
    // deleting week 1 takes out the first half: no longer paid in full
    expect((await deleteImport(week1.importId, ACC2)).removed).toBe(1);
    expect(await status(inv.id)).toBe("approved");
    // a missing upload is reported
    expect((await refusal(deleteImport("nope", ACC2))).message).toMatch(/no longer exists/);
  });

  it("an upload matches every line still waiting, not only its own, with no Match again", async () => {
    // week 1: a payment arrives before its invoice is in the app
    expect((await upload(cji3Line())).match).toEqual({ none: 1 });
    const { ca } = await projects();
    const inv = await createRecord("entry", invoice(ca.id), ACTOR);
    await approve(inv.id);
    // the line waiting from week 1 paid it as soon as it was approved (2026-12-07); week 2's unrelated line waits
    expect(await status(inv.id)).toBe("paid");
    const week2 = await upload(cji3Line({ Reference: "INV-ZZ-1", "Posting Date": "10/05/2026" }));
    expect(week2.match).toMatchObject({ none: 1 });
  });

  // Owner, 2026-12-07: "I want it automatch". A CJI3 line is matched by itself whenever its invoice changes, not
  // only when a file is uploaded; a line a person took off by hand stays off until matched by hand.
  describe("automatic matching", () => {
    it("the line came first: entering, then approving the invoice pays it, with no Match again", async () => {
      const { ca } = await projects();
      await upload(cji3Line());
      expect((await lineStates())["INV-CA-101"]).toBe("none"); // no invoice yet
      const inv = await createRecord("entry", invoice(ca.id), ACTOR);
      expect((await lineStates())["INV-CA-101"]).toBe("not_approved"); // found it on entry, waiting for approval
      const out = await approve(inv.id);
      expect(out.changed[0].status).toBe("paid"); // the approval answers with the invoice as it is now
      expect(await status(inv.id)).toBe("paid");
    });

    it("an invoice completed or renumbered to the line's reference is paid at once", async () => {
      const { ca } = await projects();
      const inv = await createRecord("entry", invoice(ca.id, { invoiceNo: "INV-CA-1O1" }), ACTOR); // a typo
      await approve(inv.id);
      await upload(cji3Line());
      expect([await status(inv.id), (await lineStates())["INV-CA-101"]]).toEqual(["approved", "none"]);
      // an edit to an approved invoice sends it back to Pending (owner, 2026-12-07); approved again, it is paid
      expect((await updateRecord("entry", inv.id, { invoiceNo: "INV-CA-101" }, ACTOR)).status).toBe("pending");
      await approve(inv.id);
      expect(await status(inv.id)).toBe("paid");
    });

    it("Undo match sticks: the next upload, approval or edit does not put it back; a hand match does", async () => {
      const { ca } = await projects();
      const inv = await createRecord("entry", invoice(ca.id), ACTOR);
      await approve(inv.id);
      await upload(cji3Line());
      expect(await status(inv.id)).toBe("paid");
      const [l] = await listLines("jda3");
      await linkLine(l.id, "", ACC2);
      expect(await status(inv.id)).toBe("approved");
      await upload(cji3Line({ Reference: "OTHER-1", "Val/COArea Crcy": "5.00" })); // next week's file
      await updateRecord("entry", inv.id, { description: "edited" }, ACTOR); // back to Pending
      await approve(inv.id);
      await rematch("jda3", ACC2); // Match again by hand: still not this one
      expect([await status(inv.id), (await listLines("jda3")).find((x) => x.id === l.id)?.unmatchedBy]).toEqual([
        "approved",
        ACC2,
      ]);
      await linkLine(l.id, inv.id, ACC2); // matched by hand: paid again
      expect(await status(inv.id)).toBe("paid");
    });

    it("a deleted invoice lets its lines go, and a corrected one takes them by itself", async () => {
      const { ca } = await projects();
      const wrong = await createRecord("entry", invoice(ca.id, { amount: "1000" }), ACTOR);
      await approve(wrong.id);
      await upload(cji3Line({ "Val/COArea Crcy": "540.00" }));
      expect((await lineStates())["INV-CA-101"]).toBe("part_paid");
      await removeRecord("entry", wrong.id, ACTOR);
      expect((await listLines("jda3"))[0].invoiceId).toBe(""); // let go
      const right = await createRecord("entry", invoice(ca.id, { amount: "500" }), ACTOR);
      await approve(right.id);
      expect(await status(right.id)).toBe("paid");
    });
  });

  describe("the owner's answers (2026-12-07)", () => {
    it("an approved invoice that is edited goes back to Pending, holds its lines, and is paid when approved again", async () => {
      const { ca } = await projects();
      const inv = await createRecord("entry", invoice(ca.id, { invoiceNo: "INV-CA-1O1" }), ACTOR);
      await approve(inv.id);
      await upload(cji3Line());
      const edited = await updateRecord("entry", inv.id, { invoiceNo: "INV-CA-101" }, ACTOR);
      expect([edited.stage, edited.status, (await lineStates())["INV-CA-101"]]).toEqual([
        "pending_lead",
        "pending",
        "not_approved",
      ]);
      expect((await stageHistory(inv.id)).at(-1)?.note).toMatch(/Edited after approval/);
      // nothing changed: it stays as it is
      expect((await updateRecord("entry", inv.id, { invoiceNo: "INV-CA-101" }, ACTOR)).stage).toBe("pending_lead");
      await approve(inv.id);
      expect(await status(inv.id)).toBe("paid");
    });

    it("the vendor must match: a line naming another vendor is left for a person, who can confirm it", async () => {
      const { ca } = await projects();
      const inv = await createRecord("entry", invoice(ca.id), ACTOR);
      await approve(inv.id);
      expect((await upload(cji3Line({ Name: "TriCipta AI - CA(TDS)" }))).match).toEqual({ vendor_differs: 1 });
      expect(await status(inv.id)).toBe("approved");
      await confirmPaid(inv.id, "TDS billed on IBM's behalf", ACC2);
      expect(await status(inv.id)).toBe("paid");
    });

    it("a part payment counts as spent in the Payment Table, and stops counting when the invoice is edited", async () => {
      const { ca } = await projects();
      const inv = await createRecord("entry", invoice(ca.id), ACTOR);
      await approve(inv.id);
      await upload(cji3Line({ "Val/COArea Crcy": "540.00", "Value TranCurr": "500" }));
      expect([
        (await getRecord("entry", inv.id))?.partPaidMinor,
        paymentTable([], await listRecords("entry"))[0].actualMinor,
      ]).toEqual([54000, 54000]);
      await updateRecord("entry", inv.id, { description: "edited" }, ACTOR); // back to Pending
      expect(paymentTable([], await listRecords("entry"))[0].actualMinor).toBe(0);
      await approve(inv.id);
      expect(paymentTable([], await listRecords("entry"))[0].actualMinor).toBe(54000);
    });
  });
});
