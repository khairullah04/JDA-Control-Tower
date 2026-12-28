"use client";
import { useState, useTransition } from "react";
import type { ActionResult } from "@/lib/actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Result } from "./action-form";

// A button that asks first: what will happen, and a note (required when the move needs a reason).
export function ConfirmAction({
  label,
  title,
  description,
  note,
  run,
  variant = "outline",
}: {
  label: string;
  title: string;
  description: string;
  note?: "optional" | "required";
  run: (note: string) => Promise<ActionResult>;
  variant?: "default" | "outline" | "destructive";
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [state, setState] = useState<ActionResult>({});
  const [pending, start] = useTransition();
  const go = () =>
    start(async () => {
      if (note === "required" && !text.trim()) return setState({ error: "Please give a reason before continuing." });
      const out = await run(text.trim());
      setState(out);
      if (!out.error) {
        setOpen(false);
        setText("");
      }
    });
  return (
    <Dialog open={open} onOpenChange={(o) => (setOpen(o), setState({}))}>
      <DialogTrigger render={<Button size="sm" variant={variant} />}>{label}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {note && (
          <div className="space-y-2">
            <Label htmlFor="note">
              {note === "required" ? "Why (required)" : "Note (optional), e.g. who approved it and where"}
            </Label>
            <Textarea id="note" value={text} onChange={(e) => setText(e.target.value)} rows={2} />
          </div>
        )}
        <Result state={state} />
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button onClick={go} disabled={pending} variant={variant === "destructive" ? "destructive" : "default"}>
            {pending ? "Please wait…" : label}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
