// Ported from the previous system (server/workflow.test.mjs), assertions unchanged: the figures worked out by hand
// there must come out the same here. Tests that need the database move over in step 3.
import { test } from "vitest";
import assert from "node:assert/strict";
import {
  STAGES,
  MOVES,
  stageOf,
  statusFor,
  checkMove,
  applyMove,
  movesFrom,
  routeOf,
  type Stage,
  type StagedInvoice,
} from "./workflow";
import { paymentTable, type FinanceRecord, type PaymentRow } from "./core";

const at = "2026-10-20T01:00:00Z",
  by = "aina";
const inv = (over = {}) => ({
  id: "e1",
  jdaId: "j1",
  projectId: "p1",
  projectCode: "AA",
  partner: "IBM",
  month: "2026-10",
  grossMyrMinor: 108000,
  status: "pending",
  ...over,
});
type Step = [Stage, { note?: string; byCji3?: boolean }?];
const walk = (entry: StagedInvoice, ...steps: Step[]) =>
  steps.reduce((e, [to, opts = {}]) => {
    const why = checkMove(e, to, opts);
    assert.equal(why, "", `${stageOf(e)} -> ${to}: ${why}`);
    return applyMove(e, to, { at, by });
  }, entry);
// an invoice sent to PD on Route 1 before Route 1 was taken out (owner, 2026-12-08)
const pd = () => inv({ stage: "sent_to_pd", status: "approved", route: "direct" });

test("Route 2: received, with PM, pending Lead, To Be Paid, Paid by CJI3; the status follows", () => {
  const e = walk(inv(), ["with_pm"], ["pending_lead"], ["to_be_paid"]);
  assert.deepEqual([e.stage, e.status, e.route, e.stageBy], ["to_be_paid", "approved", "validation", "aina"]);
  const paid = walk(e, ["paid", { byCji3: true }]);
  assert.deepEqual([paid.stage, paid.status], ["paid", "paid"]);
});

test("Route 1 is gone: nothing goes to Sent to PD; one already there is still Paid by CJI3", () => {
  assert.ok(!MOVES.some((m) => m.to === "sent_to_pd" && m.from === "received"));
  assert.match(checkMove(inv(), "sent_to_pd"), /cannot be moved/);
  assert.equal(walk(pd(), ["paid", { byCji3: true }]).status, "paid");
});

test("Reject needs a reason, archives, and Restore brings it back to the Lead", () => {
  const lead = walk(inv(), ["with_pm"], ["pending_lead"]);
  assert.match(checkMove(lead, "rejected"), /Please give a reason/);
  const rejected = walk(lead, ["rejected", { note: "Wrong project" }]);
  assert.deepEqual([rejected.status, rejected.archivedAt], ["rejected", at]);
  assert.match(checkMove(rejected, "pending_lead"), /Please give a reason/);
  const back = walk(rejected, ["pending_lead", { note: "Corrected" }]);
  assert.deepEqual([back.stage, back.archivedAt, back.status], ["pending_lead", null, "pending"]);
});

test("moves not on the graph are refused, and Paid only comes from a CJI3 match", () => {
  const refused: [StagedInvoice, string][] = [
    [inv(), "paid"],
    [inv(), "rejected"],
    [inv(), "pending_lead"], // no skipping the steps
    [pd(), "to_be_paid"],
    [pd(), "paid"],
    [walk(inv(), ["with_pm"], ["pending_lead"], ["to_be_paid"]), "paid"], // by hand
    [inv(), "nonsense"],
    [inv({ deletedAt: at }), "with_pm"],
  ];
  for (const [e, to] of refused) assert.notEqual(checkMove(e, to), "", `${stageOf(e)} -> ${to} should be refused`);
  // three steps: Pending -> Approved by hand (from any pending stage) -> Paid by CJI3, only once approved
  for (const stages of [[], [["with_pm"]], [["with_pm"], ["pending_lead"]]] as Step[][])
    assert.equal(checkMove(walk(inv(), ...stages), "to_be_paid"), "");
  for (const stages of [[], [["with_pm"]], [["with_pm"], ["pending_lead"]]] as Step[][])
    assert.match(checkMove(walk(inv(), ...stages), "paid", { byCji3: true }), /cannot be moved to Paid/);
  assert.equal(checkMove(walk(inv(), ["to_be_paid"]), "paid", { byCji3: true }), "");
  assert.match(checkMove(walk(inv(), ["to_be_paid"]), "pending_lead"), /Please give a reason/); // undoing an approval needs a reason
  assert.notEqual(
    checkMove(walk(inv(), ["with_pm"], ["pending_lead"], ["rejected", { note: "Wrong project" }]), "paid", {
      byCji3: true,
    }),
    "",
  ); // but not a rejected one
});

test("an incomplete invoice cannot be approved", () => {
  const draft = inv({ missing: ["Invoice number is required"] });
  assert.match(checkMove(draft, "to_be_paid"), /incomplete/);
  assert.match(checkMove(walk(draft, ["with_pm"], ["pending_lead"]), "to_be_paid"), /incomplete/);
});

test("an undone CJI3 match goes back to the queue the invoice came from", () => {
  const viaPd = walk(pd(), ["paid", { byCji3: true }]);
  assert.deepEqual(
    movesFrom(viaPd, { byCji3: true }).map((m) => m.to),
    ["sent_to_pd"],
  );
  const viaLead = walk(inv(), ["with_pm"], ["pending_lead"], ["to_be_paid"], ["paid", { byCji3: true }]);
  assert.deepEqual(
    movesFrom(viaLead, { byCji3: true }).map((m) => m.to),
    ["to_be_paid"],
  );
  // approved from any pending stage, paid, undone: back to approved
  const approved = walk(inv(), ["to_be_paid"]),
    paid = walk(approved, ["paid", { byCji3: true }]);
  assert.deepEqual([paid.status, movesFrom(paid, { byCji3: true }).map((m) => m.to)], ["paid", ["to_be_paid"]]);
  assert.deepEqual(
    movesFrom({ status: "paid" }, { byCji3: true }).map((m) => m.to),
    ["to_be_paid"],
  ); // paid before paidFrom was kept
  assert.match(checkMove(walk(inv(), ["with_pm"]), "paid"), /by hand/); // never by a person
});

test("invoices from before the process get their stage from their status, and keep their figures", () => {
  assert.deepEqual(
    ["pending", "approved", "paid", "rejected"].map((status) => stageOf({ status })),
    ["received", "to_be_paid", "paid", "rejected"],
  );
  for (const s of STAGES) assert.ok(["pending", "approved", "paid", "rejected"].includes(statusFor(s)), s);
  // the Payment Table reads `status` only: an old record and the same record moved to the matching stage give the same row
  const old = [inv({ status: "paid" })],
    moved = [walk(inv(), ["to_be_paid"], ["paid", { byCji3: true }])];
  const pick = (rows: PaymentRow[]) => rows.map((r) => [r.actualMinor, r.invoicedMinor, r.flag]);
  assert.deepEqual(
    pick(paymentTable([], moved as unknown as FinanceRecord[])),
    pick(paymentTable([], old as unknown as FinanceRecord[])),
  );
  assert.equal(routeOf({ status: "approved" }), "validation");
  assert.ok(MOVES.every((m) => STAGES.includes(m.from) && STAGES.includes(m.to)));
});

test("Reject from any pending stage needs a reason, and a rejected invoice can be restored to Pending; it is never paid", () => {
  for (const stages of [[], [["with_pm"]], [["with_pm"], ["pending_lead"]]] as Step[][]) {
    const e = walk(inv(), ...stages);
    assert.match(checkMove(e, "rejected"), /Please give a reason/);
    assert.equal(checkMove(e, "rejected", { note: "Wrong partner" }), "");
  }
  const rejected = walk(inv(), ["rejected", { note: "Wrong partner" }]);
  assert.deepEqual(
    [
      rejected.status,
      checkMove(rejected, "paid", { byCji3: true }) !== "",
      checkMove(rejected, "pending_lead", { note: "Corrected" }),
    ],
    ["rejected", true, ""],
  );
  assert.notEqual(checkMove(walk(inv(), ["to_be_paid"]), "rejected", { note: "x" }), ""); // an approved one: undo the approval first
});
