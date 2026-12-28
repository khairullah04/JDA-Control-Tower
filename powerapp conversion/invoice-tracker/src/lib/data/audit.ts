import "server-only";
import { db } from "@/lib/firebase/admin";
import { COLL, type AuditLine } from "./base";
import { withTimeLimit } from "./time-limit";

// The audit log, newest first: for one record, one JDA, or everything (at most `limit` lines).
export async function listAudit({
  entityId,
  jdaId,
  limit = 200,
}: { entityId?: string; jdaId?: string; limit?: number } = {}): Promise<AuditLine[]> {
  const n = Math.min(Math.max(limit, 1), 500);
  let query = db().collection(COLL.audit) as FirebaseFirestore.Query;
  if (entityId) query = query.where("entityId", "==", entityId);
  else if (jdaId) query = query.where("jdaId", "==", jdaId);
  // everything: only the newest lines are read, not the whole log (code review, 2026-11-24: on the free plan
  // each line read counts against the 50,000 reads a day). A filter needs no index this way; its lines are few.
  else query = query.orderBy("at", "desc").limit(n);
  const snap = await withTimeLimit(query.get());
  return snap.docs
    .map((d) => d.data() as AuditLine)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, n);
}
