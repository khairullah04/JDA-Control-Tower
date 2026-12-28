"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { checkMicrosoftSignIn, signOutOfMicrosoft, startMicrosoftSignIn, type SignInStep } from "./microsoft-actions";

type Waiting = { code: string; link: string; until: string; every: number };

// Sign in to Microsoft with your own work account, so the List is read with your access. The page shows a
// code; you type it at Microsoft's address (a new tab) and sign in there; this page notices by itself.
export function MicrosoftSignIn({ account, waiting }: { account?: string; waiting?: Waiting }) {
  const router = useRouter();
  const [code, setCode] = useState<Waiting | undefined>(waiting);
  const [note, setNote] = useState<{ ok?: string; error?: string }>({});
  const [pending, start] = useTransition();

  // While a code is shown: ask the server every few seconds whether the sign-in is done.
  useEffect(() => {
    if (!code) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const ask = async () => {
      if (stop) return;
      if (Date.parse(code.until) <= Date.now()) {
        setCode(undefined);
        setNote({ error: "The code expired before the sign-in was completed. Please start again." });
        return;
      }
      const out: SignInStep = await checkMicrosoftSignIn().catch(() => ({ state: "waiting" }) as const);
      if (stop) return;
      if (out.state === "waiting") timer = setTimeout(ask, code.every * 1000);
      else {
        setCode(undefined);
        setNote(out.state === "in" ? { ok: out.message } : { error: out.error });
        router.refresh();
      }
    };
    timer = setTimeout(ask, code.every * 1000);
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [code, router]);

  const begin = () =>
    start(async () => {
      setNote({});
      const out = await startMicrosoftSignIn();
      if (out.state === "waiting" && out.code && out.link && out.until && out.every)
        setCode({ code: out.code, link: out.link, until: out.until, every: out.every });
      else setNote({ error: out.state === "out" ? out.error : undefined });
    });
  const leave = () =>
    start(async () => {
      const out = await signOutOfMicrosoft();
      setNote(out.state === "out" && out.error ? { error: out.error } : { ok: "Signed out of Microsoft." });
      router.refresh();
    });

  return (
    <div className="mb-4 rounded-md border bg-zinc-50 p-3 text-sm" data-testid="microsoft-sign-in">
      {account && !code ? (
        <div className="flex flex-wrap items-center gap-3">
          <span>
            Reading the List as <strong>{account}</strong> (your own Microsoft sign-in).
          </span>
          <Button size="sm" variant="outline" disabled={pending} onClick={leave}>
            Sign out of Microsoft
          </Button>
        </div>
      ) : code ? (
        <div className="space-y-2">
          <p>
            1. Open{" "}
            <a href={code.link} target="_blank" rel="noopener noreferrer" className="font-medium underline">
              {code.link.replace(/^https:\/\//, "")}
            </a>{" "}
            (a new tab) and type this code:
          </p>
          <p className="flex items-center gap-3">
            <code className="rounded border bg-white px-3 py-1.5 font-mono text-lg tracking-widest">{code.code}</code>
            <Button size="sm" variant="outline" onClick={() => navigator.clipboard?.writeText(code.code)}>
              Copy code
            </Button>
          </p>
          <p>2. Sign in there with your PETRONAS account. This page notices by itself and reads the List.</p>
          <p className="text-zinc-500">
            Waiting for Microsoft… The code works until {code.until.slice(11, 16)} UTC.{" "}
            <button
              type="button"
              className="underline"
              onClick={() => {
                setCode(undefined);
                start(async () => void (await signOutOfMicrosoft()));
              }}
            >
              Cancel
            </button>
          </p>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <span>Sign in to Microsoft with your own account to read the List directly.</span>
          <Button size="sm" disabled={pending} onClick={begin}>
            {pending ? "Please wait…" : "Sign in to Microsoft"}
          </Button>
        </div>
      )}
      {note.ok && (
        <p role="status" className="mt-2 text-emerald-700">
          {note.ok}
        </p>
      )}
      {note.error && (
        <p role="alert" className="mt-2 text-red-700">
          {note.error}
        </p>
      )}
    </div>
  );
}
