import "server-only";
import { createHash } from "node:crypto";
import type { DocumentReference, Transaction } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { withTimeLimit } from "./time-limit";
import type { Change } from "@/lib/finance/core";
export type { Change };

// The collections, in one place. Only the server writes any of them (firebase/firestore.rules).
export const COLL = {
  jdas: "jdas",
  projects: "projects",
  invoices: "invoices",
  sanctioned: "sanctioned",
  invoiceKeys: "invoiceKeys", // one per live invoice's JDA + number + project: what makes a duplicate impossible
  stages: "stages", // every move of an invoice: who, when, from, to, note
  cji3Lines: "cji3Lines",
  cji3Imports: "cji3Imports",
  audit: "audit", // who saved what, when (the Audit log)
  settings: "settings",
  outbox: "outbox", // emails the app wrote (src/lib/adapters/mail-outbox.ts)
  listPulls: "listPulls", // the Microsoft List as last read (src/lib/data/list.ts)
  listEmails: "listEmails", // each approval request: which invoices, to whom, sent or not
  site: "site", // the public site's content: the only collection a public page reads (src/lib/site/store.ts)
  reports: "progressReports", // one per JDA: projects, tasks, key updates, challenges (src/lib/data/progress.ts)
  progressDrafts: "progressDrafts", // an uploaded progress workbook, read and waiting to be published or discarded
  progressVersions: "progressVersions", // a JDA's progress report as it was before a workbook or a restore replaced it
  progressWeeks: "progressWeeks", // one per JDA per week: its figures as reported that week (the S-curve's actual line)
  msSignIns: "msSignIns", // people's own Microsoft sign-ins, locked (src/lib/adapters/microsoft-user.ts)
} as const;

// A refusal to show the person: the message says what to do. `status` is the HTTP status for it.
export class Refusal extends Error {
  constructor(
    message: string,
    readonly status = 400,
    readonly details: string[] = [],
  ) {
    super(message);
  }
}

// The Invoice Tracker's name for it (its code came from before the rename): the same class.
export { Refusal as FinanceError };

export const now = (): string => new Date().toISOString();
export const ref = (coll: string, id: string): DocumentReference => db().collection(coll).doc(id);
export const newId = (coll: string): string => db().collection(coll).doc().id;
export const hashId = (text: string): string => createHash("sha256").update(text).digest("hex").slice(0, 40);

// Every write is one transaction: what it reads is checked again when it commits, so two people saving at
// once cannot both pass a check. Firestore may run `work` again when that happens, so `work` must only read
// and return what to write: no changes to anything outside it (reviews LOG-09).
export const transact = <T>(work: (tx: Transaction) => Promise<T>): Promise<T> =>
  withTimeLimit(db().runTransaction(work), 20_000);

/** A line of the audit log: who did what to which record, and what changed. */
export type AuditLine = {
  at: string;
  by: string;
  kind: string; // entry | sanctioned | cji3 | settings | project | email | list | progress | site
  entityId: string;
  ref: string; // how the record is named: "Invoice IN-1", "Sanctioned IBM-2508"
  jdaId: string;
  projectId: string;
  action: string; // create | edit | delete | restore | stage | match | import
  changes: Change[];
};
// Written in the same transaction as the change it describes, so neither can exist without the other.
export function audit(tx: Transaction, line: Omit<AuditLine, "at"> & { at?: string }): void {
  tx.set(ref(COLL.audit, newId(COLL.audit)), { at: now(), ...line });
}
