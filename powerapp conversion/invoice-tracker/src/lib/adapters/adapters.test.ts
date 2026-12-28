import { describe, expect, it } from "vitest";
import { autoMapping, itemsFrom } from "@/lib/finance/list";
import { linkDocuments } from "./documents-link";
import { fileList } from "./list-file";
import { graphList } from "./list-graph";
import { graphDelivery } from "./mail-graph";
import { graphClient } from "./microsoft";

// The adapters that need no database. Microsoft is faked: `fetch` answers as Microsoft would, so these
// say what the app sends and how it reads the answers. They have not yet run against the real tenant
// (README.md beside this file).
type Call = { url: string; method: string; auth: string; body: unknown };
const ms = { tenantId: "tenant-1", clientId: "client-1", clientSecret: "secret-1" };
const answer = (body: unknown, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status });

function microsoft(graph: (path: string, call: Call) => Response, tokenLife = 3600) {
  const calls: Call[] = [];
  let tokens = 0;
  const fetcher = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    const form = init.body instanceof URLSearchParams ? Object.fromEntries(init.body) : null;
    const call: Call = {
      url,
      method: init.method ?? "GET",
      auth: String((init.headers as Record<string, string>)?.Authorization ?? ""),
      body: form ?? (typeof init.body === "string" ? JSON.parse(init.body) : undefined),
    };
    calls.push(call);
    if (url.startsWith("https://login.microsoftonline.com/"))
      return answer({ access_token: `token-${++tokens}`, expires_in: tokenLife });
    return graph(url.replace("https://graph.microsoft.com/v1.0", ""), call);
  }) as typeof fetch;
  return { calls, fetcher, graphCalls: () => calls.filter((c) => c.url.includes("graph.microsoft.com")) };
}

describe("Microsoft Graph, with the app registration", () => {
  it("signs in as the app once, reuses the token, and asks again when it is about to run out", async () => {
    const fake = microsoft(() => answer({ ok: true }));
    const graph = graphClient(ms, fake.fetcher);
    await graph.call("/a");
    await graph.call("/b");
    const [signIn] = fake.calls;
    expect(signIn.url).toBe("https://login.microsoftonline.com/tenant-1/oauth2/v2.0/token");
    expect(signIn.body).toEqual({
      client_id: "client-1",
      client_secret: "secret-1",
      scope: "https://graph.microsoft.com/.default",
      grant_type: "client_credentials",
    });
    expect(fake.calls.map((c) => c.url.replace(/^https:\/\/[^/]+/, ""))).toEqual([
      "/tenant-1/oauth2/v2.0/token",
      "/v1.0/a",
      "/v1.0/b",
    ]);
    expect(fake.graphCalls().every((c) => c.auth === "Bearer token-1")).toBe(true);

    const short = microsoft(() => answer({}), 30); // 30 s left: not enough for the next call
    const hurried = graphClient(ms, short.fetcher);
    await hurried.call("/a");
    await hurried.call("/b");
    expect(short.graphCalls().map((c) => c.auth)).toEqual(["Bearer token-1", "Bearer token-2"]);
  });

  it("turns Microsoft's refusals into messages that say what to check, and never sends the token elsewhere", async () => {
    const status = (code: number) => graphClient(ms, microsoft(() => answer({ error: { code: "x" } }, code)).fetcher);
    await expect(status(403).call("/a")).rejects.toMatchObject({ status: 502, message: /has not been granted/ });
    await expect(status(404).call("/a")).rejects.toMatchObject({ message: /MS_SITE_ID and MS_LIST_ID/ });
    await expect(status(503).call("/a")).rejects.toMatchObject({ message: /Please try again in a minute/ });

    const fake = microsoft(() => answer({}));
    await expect(graphClient(ms, fake.fetcher).call("https://evil.example/v1.0/next")).rejects.toThrow(
      /not a Microsoft Graph address/,
    );
    expect(fake.calls).toEqual([]); // refused before anything was sent

    const noSignIn = (async () => answer({ error: "invalid_client" }, 401)) as typeof fetch;
    await expect(graphClient(ms, noSignIn).call("/a")).rejects.toThrow(/could not sign in to Microsoft/);
    const offline = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    await expect(graphClient(ms, offline).call("/a")).rejects.toMatchObject({ status: 502, message: /Try again/ });
  });
});

describe("the List through Microsoft Graph", () => {
  const list = (pages: Record<string, unknown>) =>
    microsoft((path) => (path in pages ? answer(pages[path]) : answer({ error: { code: "notFound" } }, 404)));
  const base = "/sites/site-1/lists/list-9";
  const columns = {
    value: [
      { name: "Title", displayName: "Invoice Number" },
      { name: "field_1", displayName: "Vendor" },
      { name: "Amount0", displayName: "Invoice Amount" },
      { name: "Docs", displayName: "Supporting Documents" },
    ],
  };

  it("reads every page, by the columns' display names, so the rows map like an export's", async () => {
    const fake = list({
      [`${base}/columns?$select=name,displayName`]: columns,
      [`${base}/items?expand=fields&$top=500`]: {
        value: [
          {
            id: "1",
            fields: {
              Title: "INV-1",
              field_1: "IBM",
              Amount0: 1000,
              Docs: { Url: "https://sp.com/ts.pdf", Description: "Timesheet" },
              "@odata.etag": "x",
              ContentType: "Item",
              _UIVersionString: "1.0",
            },
          },
        ],
        "@odata.nextLink": "https://graph.microsoft.com/v1.0/next-page",
      },
      "/next-page": { value: [{ id: "2", fields: { Title: "INV-2", field_1: "SAP", Amount0: "RM 50.00" } }] },
    });
    const source = graphList(graphClient(ms, fake.fetcher), { siteId: "site-1", listId: "list-9" });
    expect([source.name, source.needsFile]).toEqual(["graph", false]);
    const { headers, rows } = await source.rows();
    expect(headers).toEqual(["ID", "Invoice Number", "Vendor", "Invoice Amount", "Supporting Documents"]);
    expect(rows[1]).toEqual({ ID: "2", "Invoice Number": "INV-2", Vendor: "SAP", "Invoice Amount": "RM 50.00" });
    // the same rules read them as read an export
    const items = itemsFrom(rows, autoMapping(headers, rows));
    expect(items.map((i) => [i.key, i.invoiceNo, i.partner, i.amountMinor, i.currency, i.proofs])).toEqual([
      ["1", "INV-1", "IBM", 100000, "", [{ label: "Timesheet", url: "https://sp.com/ts.pdf" }]],
      ["2", "INV-2", "SAP", 5000, "MYR", []],
    ]);
  });

  it("finds the List from its link alone (a shared OneDrive link), once, and then reads it", async () => {
    const fake = list({
      "/sites/petronas-my.sharepoint.com:/personal/aina_ab_petronas_com": { id: "site-9" },
      "/sites/site-9/lists?$select=id,name,displayName,webUrl": {
        value: [
          {
            id: "other",
            displayName: "Tasks",
            webUrl: "https://petronas-my.sharepoint.com/personal/aina_ab_petronas_com/Lists/Tasks",
          },
          {
            id: "list-7",
            displayName: "Invoices to approve",
            webUrl: "https://petronas-my.sharepoint.com/personal/aina_ab_petronas_com/Lists/Master%20List",
          },
        ],
      },
      "/sites/site-9/lists/list-7/columns?$select=name,displayName": columns,
      "/sites/site-9/lists/list-7/items?expand=fields&$top=500": {
        value: [{ id: "1", fields: { Title: "INV-1", field_1: "IBM", Amount0: 10 } }],
      },
    });
    const source = graphList(graphClient(ms, fake.fetcher), {
      listUrl: "https://petronas-my.sharepoint.com/:l:/r/personal/aina_ab_petronas_com/Lists/Master%20List?e=lOPIux",
    });
    expect((await source.rows()).rows).toEqual([
      { ID: "1", "Invoice Number": "INV-1", Vendor: "IBM", "Invoice Amount": 10 },
    ]);
    await source.rows(); // read again: the site and list are not looked up again
    const lookups = fake.graphCalls().filter((c) => c.url.includes(":/personal/") || c.url.includes("/lists?"));
    expect(lookups.length).toBe(2);

    const missing = graphList(
      graphClient(
        ms,
        list({
          "/sites/petronas-my.sharepoint.com:/personal/x": { id: "s" },
          "/sites/s/lists?$select=id,name,displayName,webUrl": { value: [] },
        }).fetcher,
      ),
      {
        listUrl: "https://petronas-my.sharepoint.com/personal/x/Lists/Gone",
      },
    );
    await expect(missing.rows()).rejects.toThrow(/"Gone" could not be found on its site/);
  });

  it("from the List's link alone: finds its site and the List on it once, then reads it", async () => {
    // the owner's link: a List in someone's OneDrive, named "Master List"
    const link =
      "https://petronas-my.sharepoint.com/:l:/r/personal/wannurfarrairdina_wa_petronas_com/Lists/Master%20List?e=lOPIux";
    const site = "petronas-my.sharepoint.com,abc,def";
    const fake = microsoft((path) => {
      if (path === "/sites/petronas-my.sharepoint.com:/personal/wannurfarrairdina_wa_petronas_com")
        return answer({ id: site });
      if (path === `/sites/${encodeURIComponent(site)}/lists?$select=id,name,displayName,webUrl`)
        return answer({
          value: [
            {
              id: "other",
              displayName: "Tasks",
              webUrl: "https://petronas-my.sharepoint.com/personal/wannurfarrairdina_wa_petronas_com/Lists/Tasks",
            },
            {
              id: "list-7",
              displayName: "Invoices master",
              webUrl:
                "https://petronas-my.sharepoint.com/personal/wannurfarrairdina_wa_petronas_com/Lists/Master%20List",
            },
          ],
        });
      if (path === `/sites/${encodeURIComponent(site)}/lists/list-7/columns?$select=name,displayName`)
        return answer({ value: [{ name: "Title", displayName: "Invoice Number" }] });
      if (path === `/sites/${encodeURIComponent(site)}/lists/list-7/items?expand=fields&$top=500`)
        return answer({ value: [{ id: "1", fields: { Title: "INV-1" } }] });
      return answer({ error: { code: "itemNotFound" } }, 404);
    });
    const source = graphList(graphClient(ms, fake.fetcher), { listUrl: link });
    expect((await source.rows()).rows).toEqual([{ ID: "1", "Invoice Number": "INV-1" }]);
    await source.rows(); // read again: the site and the List are not looked up a second time
    const lookups = fake.graphCalls().filter((c) => !c.url.includes("/lists/list-7/"));
    expect(lookups.length).toBe(2);

    // the site is there, but no List on it has that name
    const emptySite = microsoft((path) => (path.includes("/lists") ? answer({ value: [] }) : answer({ id: "site-9" })));
    const nowhere = graphList(graphClient(ms, emptySite.fetcher), {
      listUrl: "https://contoso.sharepoint.com/sites/F/Lists/Gone",
    });
    await expect(nowhere.rows()).rejects.toThrow(/The List "Gone" could not be found on its site/);
  });

  it("refuses a List too long to read whole, instead of leaving invoices out without a word", async () => {
    const page = (from: number) => ({
      value: Array.from({ length: 500 }, (_, i) => ({ id: String(from + i), fields: { Title: `INV-${from + i}` } })),
      "@odata.nextLink": `https://graph.microsoft.com/v1.0/page-${from + 500}`,
    });
    const fake = microsoft((path) => {
      if (path.includes("/columns")) return answer({ value: [] });
      const from = /page-(\d+)/.exec(path);
      return answer(page(from ? Number(from[1]) : 0));
    });
    const source = graphList(graphClient(ms, fake.fetcher), { siteId: "s", listId: "l" });
    await expect(source.rows()).rejects.toThrow(/more than 5,000 items/);
  });
});

describe("emails through Microsoft Graph", () => {
  it("sends from the one company mailbox, as HTML, to every address, and keeps it in Sent Items", async () => {
    const fake = microsoft(() => answer(null, 202)); // sendMail answers 202 with nothing
    const deliver = graphDelivery(graphClient(ms, fake.fetcher), "jda.finance@petronas.com");
    await deliver({ to: "lead@petronas.com; pm@petronas.com", cc: "", subject: "S", html: "<p>x</p>" });
    const [sent] = fake.graphCalls();
    expect([sent.method, sent.url]).toEqual([
      "POST",
      "https://graph.microsoft.com/v1.0/users/jda.finance%40petronas.com/sendMail",
    ]);
    expect(sent.body).toEqual({
      message: {
        subject: "S",
        body: { contentType: "HTML", content: "<p>x</p>" },
        toRecipients: [
          { emailAddress: { address: "lead@petronas.com" } },
          { emailAddress: { address: "pm@petronas.com" } },
        ],
        ccRecipients: [],
      },
      saveToSentItems: true,
    });
    await expect(deliver({ to: " ", subject: "S", html: "" })).rejects.toThrow(/at least one recipient/);
    expect(fake.graphCalls().length).toBe(1);
  });
});

describe("the versions in use now", () => {
  it("reads an export of the List from an uploaded file", async () => {
    expect([fileList.name, fileList.needsFile]).toEqual(["file", true]);
    const csv = 'Invoice Number,Vendor,Invoice Amount,Currency\nINV-1,IBM,"1,000.00",USD\n';
    const { headers, rows } = await fileList.rows({ name: "list.csv", bytes: Buffer.from(csv) });
    expect(headers).toEqual(["Invoice Number", "Vendor", "Invoice Amount", "Currency"]);
    expect(itemsFrom(rows, autoMapping(headers, rows))[0]).toMatchObject({
      invoiceNo: "INV-1",
      partner: "IBM",
      amountMinor: 100000,
      currency: "USD",
    });
    await expect(fileList.rows()).rejects.toThrow(/Please select the List file/);
    await expect(fileList.rows({ name: "list.csv", bytes: Buffer.from("just a title\n") })).rejects.toThrow(
      /No invoices were found/,
    );
    await expect(fileList.rows({ name: "list.pdf", bytes: Buffer.from("%PDF") })).rejects.toThrow(/\.xlsx/);
  });

  it("keeps supporting documents as web links only", () => {
    expect(linkDocuments.link("  https://petronas.sharepoint.com/sites/jda/ts.pdf ")).toBe(
      "https://petronas.sharepoint.com/sites/jda/ts.pdf",
    );
    for (const bad of ["javascript:alert(1)", "file:///etc/passwd", "ts.pdf", ""])
      expect(() => linkDocuments.link(bad)).toThrow(/must be a web link/);
    expect(linkDocuments.upload).toBeNull();
  });
});
