// A comma-separated list of emails, read case-insensitively (the role lists in roles.ts).
export const parseEmails = (value: string | undefined): string[] =>
  String(value ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
