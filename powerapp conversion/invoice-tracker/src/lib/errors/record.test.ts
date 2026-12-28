import { describe, expect, it } from "vitest";
import { errorRecord, logLine, makeRef, scrub } from "./record";

// What the error log keeps about something that went wrong, and what it never keeps.
const AT = "2026-11-15T08:00:00.000Z";

describe("an error, as it is recorded", () => {
  it("keeps what happened, where and to whom, under a reference a person can read out", () => {
    const thrown = new TypeError("Cannot read properties of undefined (reading 'netMinor')");
    const r = errorRecord(
      thrown,
      {
        where: "action",
        what: "/invoices",
        path: "/invoices/abc?next=%2Fx&q=typed",
        method: "post",
        by: "aina@petronas.com",
      },
      AT,
      "K7MQ2XWP",
    );
    expect(r).toMatchObject({
      ref: "K7MQ2XWP",
      at: AT,
      where: "action",
      what: "/invoices",
      path: "/invoices/abc", // the query is dropped: it can hold what someone typed
      method: "POST",
      by: "aina@petronas.com",
      name: "TypeError",
      message: "Cannot read properties of undefined (reading 'netMinor')",
      digest: "",
    });
    expect(r.stack).toContain("record.test.ts");
    expect(JSON.parse(logLine(r))).toMatchObject({ severity: "ERROR", ref: "K7MQ2XWP", where: "action" });
    expect(JSON.parse(logLine(r)).message).toBe(r.stack); // the stack is what Error Reporting groups by
  });

  it("a page's error keeps Next.js's identifier as its reference, so the screen and the log agree", () => {
    const thrown = Object.assign(new Error("boom"), { digest: "2847563920" });
    const r = errorRecord(thrown, { where: "page" }, AT, "IGNORED1");
    expect([r.ref, r.digest]).toEqual(["2847563920", "2847563920"]);
  });

  it("takes anything that was thrown, and cuts what is too long", () => {
    expect(errorRecord("just a string", { where: "job" }, AT, "R").message).toBe("just a string");
    expect(errorRecord({ code: 7 }, { where: "job" }, AT, "R")).toMatchObject({
      name: "Thrown value",
      message: '{"code":7}',
    });
    expect(errorRecord(undefined, { where: "job" }, AT, "R").message).toBe("(no message)");
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(errorRecord(circular, { where: "job" }, AT, "R").message).toBe("[object Object]");
    const long = errorRecord(new Error("x".repeat(5000)), { where: "page", by: "y".repeat(999) }, AT, "R");
    expect([long.message.length, long.by.length, long.stack.length <= 8000]).toEqual([2000, 300, true]);
    expect(errorRecord(new Error("x"), { where: "nowhere" as "job" }, AT, "R").where).toBe("job");
  });

  it("never keeps a key, a token, a session or a password", () => {
    const key = "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASC\n-----END PRIVATE KEY-----";
    const jwt = "eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJhaW5hIn0.c2lnbmF0dXJlLWJ5dGVz";
    const message = `failed: ${key} Authorization: Bearer abc.def-123 __session=${jwt}; password="hunter2" client_secret=s3cr3t&x=1 token: ${jwt}`;
    const r = errorRecord(new Error(message), { where: "action" }, AT, "R");
    for (const leaked of ["MIIEvQIBADAN", "abc.def-123", "hunter2", "s3cr3t", "eyJhbGciOiJSUzI1NiJ9"]) {
      expect(r.message).not.toContain(leaked);
      expect(r.stack).not.toContain(leaked);
      expect(logLine(r)).not.toContain(leaked);
    }
    expect(r.message).toContain("[private key removed]");
    expect(scrub("Invoice INV-1 for IBM, RM 1,080.00")).toBe("Invoice INV-1 for IBM, RM 1,080.00"); // ordinary text is untouched
  });

  it("makes references of letters and digits that cannot be mistaken for each other", () => {
    const ref = makeRef(new Uint8Array([0, 1, 2, 3, 250, 251, 252, 253, 254]));
    expect(ref).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/);
    expect(ref).not.toMatch(/[01ILO]/);
  });
});
