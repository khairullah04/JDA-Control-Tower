import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { GRAPH_CLI_CLIENT_ID } from "@/lib/config";
import { graphList } from "./list-graph";
import { microsoftSignIn, refusalInWords, type SignInStore, type StoredSignIn } from "./microsoft-user";

// A person's own Microsoft sign-in (LIST_SOURCE=signin). Microsoft is faked: `fetch` answers as its sign-in
// service and Graph would; the database is a Map. Not yet tried against PETRONAS's tenant (README.md).
const cfg = {
  tenantId: "organizations",
  clientId: GRAPH_CLI_CLIENT_ID,
  tokenKey: randomBytes(32).toString("base64"),
  listUrl: "https://contoso.sharepoint.com/sites/Finance/Lists/Invoices",
};
const ME = "khairul@petronas.com";
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const idToken = (claims: object) => `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.y`;

function memory(): SignInStore & { data: Map<string, StoredSignIn> } {
  const data = new Map<string, StoredSignIn>();
  return {
    data,
    get: async (e) => structuredClone(data.get(e) ?? null),
    put: async (e, v) => void data.set(e, structuredClone(v)),
    remove: async (e) => void data.delete(e),
  };
}

type Form = Record<string, string>;
function fakeMicrosoft(token: (form: Form) => Response) {
  const forms: Form[] = [];
  const graph: { url: string; auth: string }[] = [];
  const fetcher = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    if (url.endsWith("/devicecode"))
      return answer({
        device_code: "DEVICE-SECRET",
        user_code: "ABCD-1234",
        verification_uri: "https://login.microsoft.com/device",
        expires_in: 900,
        interval: 5,
      });
    if (url.endsWith("/token")) {
      const form = Object.fromEntries(init.body as URLSearchParams);
      forms.push(form);
      return token(form);
    }
    const auth = String((init.headers as Record<string, string>).Authorization);
    graph.push({ url, auth });
    const path = url.replace("https://graph.microsoft.com/v1.0", "");
    if (path.startsWith("/sites/contoso.sharepoint.com:")) return answer({ id: "site-1" });
    if (path.includes("/lists?"))
      return answer({
        value: [{ id: "list-1", webUrl: "https://contoso.sharepoint.com/sites/Finance/Lists/Invoices" }],
      });
    if (path.includes("/columns")) return answer({ value: [{ name: "Title", displayName: "Invoice No" }] });
    return answer({ value: [{ id: "7", fields: { Title: "INV-1" } }] });
  }) as typeof fetch;
  return { fetcher, forms, graph };
}

describe("Signing in to Microsoft with your own account", () => {
  it("shows a code, waits, then keeps the sign-in locked and reads the List with it", async () => {
    let finished = false;
    const fake = fakeMicrosoft((form) =>
      form.grant_type === "refresh_token"
        ? answer({ access_token: "access-2", refresh_token: "REFRESH-2", expires_in: 3600 })
        : finished
          ? answer({
              access_token: "access-1",
              refresh_token: "REFRESH-1",
              expires_in: 3600,
              id_token: idToken({ preferred_username: ME }),
            })
          : answer({ error: "authorization_pending" }, 400),
    );
    const store = memory();
    const ms = microsoftSignIn(cfg, store, fake.fetcher);

    expect(await ms.status(ME)).toEqual({ state: "out" });
    const started = await ms.start(ME);
    expect(started).toMatchObject({ state: "waiting", code: "ABCD-1234", link: "https://login.microsoft.com/device" });
    expect(await ms.status(ME)).toMatchObject({ state: "waiting", code: "ABCD-1234" });

    expect(await ms.check(ME)).toEqual({ state: "waiting" });
    finished = true;
    expect(await ms.check(ME)).toEqual({ state: "in", account: ME });
    expect(fake.forms[0]).toMatchObject({ device_code: "DEVICE-SECRET", client_id: GRAPH_CLI_CLIENT_ID });
    expect(await ms.status(ME)).toEqual({ state: "in", account: ME });

    // nothing secret is kept readable in the database
    const kept = JSON.stringify(store.data.get(ME));
    expect(kept).not.toContain("REFRESH-1");
    expect(kept).not.toContain("DEVICE-SECRET");
    expect(kept).not.toContain("access-1");

    const rows = await graphList(ms.graph(ME), { listUrl: cfg.listUrl }).rows();
    expect(rows.rows).toEqual([{ ID: "7", "Invoice No": "INV-1" }]);
    expect(new Set(fake.graph.map((g) => g.auth))).toEqual(new Set(["Bearer access-1"]));
  });

  it("renews the access token with the locked refresh token, and keeps the new one Microsoft gives", async () => {
    const fake = fakeMicrosoft((form) =>
      form.grant_type === "refresh_token"
        ? answer({ access_token: `access-for-${form.refresh_token}`, refresh_token: "REFRESH-2", expires_in: 3600 })
        : answer({ access_token: "access-1", refresh_token: "REFRESH-1", expires_in: 30 }),
    );
    const store = memory();
    const ms = microsoftSignIn(cfg, store, fake.fetcher);
    await ms.start(ME);
    await ms.check(ME); // signed in, with a token that is about to run out
    expect(await ms.token(ME)).toBe("access-for-REFRESH-1");
    expect(fake.forms.at(-1)).toMatchObject({ grant_type: "refresh_token", refresh_token: "REFRESH-1" });

    // a fresh start of the app (no token in memory) opens the rotated refresh token
    const again = microsoftSignIn(cfg, store, fake.fetcher);
    expect(await again.token(ME)).toBe("access-for-REFRESH-2");
  });

  it("ends a sign-in Microsoft no longer accepts, and asks for a new one", async () => {
    const fake = fakeMicrosoft((form) =>
      form.grant_type === "refresh_token"
        ? answer({ error: "invalid_grant", error_description: "AADSTS700082: expired" }, 400)
        : answer({ access_token: "a", refresh_token: "R", expires_in: 1 }),
    );
    const store = memory();
    const ms = microsoftSignIn(cfg, store, fake.fetcher);
    await ms.start(ME);
    await ms.check(ME);
    await expect(ms.token(ME)).rejects.toThrow(/run out\. Sign in to Microsoft again/);
    expect(await ms.status(ME)).toEqual({ state: "out" });
    await expect(ms.token(ME)).rejects.toThrow(/Sign in to Microsoft first/);
  });

  it("cannot open a sign-in locked with another key, or one copied to another person", async () => {
    const fake = fakeMicrosoft(() => answer({ access_token: "a", refresh_token: "R", expires_in: 1 }));
    const store = memory();
    await microsoftSignIn(cfg, store, fake.fetcher).start(ME);
    await microsoftSignIn(cfg, store, fake.fetcher).check(ME);
    store.data.set("someone@petronas.com", { ...store.data.get(ME)!, email: "someone@petronas.com" });
    await expect(microsoftSignIn(cfg, store, fake.fetcher).token("someone@petronas.com")).rejects.toThrow(/first/);
    const otherKey = { ...cfg, tokenKey: randomBytes(32).toString("base64") };
    await expect(microsoftSignIn(otherKey, store, fake.fetcher).token(ME)).rejects.toThrow(/first/);
    expect(store.data.has(ME)).toBe(false);
  });

  it("stops waiting when the person cancels or the company refuses, and says why", async () => {
    const fake = fakeMicrosoft(() =>
      answer({ error: "authorization_declined", error_description: "AADSTS70000: declined" }, 400),
    );
    const store = memory();
    const ms = microsoftSignIn(cfg, store, fake.fetcher);
    await ms.start(ME);
    const out = await ms.check(ME);
    expect(out.state).toBe("out");
    expect(out.problem).toMatch(/cancelled or refused/);
    expect(store.data.has(ME)).toBe(false);
  });

  it("puts Microsoft's refusals in words a person can act on", () => {
    expect(refusalInWords({ error: "invalid_grant", error_codes: [65001] })).toMatch(/administrator/);
    expect(refusalInWords({ error: "invalid_grant", error_description: "AADSTS53003: blocked by CA" })).toMatch(
      /sign-in rules/,
    );
    expect(refusalInWords({ error: "expired_token" })).toMatch(/code expired/);
    expect(refusalInWords({ error: "weird" })).toMatch(/did not accept/);
  });
});
