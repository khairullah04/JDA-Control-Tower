// The approval-request email for invoices chosen from the Microsoft List: HTML that Outlook desktop
// renders as written (it uses Word's engine: tables only, inline styles only, no flex or grid, system
// fonts), its subject, and the .eml file that opens in Outlook as an editable draft. Every piece of text
// from the List is escaped, so nothing in it can become markup. Pure functions.
import { fmt, type Minor } from "./money";
import type { Proof } from "./list";

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escHtml = (s: unknown): string => String(s ?? "").replace(/[&<>"']/g, (c) => ESCAPES[c]);
const two = (n: number) => String(n).padStart(2, "0");
const ddmmyyyy = (d: Date) => `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()}`;
const amount = (minor: Minor | null | undefined, currency: string) =>
  minor == null ? "—" : `${escHtml(currency || "")} ${escHtml(fmt(minor, currency || "MYR"))}`.trim();

export const subjectFor = (jdaName: string, count: number, date = new Date()): string =>
  `[${jdaName}] Invoice Approval Request – ${count} invoice${count === 1 ? "" : "s"} – ${ddmmyyyy(date)}`;

const FONT = "font-family:'Segoe UI',Arial,sans-serif";
const cell = (extra = "") =>
  `style="${FONT};font-size:13px;color:#1f2a2e;padding:8px 10px;border:1px solid #d9e1e3;vertical-align:top;${extra}"`;

export type EmailItem = {
  invoiceNo: string;
  partner: string;
  description: string;
  amountMinor: Minor | null;
  /** With tax, when the List gives it (then the email shows both columns). */
  withTaxMinor?: Minor | null;
  currency: string;
  proofs?: Proof[];
};
// Totals are per currency: mixed currencies are listed, never added together.
export function emailHtml({
  jdaName,
  items,
  recipient = "",
  sender = "",
  senderTitle = "",
}: {
  jdaName: string;
  items: EmailItem[];
  recipient?: string;
  sender?: string;
  /** The sender's designation, under their name (optional). */
  senderTitle?: string;
}): string {
  // both amounts when the List gives the amount with tax (owner, 2026-11-20)
  const both = items.some((i) => i.withTaxMinor != null);
  const sum = (pick: (i: EmailItem) => Minor | null | undefined) => {
    const totals = new Map<string, Minor>();
    for (const i of items) {
      const m = pick(i);
      if (m != null) totals.set(i.currency || "", (totals.get(i.currency || "") || 0) + m);
    }
    return [...totals].map(([c, m]) => amount(m, c)).join("<br>") || "—";
  };
  const links = (proofs: Proof[]) =>
    proofs.length
      ? proofs
          .map(
            (p, n) =>
              `<a href="${escHtml(p.url)}" style="color:#00857c;text-decoration:underline">${escHtml(p.label || `Document ${n + 1}`)}</a>`,
          )
          .join("<br>")
      : '<span style="color:#8a5a12">None</span>';
  const head = [
    "No.",
    "Invoice No.",
    "Partner",
    "Description",
    ...(both ? ["Amount before tax", "Amount with tax"] : ["Amount"]),
    "Supporting Documents",
  ]
    .map(
      (h) =>
        `<th align="${h.startsWith("Amount") ? "right" : "left"}" style="${FONT};font-size:13px;font-weight:bold;color:#ffffff;background-color:#013d39;padding:9px 10px;border:1px solid #013d39">${h}</th>`,
    )
    .join("");
  const rows = items
    .map((i, n) => {
      const zebra = n % 2 ? "background-color:#f2f7f7;" : "background-color:#ffffff;";
      return `<tr><td ${cell(zebra)}>${n + 1}</td><td ${cell(zebra + "font-weight:bold;")}>${escHtml(i.invoiceNo) || "—"}</td><td ${cell(zebra)}>${escHtml(i.partner) || "—"}</td>
      <td ${cell(zebra)}>${escHtml(i.description) || "—"}</td><td align="right" ${cell(zebra + "text-align:right;white-space:nowrap;")}>${amount(i.amountMinor, i.currency)}</td>${both ? `<td align="right" ${cell(zebra + "text-align:right;white-space:nowrap;")}>${i.withTaxMinor == null ? "—" : amount(i.withTaxMinor, i.currency)}</td>` : ""}<td ${cell(zebra)}>${links(i.proofs || [])}</td></tr>`;
    })
    .join("\n");
  const totalCell = (t: string) =>
    `<td align="right" ${cell("background-color:#e7f4f3;font-weight:bold;text-align:right;white-space:nowrap;")}>${t}</td>`;
  const total = totalCell(sum((i) => i.amountMinor)) + (both ? totalCell(sum((i) => i.withTaxMinor)) : "");
  const plural = items.length === 1 ? "" : "s";
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escHtml(subjectFor(jdaName, items.length))}</title></head>
<body style="margin:0;padding:0;background-color:#ffffff">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse"><tr><td style="padding:16px">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;max-width:900px">
<tr><td style="${FONT};font-size:14px;color:#1f2a2e;padding:0 0 12px">Dear ${escHtml(recipient) || "[Project Lead]"},</td></tr>
<tr><td style="${FONT};font-size:14px;color:#1f2a2e;padding:0 0 16px">Please find below ${items.length} invoice${plural} for <b>${escHtml(jdaName)}</b> for your review and approval. The supporting documents are linked against each invoice.</td></tr>
<tr><td style="padding:0 0 16px">
<table cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;border:1px solid #d9e1e3">
<tr>${head}</tr>
${rows}
<tr><td colspan="4" align="right" ${cell("background-color:#e7f4f3;font-weight:bold;text-align:right;")}>TOTAL</td>${total}<td ${cell("background-color:#e7f4f3;")}></td></tr>
</table></td></tr>
<tr><td style="${FONT};font-size:14px;color:#1f2a2e;padding:0 0 16px">Should you require any further information, please do not hesitate to contact me.</td></tr>
<tr><td style="${FONT};font-size:14px;color:#1f2a2e;padding:0 0 16px">Thank you.</td></tr>
<tr><td style="${FONT};font-size:14px;color:#1f2a2e">Yours sincerely,<br><br><b>${escHtml(sender) || "[Your name]"}</b>${senderTitle.trim() ? `<br>${escHtml(senderTitle.trim())}` : ""}</td></tr>
</table></td></tr></table>
</body></html>`;
}

// A header value with non-ASCII characters (the subject's dash), as RFC 2047 encoded words.
const utf8B64 = (s: string) => Buffer.from(s, "utf8").toString("base64");
const headerText = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${utf8B64(s)}?=`);
// No header injection through a recipient or subject: a line break cannot start a new header.
const oneLine = (s: unknown) =>
  String(s ?? "")
    .replace(/[\r\n]+/g, " ")
    .trim();

export type Message = { to?: string; cc?: string; subject: string; html: string };
// The .eml file: an unsent message (X-Unsent: 1), so Outlook opens it as a draft to edit and send.
export function emlFile({ to = "", cc = "", subject, html, date = new Date() }: Message & { date?: Date }): string {
  const body = utf8B64(html).replace(/.{1,76}/g, "$&\r\n");
  return [
    "X-Unsent: 1",
    `To: ${oneLine(to)}`,
    ...(oneLine(cc) ? [`Cc: ${oneLine(cc)}`] : []),
    `Subject: ${headerText(oneLine(subject))}`,
    `Date: ${date.toUTCString()}`,
    "MIME-Version: 1.0",
    "Content-Type: text/html; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    body,
  ].join("\r\n");
}

// mailto: with the subject and recipients only. The body never goes in it: it would not be formatted
// and would be cut short; it is pasted from the clipboard instead.
export const mailtoLink = ({ to = "", cc = "", subject }: Omit<Message, "html">): string =>
  `mailto:${encodeURIComponent(oneLine(to)).replace(/%40/g, "@").replace(/%2C/gi, ",")}?${[
    cc && `cc=${encodeURIComponent(oneLine(cc))}`,
    `subject=${encodeURIComponent(oneLine(subject))}`,
  ]
    .filter(Boolean)
    .join("&")}`;

// "a@x.com; b@x.com, c@x.com" -> the addresses, one each.
export const addresses = (list: string | undefined): string[] =>
  String(list ?? "")
    .split(/[,;]/)
    .map((a) => a.trim())
    .filter(Boolean);
