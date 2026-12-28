import { beforeEach, describe, expect, it, vi } from "vitest";
import { listErrors, reportError, sorry } from "@/lib/errors/report";
import { onRequestError } from "@/instrumentation";
import { db } from "@/lib/firebase/admin";
import { clearDatabase } from "./helpers";

// The error log on the Firestore emulator: what goes wrong is kept under a reference, written to the
// host's log, and never makes things worse.
describe("the error log", () => {
  beforeEach(async () => {
    await clearDatabase();
    (globalThis as { jdaErrorTimes?: number[] }).jdaErrorTimes?.splice(0);
    vi.restoreAllMocks();
  });

  it("keeps an error under its reference, writes one line to the host's log, and lists the newest first", async () => {
    const lines: string[] = [];
    vi.spyOn(console, "error").mockImplementation((line) => void lines.push(String(line)));
    const first = await reportError(new Error("first"), {
      where: "action",
      what: "/invoices",
      by: "aina@petronas.com",
    });
    const second = await reportError(new RangeError("second, with password=hunter2"), {
      where: "page",
      path: "/cji3?group=jda3",
    });
    expect(first).toMatch(/^[A-Z2-9]{8}$/);
    expect(first).not.toBe(second);

    const log = await listErrors();
    expect(log.map((e) => [e.ref, e.where, e.name, e.message, e.path, e.by])).toEqual([
      [second, "page", "RangeError", "second, with password=[removed]", "/cji3", ""],
      [first, "action", "Error", "first", "", "aina@petronas.com"],
    ]);
    expect("expireAt" in log[0]).toBe(false);
    expect(lines.map((l) => JSON.parse(l)).map((l) => [l.severity, l.ref])).toEqual([
      ["ERROR", first],
      ["ERROR", second],
    ]);
    // each is kept for 90 days, then Firestore may delete it
    const stored = (await db().collection("errors").get()).docs[0].data();
    const days = (stored.expireAt.toDate().getTime() - Date.now()) / 86_400_000;
    expect(Math.round(days)).toBe(90);

    expect(sorry(first)).toBe(
      `That did not go through. Please try again in a minute. If the problem persists, please report it with this reference: ${first}.`,
    );
    expect(sorry("", "Sign-in did not go through.")).toBe("Sign-in did not go through. Please try again in a minute.");
  });

  it("records what Next.js catches on the server, with the page's own identifier as the reference", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    await onRequestError(
      Object.assign(new Error("render failed"), { digest: "1234567890" }),
      { path: "/invoices/abc?x=1", method: "GET", headers: { cookie: "__session=secret-cookie" } },
      {
        routerKind: "App Router",
        routePath: "/invoices/[id]",
        routeType: "render",
        renderSource: "react-server-components",
        revalidateReason: undefined,
      },
    );
    const [e] = await listErrors();
    expect([e.ref, e.where, e.what, e.path, e.method]).toEqual([
      "1234567890",
      "page",
      "/invoices/[id]",
      "/invoices/abc",
      "GET",
    ]);
    expect(JSON.stringify(e)).not.toContain("secret-cookie"); // the request's headers are never kept
    vi.unstubAllEnvs();
  });

  it("stops keeping records in a flood, but still gives a reference and still writes the log line", async () => {
    const lines: unknown[] = [];
    vi.spyOn(console, "error").mockImplementation((line) => void lines.push(line));
    const refs = await Promise.all(
      Array.from({ length: 70 }, (_, i) => reportError(new Error(`flood ${i}`), { where: "job" })),
    );
    expect(refs.every((r) => /^[A-Z2-9]{8}$/.test(r))).toBe(true);
    expect((await listErrors(500)).length).toBe(60);
    expect(lines.length).toBe(70);
  });
});
