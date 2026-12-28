"use client";
import { useState, useTransition } from "react";
import { Result } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/actions";
import { markSent } from "./actions";

// "Mark as sent" for a request that was sent from Outlook. It stays on the page after the request shows
// as sent, so what came back (how many invoices moved, and any that could not) is not lost with the button.
export function MarkSent({ emailId, sent }: { emailId: string; sent: boolean }) {
  const [state, setState] = useState<ActionResult>({});
  const [pending, start] = useTransition();
  return (
    <>
      {!sent && (
        <Button
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() => start(async () => setState(await markSent(emailId)))}
        >
          {pending ? "Please wait…" : "Mark as sent"}
        </Button>
      )}
      <Result state={state} />
    </>
  );
}
