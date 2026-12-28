import "server-only";
import { FinanceError } from "@/lib/data/base";
import { addresses, type Message } from "@/lib/finance/email";
import type { Graph } from "./microsoft";

// Emails, later: sent by Microsoft Graph from one company mailbox (MS_MAIL_SENDER), and kept in that
// mailbox's Sent Items. The app registration needs Mail.Send, limited by IT to that one mailbox.
export function graphDelivery(graph: Graph, sender: string): (message: Message) => Promise<void> {
  const people = (list: string | undefined) => addresses(list).map((address) => ({ emailAddress: { address } }));
  return async ({ to, cc, subject, html }) => {
    if (!addresses(to).length) throw new FinanceError("Please add at least one recipient (To) before sending.");
    await graph.call(`/users/${encodeURIComponent(sender)}/sendMail`, {
      method: "POST",
      body: {
        message: {
          subject,
          body: { contentType: "HTML", content: html },
          toRecipients: people(to),
          ccRecipients: people(cc),
        },
        saveToSentItems: true,
      },
    });
  };
}
