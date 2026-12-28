"use client";
import { useRef, useState, useTransition } from "react";
import { Result } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { uploadCji3, type UploadResult } from "./actions";

// Uploading a CJI3 file (owner, 2026-11-19: "when I upload the CJI3 I want it to automatch"): one click,
// Upload and match, saves the file's lines and matches them, and every line still waiting, to invoices.
// Preview is optional: it reads the file and says what an upload would do, saving nothing. An upload can
// be deleted afterwards (the Uploads list below).
export function UploadForm({ group, label }: { group: string; label: string }) {
  const form = useRef<HTMLFormElement>(null);
  const [state, setState] = useState<UploadResult>({});
  const [pending, start] = useTransition();
  const send = (mode: "preview" | "import") => {
    if (!form.current) return;
    const data = new FormData(form.current);
    data.set("mode", mode);
    start(async () => {
      const out = await uploadCji3({}, data);
      setState(out);
      if (mode === "import" && out.ok) form.current?.reset();
    });
  };
  const p = state.preview;
  return (
    <form ref={form} onSubmit={(e) => (e.preventDefault(), send("preview"))} className="space-y-3">
      <input type="hidden" name="group" value={group} />
      <div className="space-y-1">
        <Label htmlFor="file">
          This week&apos;s CJI3 file for {label} (Markdown .md, or .xlsx or .csv; up to 4 MB)
        </Label>
        <Input
          id="file"
          name="file"
          type="file"
          accept=".md,.markdown,.xlsx,.csv"
          required
          className="max-w-md"
          onChange={() => setState({})}
        />
        <p className="text-xs text-zinc-600">
          A Markdown file with the CJI3 table (the SAP columns, WBS Element included).{" "}
          <a href="/templates/cji3-weekly.md" download className="underline">
            Download a template
          </a>
          .
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={pending} onClick={() => send("import")}>
          {pending ? "Please wait…" : "Upload and match"}
        </Button>
        <Button type="submit" variant="outline" disabled={pending}>
          Preview only (nothing is saved)
        </Button>
      </div>
      <Result state={state} />
      {p && (
        <div className="rounded-md border bg-zinc-50 px-3 py-2 text-sm">
          <p>
            {p.read} line{p.read === 1 ? "" : "s"} read:{" "}
            <strong>
              {p.added} new payment line{p.added === 1 ? "" : "s"}
            </strong>
            .
          </p>
          {p.repeats > 0 && (
            <p className="mt-2 text-amber-900">
              {p.repeats} line{p.repeats === 1 ? " is" : "s are"} identical to lines uploaded before. These are kept as
              new payments (each file holds only new payments). If this file repeats payments already uploaded, please
              do not upload it.
            </p>
          )}
          {p.malformed.length > 0 && (
            <>
              <p className="mt-2 text-amber-900">
                {p.malformed.length} line{p.malformed.length === 1 ? "" : "s"} could not be read and{" "}
                {p.malformed.length === 1 ? "is" : "are"} left out:
              </p>
              <ul className="list-disc pl-5 text-amber-900">
                {p.malformed.slice(0, 20).map((m) => (
                  <li key={m.line}>
                    Line {m.line}: {m.why}
                  </li>
                ))}
                {p.malformed.length > 20 && <li>…and {p.malformed.length - 20} more.</li>}
              </ul>
            </>
          )}
        </div>
      )}
    </form>
  );
}
