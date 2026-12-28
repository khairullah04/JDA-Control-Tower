import { describe, expect, it } from "vitest";
import { ConfigError, GRAPH_CLI_CLIENT_ID, parseServerConfig, parseServiceAccount } from "./config";

const local = {
  FIREBASE_PROJECT_ID: "demo-jda",
  FIREBASE_CREDENTIALS: "emulator",
  FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080",
};
const key = {
  project_id: "jda-live",
  client_email: "app@jda-live.iam.gserviceaccount.com",
  private_key: "-----BEGIN PRIVATE KEY-----\nx\n-----END PRIVATE KEY-----\n",
};

describe("server settings", () => {
  it("accepts the local emulator settings from .env.example", () => {
    expect(parseServerConfig(local)).toEqual({
      projectId: "demo-jda",
      credentials: "emulator",
      emulator: true,
      serviceAccount: null,
      adapters: { list: "file", mail: "outbox", documents: "link", chat: "off" },
      microsoft: null,
      signIn: null,
    });
  });

  it("names every missing or wrong setting at once", () => {
    const err = (() => {
      try {
        parseServerConfig({ FIREBASE_CREDENTIALS: "firebase" });
      } catch (e) {
        return e;
      }
    })();
    expect(err).toBeInstanceOf(ConfigError);
    expect(String((err as Error).message)).toMatch(/FIREBASE_PROJECT_ID is required/);
    expect(String((err as Error).message)).toMatch(
      /FIREBASE_CREDENTIALS must be one of: emulator, service-account, default/,
    );
  });

  it("keeps local work away from real projects, and real projects away from the emulator", () => {
    expect(() => parseServerConfig({ ...local, FIREBASE_PROJECT_ID: "jda-live" })).toThrow(/must start with "demo-"/);
    expect(() => parseServerConfig({ ...local, FIRESTORE_EMULATOR_HOST: "" })).toThrow(
      /FIRESTORE_EMULATOR_HOST is required/,
    );
    expect(() =>
      parseServerConfig({
        FIREBASE_PROJECT_ID: "jda-live",
        FIREBASE_CREDENTIALS: "default",
        FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080",
      }),
    ).toThrow(/must be empty/);
    expect(() => parseServerConfig({ FIREBASE_PROJECT_ID: "demo-jda", FIREBASE_CREDENTIALS: "default" })).toThrow(
      /only exists on the emulators/,
    );
  });

  it("takes a service-account key as JSON or base64, and refuses anything else", () => {
    const json = JSON.stringify(key);
    expect(parseServiceAccount(json)?.client_email).toBe(key.client_email);
    expect(parseServiceAccount(Buffer.from(json).toString("base64"))?.project_id).toBe("jda-live");
    expect(parseServiceAccount("AIzaSyA9ZXd8UlIvF_RrqZralqFC5lNA2YX2qv8")).toBeNull(); // an API key is not a service account
    const live = parseServerConfig({
      FIREBASE_PROJECT_ID: "jda-live",
      FIREBASE_CREDENTIALS: "service-account",
      FIREBASE_SERVICE_ACCOUNT: json,
    });
    expect([live.emulator, live.serviceAccount?.project_id]).toEqual([false, "jda-live"]);
    expect(() =>
      parseServerConfig({
        FIREBASE_PROJECT_ID: "jda-live",
        FIREBASE_CREDENTIALS: "service-account",
        FIREBASE_SERVICE_ACCOUNT: '"quoted"',
      }),
    ).toThrow(/key file's contents/);
    // a key of another project (for example the test project's key pasted into the live site)
    expect(() =>
      parseServerConfig({
        FIREBASE_PROJECT_ID: "jda-other",
        FIREBASE_CREDENTIALS: "service-account",
        FIREBASE_SERVICE_ACCOUNT: json,
      }),
    ).toThrow(/a key of the project "jda-live", not of FIREBASE_PROJECT_ID "jda-other"/);
  });

  it("on Vercel, asks for a key", () => {
    const json = JSON.stringify(key);
    const vercel = {
      VERCEL: "1",
      FIREBASE_PROJECT_ID: "jda-live",
      FIREBASE_CREDENTIALS: "service-account",
      FIREBASE_SERVICE_ACCOUNT: json,
    };
    expect(parseServerConfig(vercel).projectId).toBe("jda-live");
    expect(() => parseServerConfig({ ...vercel, FIREBASE_CREDENTIALS: "default" })).toThrow(
      /must be "service-account" on Vercel/,
    );
  });

  it("accepts a real project on Google Cloud with no key (Firebase App Hosting)", () => {
    expect(parseServerConfig({ FIREBASE_PROJECT_ID: "jda-live", FIREBASE_CREDENTIALS: "default" }).credentials).toBe(
      "default",
    );
  });

  it("switches the outside services one at a time, and asks for what each one needs", () => {
    const microsoft = { MS_TENANT_ID: "tenant-1", MS_CLIENT_ID: "client-1", MS_CLIENT_SECRET: "secret-1" };
    const list = parseServerConfig({
      ...local,
      ...microsoft,
      LIST_SOURCE: "graph",
      MS_SITE_ID: "site-1",
      MS_LIST_ID: "list-1",
    });
    expect([list.adapters.list, list.adapters.mail, list.microsoft?.listId]).toEqual(["graph", "outbox", "list-1"]);
    const mail = parseServerConfig({ ...local, ...microsoft, MAIL_VIA: "graph", MS_MAIL_SENDER: "jda@petronas.com" });
    expect([mail.adapters.list, mail.adapters.mail, mail.microsoft?.mailSender]).toEqual([
      "file",
      "graph",
      "jda@petronas.com",
    ]);

    // the List by its link instead of its two ids
    const byLink = parseServerConfig({
      ...local,
      ...microsoft,
      LIST_SOURCE: "graph",
      MS_LIST_URL: "https://petronas-my.sharepoint.com/:l:/r/personal/aina_ab_petronas_com/Lists/Master%20List?e=x",
    });
    expect([byLink.microsoft?.listUrl.startsWith("https://petronas-my"), byLink.microsoft?.siteId]).toEqual([true, ""]);
    expect(() =>
      parseServerConfig({ ...local, ...microsoft, LIST_SOURCE: "graph", MS_LIST_URL: "https://example.com/list" }),
    ).toThrow(/MS_LIST_URL must be the List's link/);
    const missing = (() => {
      try {
        parseServerConfig({ ...local, LIST_SOURCE: "graph", MAIL_VIA: "graph", MS_TENANT_ID: "tenant-1" });
      } catch (e) {
        return String((e as Error).message);
      }
    })();
    for (const name of ["MS_CLIENT_ID", "MS_CLIENT_SECRET"])
      expect(missing).toContain(`${name} is required when LIST_SOURCE=graph`);
    expect(missing).toContain("MS_LIST_URL is required when LIST_SOURCE=graph (or MS_SITE_ID and MS_LIST_ID)");
    expect(missing).toContain("MS_MAIL_SENDER is required when MAIL_VIA=graph");
    expect(missing).not.toContain("MS_TENANT_ID is required");
    // Microsoft settings left over while everything is on the "now" versions are ignored
    expect(parseServerConfig({ ...local, ...microsoft }).microsoft).toBeNull();
  });

  it("refuses a service that is not built yet, saying so, and a value that means nothing", () => {
    expect(() => parseServerConfig({ ...local, DOCUMENTS_VIA: "sharepoint" })).toThrow(
      /DOCUMENTS_VIA "sharepoint" is planned but not built yet \(src\/lib\/adapters\/README\.md\); use: link/,
    );
    expect(() => parseServerConfig({ ...local, CHAT: "copilot" })).toThrow(/CHAT "copilot" is planned but not built/);
    expect(() => parseServerConfig({ ...local, MAIL_VIA: "smtp" })).toThrow(/MAIL_VIA must be one of: outbox, graph/);
    expect(parseServerConfig({ ...local, LIST_SOURCE: " ", CHAT: "" }).adapters.list).toBe("file"); // blank: the default
  });

  it("checks the settings for a person's own Microsoft sign-in (LIST_SOURCE=signin)", () => {
    const key = Buffer.alloc(32, 7).toString("base64");
    const link = "https://petronas-my.sharepoint.com/:l:/r/personal/someone_petronas_com/Lists/Master%20List?e=x";
    const out = parseServerConfig({ ...local, LIST_SOURCE: "signin", MS_LIST_URL: link, MS_TOKEN_KEY: key });
    expect(out.signIn).toEqual({
      tenantId: "organizations",
      clientId: GRAPH_CLI_CLIENT_ID,
      tokenKey: key,
      listUrl: link,
    });
    expect(out.microsoft).toBeNull();
    expect(() => parseServerConfig({ ...local, LIST_SOURCE: "signin", MS_TOKEN_KEY: "short" })).toThrow(
      /MS_LIST_URL is required when LIST_SOURCE=signin[\s\S]*MS_TOKEN_KEY must be 32 random bytes/,
    );
  });
});
