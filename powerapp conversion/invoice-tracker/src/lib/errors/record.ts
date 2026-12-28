// An error, as it is kept in the error log. Pure functions: what is recorded, how long each part may be,
// and what is taken out before anything is stored (keys, tokens, passwords).
export const WHERE = ["page", "action", "route", "proxy", "browser", "job"] as const;
export type Where = (typeof WHERE)[number];
export const WHERE_LABEL: Record<Where, string> = {
  page: "Showing a page",
  action: "Saving or sending something",
  route: "A download or file",
  proxy: "Before a page",
  browser: "In the browser",
  job: "Background work",
};

export type ErrorContext = {
  where: Where;
  what?: string; // what was being done, in words: "Save invoice", "Upload picture"
  path?: string; // the address, without its query (a query can hold what someone typed)
  method?: string;
  by?: string; // who was signed in, when known
  digest?: string; // Next.js's own identifier for an error on a page, shown to the person
};
export type ErrorRecord = {
  ref: string; // what the person is shown, and what finds the record again
  at: string;
  where: Where;
  what: string;
  path: string;
  method: string;
  by: string;
  name: string;
  message: string;
  stack: string;
  digest: string;
};

const MAX = { message: 2000, stack: 8000, short: 300 };
// Never into the log: private keys, bearer tokens, session cookies, passwords and secrets in a setting or a
// query, and anything shaped like a signed token.
const SECRETS: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]+-----[\s\S]*?-----END [A-Z ]+-----/g, "[private key removed]"],
  [/\bBearer\s+[\w.~+/=-]+/gi, "Bearer [removed]"],
  [
    /\b(__session|password|passwd|secret|token|api[_-]?key|client_secret|authorization)(["']?\s*[:=]\s*["']?)[^\s"',;&}]+/gi,
    "$1$2[removed]",
  ],
  [/\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}\b/g, "[token removed]"],
];
export const scrub = (text: string): string => SECRETS.reduce((t, [re, to]) => t.replace(re, to), text);
const cut = (v: unknown, max: number): string =>
  scrub(typeof v === "string" ? v : v == null ? "" : String(v)).slice(0, max);

// A reference a person can read out: 8 letters and digits, none easily mistaken for another.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const makeRef = (bytes: Uint8Array): string =>
  Array.from(bytes.slice(0, 8), (b) => ALPHABET[b % ALPHABET.length]).join("");

// Whatever was thrown (an Error, a string, anything) as a record. `ref` is the page's digest when
// Next.js gave one, so the reference on the person's screen is the one in the log.
export function errorRecord(thrown: unknown, context: ErrorContext, at: string, ref: string): ErrorRecord {
  const e = thrown instanceof Error ? thrown : null;
  const digest = cut(context.digest ?? (thrown as { digest?: unknown } | null)?.digest, 100);
  let detail = "";
  if (!e)
    try {
      detail = typeof thrown === "string" ? thrown : JSON.stringify(thrown);
    } catch {
      detail = String(thrown);
    }
  return {
    ref: digest || ref,
    at,
    where: WHERE.includes(context.where) ? context.where : "job",
    what: cut(context.what, MAX.short),
    path: cut((context.path ?? "").split("?")[0], MAX.short),
    method: cut(context.method, 10).toUpperCase(),
    by: cut(context.by, MAX.short),
    name: cut(e?.name ?? "Thrown value", 100),
    message: cut(e ? e.message : detail, MAX.message) || "(no message)",
    stack: cut(e?.stack, MAX.stack),
    digest,
  };
}

// One line for the host's log, in the shape Google Cloud's Error Reporting groups by itself: severity
// ERROR and a message that is the stack trace.
export const logLine = (r: ErrorRecord): string =>
  JSON.stringify({
    severity: "ERROR",
    message: r.stack || `${r.name}: ${r.message}`,
    ref: r.ref,
    where: r.where,
    what: r.what,
    path: r.path,
    method: r.method,
    by: r.by,
  });
