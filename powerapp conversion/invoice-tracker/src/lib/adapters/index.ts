import "server-only";
import { serverConfig } from "@/lib/config";
import { linkDocuments } from "./documents-link";
import { fileList } from "./list-file";
import { graphList } from "./list-graph";
import { graphDelivery } from "./mail-graph";
import { outboxMailer } from "./mail-outbox";
import { graphClient, type Graph } from "./microsoft";
import { microsoftSignIn as makeSignIn, type MicrosoftSignIn } from "./microsoft-user";
import type { Documents, ListSource, Mailer } from "./types";

// The outside services, chosen by the settings (LIST_SOURCE, MAIL_VIA, DOCUMENTS_VIA, CHAT; checked in
// src/lib/config.ts). Screens and actions ask here and never name a service themselves. README.md beside
// this file says what each one does now, what it becomes later, and how to switch.

// One Graph client, so the app's access token is asked for once and reused until it runs out; and one List
// reader, so the List's address is looked up from its link only once.
let client: Graph | undefined;
let reader: ListSource | undefined;
let personal: MicrosoftSignIn | undefined;
const readers = new Map<string, ListSource>(); // per person, with LIST_SOURCE=signin
function graph(): Graph {
  const { microsoft } = serverConfig();
  if (!microsoft) throw new Error("Microsoft Graph was asked for while nothing is switched to it.");
  return (client ??= graphClient(microsoft));
}

// The List read where it lives (Microsoft Graph), or null when it cannot be (LIST_SOURCE=file). With
// LIST_SOURCE=graph the app's registration reads it; with LIST_SOURCE=signin, `person`'s own Microsoft
// sign-in (microsoftSignIn() says whether they have one). The Approvals page reads it each time it is opened.
export function listDirect(person?: string): ListSource | null {
  const { adapters, microsoft, signIn } = serverConfig();
  if (adapters.list === "graph" && microsoft) return (reader ??= graphList(graph(), microsoft));
  if (adapters.list === "signin" && signIn && person) {
    const known = readers.get(person);
    if (known) return known;
    const made = graphList(microsoftSignIn()!.graph(person), { listUrl: signIn.listUrl });
    readers.set(person, made);
    return made;
  }
  return null;
}
// People's own Microsoft sign-ins (LIST_SOURCE=signin), or null when the List is not read that way.
export function microsoftSignIn(): MicrosoftSignIn | null {
  const { signIn } = serverConfig();
  return signIn ? (personal ??= makeSignIn(signIn)) : null;
}
// An export of the List, uploaded: the backup, whatever LIST_SOURCE says.
export const listUpload = (): ListSource => fileList;

export function mailer(): Mailer {
  const { adapters, microsoft } = serverConfig();
  return adapters.mail === "graph" && microsoft
    ? outboxMailer(graphDelivery(graph(), microsoft.mailSender))
    : outboxMailer();
}

export const documents = (): Documents => linkDocuments;

export type { Documents, ListSource, Mailer, Outgoing, Sent, Upload } from "./types";
