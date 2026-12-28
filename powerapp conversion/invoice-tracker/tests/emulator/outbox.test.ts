import { beforeEach, describe, expect, it } from "vitest";
import { listOutbox, markOutboxSent, outboxEml, outboxMailer, outboxMessage } from "@/lib/adapters/mail-outbox";
import { FinanceError } from "@/lib/data/base";
import { listAudit } from "@/lib/data/audit";
import { ACTOR, clearDatabase } from "./helpers";

// The outbox on the Firestore emulator: every email the app writes is kept, whether it is downloaded as an
// .eml (now) or sent by Microsoft Graph (later, faked here).
const message = {
  by: ACTOR,
  jdaId: "jda1",
  to: "lead@petronas.com",
  subject: "[JDA 1] Invoice Approval Request – 1 invoice",
  html: "<p>Hi ✓</p>",
};

describe("the outbox", () => {
  beforeEach(clearDatabase);

  it("keeps a message to download as an .eml, with a line in the audit log", async () => {
    const mailer = outboxMailer();
    const { id, delivered } = await mailer.send(message);
    expect([mailer.name, delivered]).toEqual(["outbox", false]);
    expect(await outboxMessage(id)).toMatchObject({ ...message, cc: "", via: "outbox", sentAt: null });

    const { filename, content } = await outboxEml(id);
    expect(filename).toBe("JDA-1-Invoice-Approval-Request-1-invoice.eml");
    const [head, body] = content.split("\r\n\r\n");
    expect(head.split("\r\n")).toEqual(expect.arrayContaining(["X-Unsent: 1", "To: lead@petronas.com"]));
    expect(Buffer.from(body.replace(/\r\n/g, ""), "base64").toString("utf8")).toBe("<p>Hi ✓</p>");

    const [line] = await listAudit({ entityId: id });
    expect([line.kind, line.action, line.by, line.jdaId, line.ref]).toEqual([
      "email",
      "create",
      ACTOR,
      "jda1",
      `Email ${message.subject}`,
    ]);
    await expect(outboxMessage("nothing")).rejects.toMatchObject({ status: 404 });
  });

  it("marks a message sent once the delivery succeeds; a failed delivery is kept, says why, and can be sent by hand", async () => {
    const delivered: string[] = [];
    const sending = outboxMailer(async (m) => void delivered.push(m.subject));
    const sent = await sending.send({ ...message, subject: "First" });
    expect([sending.name, sent.delivered, delivered]).toEqual(["graph", true, ["First"]]);
    expect((await outboxMessage(sent.id)).sentAt).toMatch(/^\d{4}-\d\d-\d\dT/);

    const failing = outboxMailer(async () => {
      throw new FinanceError("Microsoft could not be reached at the moment. Please try again in a minute.", 502);
    });
    const kept = await failing.send({ ...message, subject: "Second" });
    expect([kept.delivered, kept.problem]).toEqual([
      false,
      "Microsoft could not be reached at the moment. Please try again in a minute.",
    ]);
    await markOutboxSent(kept.id); // sent by hand from Outlook instead
    await markOutboxSent(sent.id); // already sent: its time stays
    expect((await outboxMessage(kept.id)).sentAt).toMatch(/^\d{4}-/);
    const outbox = await listOutbox();
    expect(outbox.map((m) => [m.subject, m.via, !!m.sentAt]).sort()).toEqual([
      ["First", "graph", true],
      ["Second", "graph", true],
    ]);
    expect("html" in outbox[0]).toBe(false);
  });

  it("refuses a message with no subject, and writes nothing", async () => {
    await expect(outboxMailer().send({ ...message, subject: " " })).rejects.toThrow(/Please add a subject/);
    expect(await listOutbox()).toEqual([]);
  });
});
