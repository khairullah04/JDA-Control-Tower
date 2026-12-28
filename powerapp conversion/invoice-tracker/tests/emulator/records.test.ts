import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/firebase/admin";
import { FinanceError } from "@/lib/data/base";
import { createRecord, listRecords, removeRecord, restoreRecord, updateRecord } from "@/lib/data/records";
import { setTaxRate } from "@/lib/data/settings";
import { ACTOR, clearDatabase, invoice, projects } from "./helpers";

// Invoices and sanctioned amounts saved through the server, on the Firestore emulator. Ported from the
// previous system's register tests (server/finance-core.test.mjs), against the new database layer.
const auditOf = async (entityId: string) =>
  (await db().collection("audit").where("entityId", "==", entityId).get()).docs
    .map((d) => d.data())
    .sort((a, b) => a.at.localeCompare(b.at));
const refusal = async (work: Promise<unknown>) => {
  try {
    await work;
  } catch (e) {
    return e as FinanceError;
  }
  throw new Error("expected a refusal");
};

describe("the register, saved", () => {
  beforeEach(clearDatabase);

  it("a new invoice: checked, saved Pending at Received, named from the database, and logged", async () => {
    const { ca } = await projects();
    const bad = await refusal(
      createRecord("entry", { jdaId: "jda3", projectId: ca.id, currency: "MYR", amount: "-1" }, ACTOR),
    );
    expect(bad).toBeInstanceOf(FinanceError);
    expect(bad.details).toEqual(
      expect.arrayContaining(["Partner is required", "Invoice number is required", "Amount must be a positive number"]),
    );
    const saved = await createRecord("entry", invoice(ca.id, { jdaName: "spoofed", projectCode: "spoofed" }), ACTOR);
    expect([saved.jdaName, saved.projectCode, saved.status, saved.stage, saved.month, saved.grossMyrMinor]).toEqual([
      "JDA 3",
      "CA",
      "pending",
      "received",
      "2026-09",
      108000,
    ]);
    const [line] = await auditOf(saved.id);
    expect([line.action, line.by, line.ref]).toEqual(["create", ACTOR, "Invoice INV-CA-101"]);
  });

  it("a status, stage or paid figure sent by hand is ignored: they come from the approval steps and CJI3", async () => {
    const { ca } = await projects();
    const saved = await createRecord("entry", invoice(ca.id, { status: "paid", stage: "paid", paidMinor: 1 }), ACTOR);
    expect([saved.status, saved.stage, saved.paidMinor]).toEqual(["pending", "received", undefined]);
  });

  it("a project of another JDA is refused", async () => {
    const { aa } = await projects();
    expect((await refusal(createRecord("entry", invoice(aa.id), ACTOR))).message).toMatch(/not one of JDA 3's/);
  });

  it("the same invoice cannot be entered twice, even by two people at the same moment", async () => {
    const { ca, cb } = await projects();
    const both = await Promise.allSettled([
      createRecord("entry", invoice(ca.id), ACTOR),
      createRecord("entry", invoice(ca.id), "badrul@petronas.com"),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await refusal(createRecord("entry", invoice(ca.id, { invoiceNo: " inv-ca-101 " }), ACTOR))).status).toBe(
      409,
    );
    // spaces inside the number do not make another invoice either (owner, 2026-11-20); a hyphen does count
    expect((await refusal(createRecord("entry", invoice(ca.id, { invoiceNo: "INV-CA-1 01" }), ACTOR))).status).toBe(
      409,
    );
    await createRecord("entry", invoice(cb.id), ACTOR); // the same number for another project is another invoice
    expect((await listRecords("entry", { jdaId: "jda3" })).length).toBe(2);
  });

  it("an edit is logged field by field, and a stale form cannot overwrite someone else's change", async () => {
    const { ca } = await projects();
    const saved = await createRecord("entry", invoice(ca.id), ACTOR);
    const edited = await updateRecord("entry", saved.id, { amount: "2000", remarks: "corrected" }, ACTOR, {
      expectedUpdatedAt: saved.updatedAt,
    });
    expect(edited.grossMyrMinor).toBe(216000);
    const stale = await refusal(
      updateRecord("entry", saved.id, { remarks: "old form" }, "badrul@petronas.com", {
        expectedUpdatedAt: saved.updatedAt,
      }),
    );
    expect([stale.status, stale.message]).toEqual([409, expect.stringMatching(/Someone else changed/)]);
    const edit = (await auditOf(saved.id)).find((l) => l.action === "edit");
    expect(edit?.changes).toEqual(
      expect.arrayContaining([
        { field: "Original amount", old: "MYR 1,000.00", new: "MYR 2,000.00" },
        { field: "Remarks", old: "", new: "corrected" },
      ]),
    );
  });

  it("a new tax rate applies to new records only; past ones keep theirs", async () => {
    const { ca } = await projects();
    const before = await createRecord("entry", invoice(ca.id), ACTOR);
    await setTaxRate("6", ACTOR);
    const after = await createRecord("entry", invoice(ca.id, { invoiceNo: "INV-2" }), ACTOR);
    const all = await listRecords("entry");
    expect(all.find((r) => r.id === before.id)?.grossMyrMinor).toBe(108000);
    expect(after.grossMyrMinor).toBe(106000);
  });

  it("a delete only marks the record and frees its number; restoring checks the number again", async () => {
    const { ca } = await projects();
    const first = await createRecord("entry", invoice(ca.id), ACTOR);
    await removeRecord("entry", first.id, ACTOR);
    expect((await listRecords("entry")).length).toBe(0);
    expect((await listRecords("entry", { deleted: true })).length).toBe(1);
    const second = await createRecord("entry", invoice(ca.id), ACTOR); // the number is free again
    expect((await refusal(restoreRecord("entry", first.id, ACTOR))).status).toBe(409); // now taken
    await removeRecord("entry", second.id, ACTOR);
    expect((await restoreRecord("entry", first.id, ACTOR)).deletedAt).toBe(null);
  });

  it("sanctioned amounts are saved, edited and logged the same way", async () => {
    const { ca } = await projects();
    const s = await createRecord(
      "sanctioned",
      { jdaId: "jda3", projectId: ca.id, partner: "IBM", month: "2026-09", currency: "MYR", amount: "813000" },
      ACTOR,
    );
    expect([s.netMyrMinor, s.grossMyrMinor]).toEqual([81300000, 87804000]);
    const edited = await updateRecord("sanctioned", s.id, { remarks: "as agreed" }, ACTOR);
    expect(edited.remarks).toBe("as agreed");
    expect((await auditOf(s.id)).map((l) => l.action)).toEqual(["create", "edit"]);
  });
});

describe("several records at once", () => {
  beforeEach(clearDatabase);

  it("a sanctioned amount over months is saved for every month, or for none when one is wrong", async () => {
    const { ca } = await projects();
    const { createRecords } = await import("@/lib/data/records");
    const { spreadOverMonths } = await import("@/lib/finance/core");
    const one = {
      jdaId: "jda3",
      projectId: ca.id,
      partner: "IBM",
      month: "2025-11",
      currency: "MYR",
      amount: "1,000.00",
    };
    const months = spreadOverMonths(one, "2026-01", true);
    expect((await createRecords("sanctioned", months, ACTOR)).map((r) => [r.month, r.netMyrMinor])).toEqual([
      ["2025-11", 33334],
      ["2025-12", 33333],
      ["2026-01", 33333],
    ]);
    const bad = await refusal(
      createRecords(
        "sanctioned",
        [
          { ...one, month: "2026-02" },
          { ...one, month: "2026-03", amount: "-1" },
        ],
        ACTOR,
      ),
    );
    expect(bad.message).toMatch(/Record 2 \(2026-03\)/);
    expect((await listRecords("sanctioned")).length).toBe(3); // the good month of the bad batch was not saved either
  });
});
