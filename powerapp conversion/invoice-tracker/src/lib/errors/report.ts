import "server-only";
import { randomBytes } from "node:crypto";
import { db } from "@/lib/firebase/admin";
import { withTimeLimit } from "@/lib/data/time-limit";
import { errorRecord, logLine, makeRef, type ErrorContext, type ErrorRecord } from "./record";

// The error log. When something goes wrong that the app did not expect, it is:
//   1. written to the host's log as one line (always; on Google Cloud, Error Reporting picks it up), and
//   2. kept in the `errors` collection with a short reference, for the Errors page.
// The person sees that reference, so "it broke" can be matched to exactly what happened.
//
// Reporting must never make things worse: it has a time limit, it cannot throw, and it stops keeping
// records (the log line still goes) when errors arrive faster than one a second for a minute.
const COLLECTION = "errors";
const KEEP_DAYS = 90;
const PER_MINUTE = 60;
const TIME_LIMIT_MS = 3000;

const shared = globalThis as typeof globalThis & { jdaErrorTimes?: number[] };
const recent = (shared.jdaErrorTimes ??= []);
function roomToKeep(now: number): boolean {
  while (recent.length && recent[0] < now - 60_000) recent.shift();
  if (recent.length >= PER_MINUTE) return false;
  recent.push(now);
  return true;
}

/** Records something that went wrong, and gives back the reference to show the person. */
export async function reportError(thrown: unknown, context: ErrorContext): Promise<string> {
  let record: ErrorRecord;
  try {
    record = errorRecord(thrown, context, new Date().toISOString(), makeRef(randomBytes(8)));
    console.error(logLine(record));
  } catch {
    console.error("An error could not be described:", thrown);
    return "";
  }
  if (!roomToKeep(Date.now())) return record.ref;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const expireAt = new Date(Date.now() + KEEP_DAYS * 24 * 3600 * 1000); // Firestore can delete it then (README.md, a TTL policy on errors.expireAt)
    await Promise.race([
      db()
        .collection(COLLECTION)
        .add({ ...record, expireAt }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("no answer in time")), TIME_LIMIT_MS);
      }),
    ]);
  } catch (e) {
    console.error(`The error ${record.ref} could not be kept in the error log: ${(e as Error).message}`);
  } finally {
    clearTimeout(timer);
  }
  return record.ref;
}

/** The error log, newest first. */
export async function listErrors(limit = 200): Promise<ErrorRecord[]> {
  const snap = await withTimeLimit(
    db()
      .collection(COLLECTION)
      .orderBy("at", "desc")
      .limit(Math.min(Math.max(limit, 1), 500))
      .get(),
  );
  return snap.docs.map((d) => {
    const record = d.data();
    delete record.expireAt;
    return record as ErrorRecord;
  });
}

/** What a person is told when something unexpected went wrong. */
export const sorry = (ref: string, what = "That did not go through."): string =>
  `${what} Please try again in a minute.${ref ? ` If the problem persists, please report it with this reference: ${ref}.` : ""}`;
