"use client";
import { useEffect, useState } from "react";
import { reportBrowserError } from "@/lib/errors/browser";
import { digestOf, ErrorNotice } from "./error-notice";

// The error screen of the signed-in pages. An error from the server already has its reference (digest)
// and is already in the error log. One that happened in the browser is sent to the log from here.
export function ErrorScreen({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = digestOf(error);
  const [reference, setReference] = useState(digest);
  useEffect(() => {
    if (digest) return;
    const e = error instanceof Error ? error : new Error(String(error));
    reportBrowserError({ message: e.message, stack: e.stack, path: window.location.pathname })
      .then((made) => made && setReference(made))
      .catch(() => {});
  }, [digest, error]);
  return <ErrorNotice reference={reference} retry={retry} />;
}
