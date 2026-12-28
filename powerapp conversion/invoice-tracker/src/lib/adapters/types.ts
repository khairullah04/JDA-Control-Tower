import type { ListRows, Proof } from "@/lib/finance/list";
import type { Message } from "@/lib/finance/email";

// What the app asks of each outside service. A screen or action uses these shapes only (through
// ./index.ts), never a particular service, so switching a service is a setting, not a rewrite.

export type Upload = { name: string; bytes: Buffer };

/** The invoices waiting for approval, as rows of { column name: value }. */
export type ListSource = {
  name: "file" | "graph";
  /** true: the person uploads an export of the List; false: the List is read where it lives. */
  needsFile: boolean;
  rows(upload?: Upload): Promise<ListRows>;
};

export type Outgoing = Message & { by: string; jdaId?: string };
export type Sent = {
  id: string; // the message's id in the outbox
  delivered: boolean; // false: it waits in the outbox, to be downloaded (.eml) and sent from Outlook
  problem?: string; // why a sending that was tried did not happen (the message is still in the outbox)
};
/** Emails the app writes (the approval request). Every message is kept in the outbox, sent or not. */
export type Mailer = {
  name: "outbox" | "graph";
  send(message: Outgoing): Promise<Sent>;
};

/** An invoice's supporting documents. */
export type Documents = {
  name: "link";
  /** A link someone typed or the List held -> the address to keep. Refuses anything but http(s). */
  link(url: string): string;
  /** Keeps a file and gives back its link. null: this version takes links only. */
  upload: null | ((file: Upload, by: string) => Promise<Proof>);
};
