"use client";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
  type FormEvent,
  type ReactNode,
} from "react";
import type { ActionResult } from "@/lib/actions";
import { Button } from "@/components/ui/button";

// A form sent to a Server Action, showing what came back: a message, or a refusal and its reasons.
// It is sent by hand, not as the form's own action: React clears a form once its action has run, which
// would wipe everything typed whenever the server refuses it. `resetOnOk` clears it after a success (a
// form for adding things); a form that edits one record keeps showing what was saved.
//
// Its Save button stays in view at the bottom of the screen, with "Unsaved changes" once anything is typed,
// added or removed, and leaving the page then asks first (owner, 2026-11-24: the editor must not make you
// save before you can carry on, so it keeps track of what is not saved yet). A part of the form can save it
// at once (`form.requestSubmit()`): a project page's + and ×, which need the server.
const noSubscribe = () => () => {};

export function ActionForm({
  action,
  submit,
  children,
  className,
  resetOnOk = false,
  onSaved,
  blocked = "",
}: {
  action: (prev: ActionResult, form: FormData) => Promise<ActionResult>;
  submit: string;
  children: ReactNode;
  className?: string;
  resetOnOk?: boolean;
  onSaved?: (out: ActionResult) => void; // after a save that went through (with the version it saved)
  blocked?: string; // why Save is off now ("" or absent: it is on)
}) {
  // Until the page has started up in the browser, the form cannot be sent the right way, and text typed
  // into it can be mixed with what React then puts there. So Save waits for it, and the form says when it
  // is ready (data-ready; the screen tests wait for that).
  const ready = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
  const [state, setState] = useState<ActionResult>({});
  const [pending, start] = useTransition();
  const [dirty, setDirty] = useState(false);
  // every change counts; a save clears "unsaved" only if nothing was changed while it was on its way, and only
  // once it went through (leaving the page mid-save still asks)
  const changes = useRef(0);
  const markDirty = () => {
    changes.current++;
    setDirty(true);
  };
  const busy = useRef(false);
  const send = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy.current || blocked) return; // one save at a time; none while it is off
    busy.current = true;
    const form = e.currentTarget;
    // with the button that sent it (a project page's + or ×: its name and value)
    const data = new FormData(form, (e.nativeEvent as SubmitEvent).submitter);
    const sent = changes.current;
    start(async () => {
      try {
        const out = await action({}, data);
        setState(out);
        if (out.ok) {
          onSaved?.(out);
          if (changes.current === sent) setDirty(false);
          if (resetOnOk) form.reset();
        }
      } catch {
        setState({ error: "That did not go through. Please check your connection and save again." });
      } finally {
        busy.current = false;
      }
    });
  };

  // Unsaved changes: leaving the page (closing it, or opening another tab of the editor) asks first.
  useEffect(() => {
    if (!dirty) return;
    const unload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = ""; // older browsers ask only with this
    };
    const click = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.closest("form[data-action-form]") || a.target === "_blank" || a.hasAttribute("download")) return;
      if (!window.confirm("You have unsaved changes on this page. Leave without saving them?")) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("beforeunload", unload);
      document.removeEventListener("click", click, true);
    };
  }, [dirty]);

  return (
    // method="post": if the form is ever sent by the browser itself, nothing typed lands in the address
    <form
      onSubmit={send}
      // Enter in a field is Save, never the first button of the form (a project page's +, × or Add a block: Enter
      // copied an item, 2026-11-26)
      onKeyDown={(e) => {
        const t = e.target as HTMLElement;
        if (e.key !== "Enter" || t.tagName !== "INPUT" || e.nativeEvent.isComposing) return;
        if (["button", "submit", "checkbox", "radio", "file"].includes((t as HTMLInputElement).type)) return;
        e.preventDefault();
        const save = e.currentTarget.querySelector<HTMLButtonElement>("button.save");
        if (save && !save.disabled) e.currentTarget.requestSubmit(save);
      }}
      onInput={markDirty}
      onChange={markDirty}
      method="post"
      data-action-form=""
      data-ready={ready || undefined}
      data-dirty={dirty || undefined}
      className={className ?? "space-y-4"}
    >
      {children}
      <div className="sticky bottom-0 z-10 space-y-2 rounded-t-lg border-t bg-white/95 px-1 py-3 backdrop-blur">
        {/* "Saved" goes once something else is changed; a refusal stays until it is put right */}
        <Result state={dirty && state.ok ? {} : state} />
        <div className="flex flex-wrap items-center gap-3">
          {/* "save": the Control Tower's teal button (src/app/ct-styles), the same as the previous system's */}
          <Button type="submit" disabled={pending || !ready || !!blocked} className="save">
            {pending ? "Saving…" : submit}
          </Button>
          <span className="text-sm text-amber-800" aria-live="polite">
            {blocked || (dirty && !pending ? "Unsaved changes" : "")}
          </span>
        </div>
      </div>
    </form>
  );
}

export function Result({ state }: { state: ActionResult }) {
  if (state.error)
    return (
      <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">
        <p>{state.error}</p>
        {!!state.details?.length && (
          <ul className="mt-1 list-disc pl-5">
            {state.details.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        )}
      </div>
    );
  if (state.ok)
    return (
      <p role="status" className="text-sm text-emerald-700">
        {state.ok}
      </p>
    );
  return null;
}
