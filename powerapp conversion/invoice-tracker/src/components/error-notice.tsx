"use client";

// What a person sees when a page breaks: that it did, a way to try again, and a reference to report.
// It only shows; it sends nothing anywhere (the public pages use it as it is).
export const digestOf = (error: unknown): string =>
  error instanceof Error && "digest" in error ? String(error.digest ?? "") : "";

export function ErrorNotice({ reference, retry }: { reference: string; retry: () => void }) {
  return (
    <div role="alert" className="mx-auto max-w-xl px-4 py-16">
      <h1 className="text-2xl font-semibold tracking-tight">Something went wrong</h1>
      <p className="mt-3 text-zinc-700">
        This page could not be shown. Nothing you saved before is lost. Try again; if it keeps happening, report it
        {reference ? " with the reference below." : "."}
      </p>
      {reference && (
        <p className="mt-3 text-sm">
          Reference: <code className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono">{reference}</code>
        </p>
      )}
      <button
        type="button"
        onClick={() => retry()}
        className="mt-6 rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700"
      >
        Try again
      </button>
    </div>
  );
}
