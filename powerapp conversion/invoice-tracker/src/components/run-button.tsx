"use client";
import { useState, useTransition } from "react";
import type { ActionResult } from "@/lib/actions";
import { Button } from "@/components/ui/button";
import { Result } from "./action-form";

// A button that runs an action at once and shows what came back next to it (for steps that change nothing
// a person could regret, such as Match again).
export function RunButton({
  label,
  run,
  variant = "outline",
}: {
  label: string;
  run: () => Promise<ActionResult>;
  variant?: "default" | "outline";
}) {
  const [state, setState] = useState<ActionResult>({});
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button size="sm" variant={variant} disabled={pending} onClick={() => start(async () => setState(await run()))}>
        {pending ? "Please wait…" : label}
      </Button>
      <Result state={state} />
    </div>
  );
}
