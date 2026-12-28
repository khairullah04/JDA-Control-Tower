import "server-only";
import { db } from "@/lib/firebase/admin";
import { COLL, FinanceError, audit, newId, now, ref, transact } from "@/lib/data/base";
import { withTimeLimit } from "@/lib/data/time-limit";
import { reportError } from "@/lib/errors/report";
import { emlFile, type Message } from "@/lib/finance/email";
import type { Mailer, Outgoing } from "./types";

// Emails, now: every message the app writes is kept in the outbox (a collection only the server can
// reach). With no delivery it waits there, to be downloaded as an .eml file that Outlook opens as a draft
// to check and send. With a delivery (Microsoft Graph, later) it is sent and marked; if the sending fails
// it is still in the outbox and the answer says why (`problem`), so nothing written is ever lost and the
// .eml remains as the way out.

export type OutboxMessage = Required<Message> & {
  id: string;
  at: string;
  by: string;
  jdaId: string;
  via: Mailer["name"];
  sentAt: string | null;
};
// A document may hold 1 MiB; an approval request is a table of invoices, far below this.
const MAX_HTML_BYTES = 700_000;

export function outboxMailer(deliver?: (message: Message) => Promise<void>): Mailer {
  const name = deliver ? "graph" : "outbox";
  return {
    name,
    async send({ by, jdaId = "", to = "", cc = "", subject, html }: Outgoing) {
      if (!subject.trim()) throw new FinanceError("Please add a subject to the email.");
      if (Buffer.byteLength(html, "utf8") > MAX_HTML_BYTES)
        throw new FinanceError("The email is too long to keep. Send fewer invoices at a time.");
      const id = newId(COLL.outbox);
      const message: OutboxMessage = { id, at: now(), by, jdaId, via: name, to, cc, subject, html, sentAt: null };
      await transact(async (tx) => {
        tx.set(ref(COLL.outbox, id), message);
        audit(tx, {
          by,
          kind: "email",
          entityId: id,
          ref: `Email ${subject}`,
          jdaId,
          projectId: "",
          action: "create",
          changes: [],
        });
      });
      if (!deliver) return { id, delivered: false };
      try {
        await deliver({ to, cc, subject, html }); // outside the transaction: a sending is never done twice
      } catch (e) {
        if (!(e instanceof FinanceError)) await reportError(e, { where: "job", what: "Send an email", by });
        const problem = e instanceof FinanceError ? e.message : "The email could not be sent just now.";
        return { id, delivered: false, problem };
      }
      await withTimeLimit(ref(COLL.outbox, id).update({ sentAt: now() }));
      return { id, delivered: true };
    },
  };
}

// The outbox, newest first (without the bodies: a list does not need them).
export async function listOutbox(limit = 100): Promise<Omit<OutboxMessage, "html">[]> {
  const snap = await withTimeLimit(
    db()
      .collection(COLL.outbox)
      .orderBy("at", "desc")
      .limit(Math.min(Math.max(limit, 1), 500))
      .select("at", "by", "jdaId", "via", "to", "cc", "subject", "sentAt")
      .get(),
  );
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<OutboxMessage, "id" | "html">) }));
}

export async function outboxMessage(id: string): Promise<OutboxMessage> {
  const snap = await withTimeLimit(ref(COLL.outbox, id).get());
  if (!snap.exists) throw new FinanceError("That email is not in the outbox.", 404);
  return snap.data() as OutboxMessage;
}

// The message as a file Outlook opens as an unsent draft, and a safe name for it.
export async function outboxEml(id: string): Promise<{ filename: string; content: string }> {
  const m = await outboxMessage(id);
  const name = m.subject.replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "") || "email";
  return { filename: `${name.slice(0, 80)}.eml`, content: emlFile({ ...m, date: new Date(m.at) }) };
}

// A person says they sent it themselves (from Outlook, with the .eml). Marked once; the first time stays.
export async function markOutboxSent(id: string): Promise<void> {
  await transact(async (tx) => {
    const snap = await tx.get(ref(COLL.outbox, id));
    if (snap.exists && !snap.get("sentAt")) tx.update(ref(COLL.outbox, id), { sentAt: now() });
  });
}
