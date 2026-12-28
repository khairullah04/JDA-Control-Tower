import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { importCji3, listLines } from "@/lib/data/cji3";
import {
  listView,
  markEmailSent,
  requestApproval,
  saveListPull,
  syncListToTracker,
  verifyListItem,
} from "@/lib/data/list";
import { createProject } from "@/lib/data/projects";
import { getRecord, listRecords } from "@/lib/data/records";
import { moveStage } from "@/lib/data/stages";
import { readSheets } from "@/lib/files/workbooks";
import { rowsFromSheet } from "@/lib/finance/list";
import { ACTOR, clearDatabase } from "./helpers";

// The two test files made for the owner (tests/fixtures/owner-test, 2026-12-07) do what they were made to show, through the
// whole flow: complete ones into the tracker by themselves, an incomplete one verified, email, approve; the CJI3 file first, so every payment lands by itself.
const file = (name: string) => readFileSync(`tests/fixtures/owner-test/${name}`);
const me = { email: ACTOR, name: "aina" };
const NAMES = { to: "lead@petronas.com", leadName: "Puan Ina", senderName: "Aina Abdullah", senderTitle: "Executive" };

describe("the owner's test files", () => {
  beforeEach(clearDatabase);
  it("TEST-J1-01, -02, J2-01, J2-05 Paid; J1-03 part paid; J2-02 amount to check; J2-03 vendor to check; J1-04, J1-05, J2-04 cannot go; X-99 no invoice", async () => {
    for (const [jda, code] of [
      ["jda1", "AA"],
      ["jda1", "AB"],
      ["jda2", "BA"],
      ["jda2", "BB"],
    ])
      await createProject(jda, code, ACTOR);
    const cji3 = await importCji3(
      { group: "jda12", fileName: "cji3.csv", sheets: await readSheets("cji3.csv", file("cji3-jda1-jda2-test.csv")) },
      ACTOR,
    );
    expect([cji3.read, cji3.malformed]).toEqual([9, []]);
    await saveListPull(rowsFromSheet(await readSheets("list.csv", file("list-test.csv"))), { source: "file" }, ACTOR);
    // what is complete goes into the tracker by itself; the four incomplete ones wait on the Incomplete tab
    const { added } = await syncListToTracker(ACTOR);
    expect(added.sort()).toEqual([
      "TEST-J1-01",
      "TEST-J1-02",
      "TEST-J1-03",
      "TEST-J2-01",
      "TEST-J2-02",
      "TEST-J2-03",
      "TEST-J2-05", // in US dollars: no rate needed (2026-12-08)
    ]);
    const waiting = async (jdaId: string) =>
      Object.fromEntries((await listView(jdaId)).rows.filter((r) => !r.ready).map((r) => [r.item.invoiceNo, r.cannot]));
    expect(await waiting("jda1")).toEqual({
      "TEST-J1-04": [`Project "ZZ" is not one of this JDA's projects (add it in Projects, or correct it here)`],
      "TEST-J1-05": ["Invoice date"],
    });
    expect(await waiting("jda2")).toEqual({ "TEST-J2-04": ["Supporting documents"] });
    // TEST-J1-05 completed there with its date, and verified: in the tracker, ready
    const key = (await listView("jda1")).rows.find((r) => r.item.invoiceNo === "TEST-J1-05")!.item.key;
    await verifyListItem({ jdaId: "jda1", key, fix: { invoiceDate: "2026-11-10" } }, ACTOR);
    for (const jdaId of ["jda1", "jda2"]) {
      const keys = (await listView(jdaId)).rows.filter((r) => r.ready).map((r) => r.item.key);
      const out = await requestApproval({ jdaId, keys, ...NAMES }, me);
      await markEmailSent(out.emailId, ACTOR);
      const open = await listRecords("entry", { jdaId });
      await moveStage(
        open.map((i) => i.id),
        "to_be_paid",
        { note: "Approved by email" },
        "lead@petronas.com",
      );
    }
    // the dates are read day first: 14/11/2026 proves it for the whole column
    const j103 = (await listRecords("entry")).find((i) => i.invoiceNo === "TEST-J1-03")!;
    expect([j103.projectCode, j103.documentDate, j103.month]).toEqual(["AA", "2026-11-14", "2026-11"]);
    const state: Record<string, string> = {};
    for (const i of await listRecords("entry")) state[i.invoiceNo!] = (await getRecord("entry", i.id))!.status!;
    expect(state).toEqual({
      "TEST-J1-01": "paid",
      "TEST-J1-02": "paid",
      "TEST-J1-03": "approved",
      "TEST-J2-01": "paid",
      "TEST-J2-02": "approved",
      "TEST-J2-03": "approved",
      "TEST-J1-05": "approved", // no CJI3 line for it
      "TEST-J2-05": "paid", // USD 1,080.00 with tax, matched in USD; CJI3 paid RM 4,806.00
    });
    const lines = Object.fromEntries(
      (await listLines("jda12")).map((l) => [`${l.reference} ${l.postingDate}`, l.matchState]),
    );
    expect(lines).toMatchObject({
      "TEST-J1-03 2026-11-24": "part_paid",
      "TEST-J2-02 2026-11-25": "amount_differs",
      "TEST-J2-03 2026-11-26": "vendor_differs",
      "TEST-X-99 2026-11-26": "none",
    });
    // the part payment counts as spent: 4,000.00 on TEST-J1-03 (AFED, AA, its month)
    expect((await getRecord("entry", j103.id))!.partPaidMinor).toBe(400000);
    // the US dollar invoice: matched in USD, and what counts as spent is the MYR CJI3 paid
    const j205 = (await listRecords("entry")).find((i) => i.invoiceNo === "TEST-J2-05")!;
    expect([j205.currency, j205.grossMinor, j205.grossMyrMinor, j205.paidMinor]).toEqual(["USD", 108000, 0, 480600]);
  });
});
