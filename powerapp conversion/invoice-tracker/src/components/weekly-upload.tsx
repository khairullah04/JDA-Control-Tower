// The weekly files (owner, 2026-11-18: invoice tracking files are uploaded weekly, in Markdown): when the
// last one came in, and a reminder once a week has gone by without one.
const DAY = 86_400_000;
// Whole days since a moment (read when the page is made on the server, not while it is drawn).
const daysSince = (iso: string, now = Date.now()) => Math.floor((now - Date.parse(iso)) / DAY);
// `quiet`: say nothing while the last file is under a week old (the page already says when it was read).
export function WeeklyUpload({ what, last, quiet }: { what: string; last?: string | null; quiet?: boolean }) {
  if (!last)
    return (
      <p className="mb-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
        No {what} has been uploaded yet. Upload this week&apos;s file below.
      </p>
    );
  const days = daysSince(last);
  const on = `${last.slice(8, 10)}/${last.slice(5, 7)}/${last.slice(0, 4)}`;
  const ago = days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
  return days >= 7 ? (
    <p className="mb-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      This week&apos;s {what} is due: the last one was uploaded on {on} ({ago}).
    </p>
  ) : quiet ? null : (
    <p className="mb-3 text-sm text-zinc-600">
      Last {what} uploaded on {on} ({ago}). The next one is due within {7 - days} day{7 - days === 1 ? "" : "s"}.
    </p>
  );
}
