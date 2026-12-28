import { Suspense } from "react";
import { requireUser } from "@/lib/auth/session";
import { listErrors } from "@/lib/errors/report";
import { WHERE_LABEL } from "@/lib/errors/record";
import { Loading, PageTitle } from "@/components/bits";

// The error log: everything that went wrong that the app did not expect, newest first. A refusal with a
// reason ("Invoice number is required") is not an error and is not here.
type Search = Promise<{ q?: string }>;
const when = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)} ${iso.slice(11, 16)} UTC`;

export default function ErrorsPage({ searchParams }: { searchParams: Search }) {
  return (
    <>
      <PageTitle title="Error log">
        What went wrong that the app did not expect, for the last 90 days. When someone reports a problem with a
        reference, search for it here. Each entry says what was being done, by whom, and where in the code it broke.
      </PageTitle>
      <Suspense fallback={<Loading what="the error log" />}>
        <Body searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Body({ searchParams }: { searchParams: Search }) {
  await requireUser();
  const q = ((await searchParams).q ?? "").trim().toLowerCase();
  const all = await listErrors(500);
  const shown = q
    ? all.filter((e) => [e.ref, e.message, e.path, e.by, e.what, e.name].some((v) => v.toLowerCase().includes(q)))
    : all;
  return (
    <>
      <form className="mb-4 flex flex-wrap items-center gap-2" method="get">
        <input
          name="q"
          defaultValue={q}
          placeholder="Reference, message, address or person"
          aria-label="Search the error log"
          className="h-9 min-w-72 rounded-md border bg-white px-3 text-sm"
        />
        <button type="submit" className="h-9 rounded-md border bg-white px-3 text-sm hover:bg-zinc-100">
          Search
        </button>
      </form>
      <p className="mb-3 text-sm text-zinc-600">
        {shown.length} of {all.length} {all.length === 1 ? "entry" : "entries"}
        {all.length >= 500 && " (the newest 500)"}.
      </p>
      <ul className="space-y-3">
        {shown.map((e, i) => (
          <li key={`${e.ref}-${i}`} className="rounded-lg border bg-white p-4">
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <code className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono font-semibold">{e.ref}</code>
              <span className="text-zinc-600">{when(e.at)}</span>
              <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-900">
                {WHERE_LABEL[e.where] ?? e.where}
              </span>
              {e.by && <span className="text-zinc-600">{e.by}</span>}
            </p>
            <p className="mt-2 font-medium break-words">
              {e.name}: {e.message}
            </p>
            <p className="mt-1 text-sm break-all text-zinc-600">
              {[e.method, e.path].filter(Boolean).join(" ")}
              {e.what && ` · ${e.what}`}
            </p>
            {e.stack && (
              <details className="mt-2">
                <summary className="cursor-pointer text-sm text-zinc-700">Where in the code</summary>
                <pre className="mt-2 max-h-80 overflow-auto rounded-md bg-zinc-950 p-3 text-xs text-zinc-100">
                  {e.stack}
                </pre>
              </details>
            )}
          </li>
        ))}
        {!shown.length && (
          <li className="text-sm text-zinc-600">
            {all.length ? "Nothing matches." : "Nothing has gone wrong. No errors are recorded."}
          </li>
        )}
      </ul>
    </>
  );
}
