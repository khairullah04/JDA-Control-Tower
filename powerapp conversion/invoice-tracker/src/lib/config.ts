import { z } from "zod";
import { hostedProjectId } from "./firebase/hosting-env";
import { parseListUrl } from "./list-url";

// Every server setting is read here, once, and checked before anything uses it. A missing or wrong value
// stops the app with a message naming the setting, instead of failing later in some other way (the old
// system's "API key not valid" on Vercel). There is no sign-in, so the browser needs no Firebase settings.

const CREDENTIALS = ["emulator", "service-account", "default"] as const;

// The outside services (src/lib/adapters/README.md). `built` can be chosen today; `planned` is named in
// the plan but not written yet, so choosing it is refused here with a pointer, not found out on a page.
const ADAPTERS = {
  LIST_SOURCE: { built: ["file", "graph", "signin"], planned: [] },
  MAIL_VIA: { built: ["outbox", "graph"], planned: [] },
  DOCUMENTS_VIA: { built: ["link"], planned: ["sharepoint"] },
  CHAT: { built: ["off"], planned: ["copilot", "model"] },
} as const;
type AdapterSetting = keyof typeof ADAPTERS;
const ADAPTER_SETTINGS = Object.keys(ADAPTERS) as AdapterSetting[];
const MICROSOFT = [
  "MS_TENANT_ID",
  "MS_CLIENT_ID",
  "MS_CLIENT_SECRET",
  "MS_SITE_ID",
  "MS_LIST_ID",
  "MS_LIST_URL",
  "MS_MAIL_SENDER",
  "MS_PUBLIC_CLIENT_ID",
  "MS_TOKEN_KEY",
] as const;
// Microsoft's own public app "Microsoft Graph Command Line Tools": what a person signs in through when
// LIST_SOURCE=signin and no app of the company's own is given (MS_PUBLIC_CLIENT_ID).
export const GRAPH_CLI_CLIENT_ID = "14d82eec-204b-4c2f-b7e8-296a70dab67e";
type MicrosoftSetting = (typeof MICROSOFT)[number];
const text = z.string().trim().optional();

const schema = z
  .object({
    FIREBASE_PROJECT_ID: z.string().trim().min(1, "is required"),
    FIREBASE_CREDENTIALS: z.enum(CREDENTIALS, { error: `must be one of: ${CREDENTIALS.join(", ")}` }),
    FIRESTORE_EMULATOR_HOST: text,
    FIREBASE_SERVICE_ACCOUNT: text,
    LIST_SOURCE: z.string().trim().default(ADAPTERS.LIST_SOURCE.built[0]),
    MAIL_VIA: z.string().trim().default(ADAPTERS.MAIL_VIA.built[0]),
    DOCUMENTS_VIA: z.string().trim().default(ADAPTERS.DOCUMENTS_VIA.built[0]),
    CHAT: z.string().trim().default(ADAPTERS.CHAT.built[0]),
    MS_TENANT_ID: text,
    MS_CLIENT_ID: text,
    MS_CLIENT_SECRET: text,
    MS_SITE_ID: text,
    MS_LIST_ID: text,
    MS_LIST_URL: text,
    MS_MAIL_SENDER: text,
    MS_PUBLIC_CLIENT_ID: text,
    MS_TOKEN_KEY: text,
    VERCEL: text,
  })
  .superRefine((env, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if (env.FIREBASE_CREDENTIALS === "emulator") {
      // A "demo-" project can never reach a real Firebase project, so local work cannot touch real data.
      if (!env.FIREBASE_PROJECT_ID.startsWith("demo-"))
        issue("FIREBASE_PROJECT_ID", 'must start with "demo-" when FIREBASE_CREDENTIALS=emulator');
      if (!env.FIRESTORE_EMULATOR_HOST)
        issue("FIRESTORE_EMULATOR_HOST", "is required when FIREBASE_CREDENTIALS=emulator");
    } else {
      if (env.FIRESTORE_EMULATOR_HOST)
        issue(
          "FIRESTORE_EMULATOR_HOST",
          `must be empty when FIREBASE_CREDENTIALS=${env.FIREBASE_CREDENTIALS}, or the real project would be skipped`,
        );
      if (env.FIREBASE_PROJECT_ID.startsWith("demo-"))
        issue("FIREBASE_PROJECT_ID", 'is a "demo-" project, which only exists on the emulators');
    }
    // On Vercel (code review, 2026-11-24): the app reaches Firebase with a key.
    if (env.VERCEL && env.FIREBASE_CREDENTIALS !== "service-account")
      issue("FIREBASE_CREDENTIALS", 'must be "service-account" on Vercel');
    if (env.FIREBASE_CREDENTIALS === "service-account") {
      const key = parseServiceAccount(env.FIREBASE_SERVICE_ACCOUNT);
      if (!key)
        issue(
          "FIREBASE_SERVICE_ACCOUNT",
          "must be the service-account key file's contents (JSON, or the JSON in base64)",
        );
      else if (key.project_id !== env.FIREBASE_PROJECT_ID)
        issue(
          "FIREBASE_SERVICE_ACCOUNT",
          `is a key of the project "${key.project_id}", not of FIREBASE_PROJECT_ID "${env.FIREBASE_PROJECT_ID}"`,
        );
    }

    for (const name of ADAPTER_SETTINGS) {
      const { built, planned } = ADAPTERS[name] as { built: readonly string[]; planned: readonly string[] };
      if (built.includes(env[name])) continue;
      issue(
        name,
        planned.includes(env[name])
          ? `"${env[name]}" is planned but not built yet (src/lib/adapters/README.md); use: ${built.join(", ")}`
          : `must be one of: ${built.join(", ")}`,
      );
    }
    // Microsoft is reached with an app registration (IT sets it up): each job needs its own settings.
    const need = (names: MicrosoftSetting[], why: string) => {
      for (const name of names) if (!env[name]) issue(name, `is required when ${why}`);
    };
    const app: MicrosoftSetting[] = ["MS_TENANT_ID", "MS_CLIENT_ID", "MS_CLIENT_SECRET"];
    if (env.LIST_SOURCE === "graph") {
      need(app, "LIST_SOURCE=graph");
      // which List: its link (MS_LIST_URL, the simple way), or its site and list ids
      if (env.MS_LIST_URL) {
        if (!parseListUrl(env.MS_LIST_URL))
          issue(
            "MS_LIST_URL",
            "must be the List's link, as it opens in the browser (https://….sharepoint.com/…/Lists/…)",
          );
      } else if (!env.MS_SITE_ID || !env.MS_LIST_ID)
        issue("MS_LIST_URL", "is required when LIST_SOURCE=graph (or MS_SITE_ID and MS_LIST_ID)");
    }
    // A person's own Microsoft sign-in: the List's link, and the key the stored sign-ins are locked with.
    if (env.LIST_SOURCE === "signin") {
      if (!env.MS_LIST_URL) issue("MS_LIST_URL", "is required when LIST_SOURCE=signin");
      else if (!parseListUrl(env.MS_LIST_URL))
        issue(
          "MS_LIST_URL",
          "must be the List's link, as it opens in the browser (https://….sharepoint.com/…/Lists/…)",
        );
      if (!tokenKey(env.MS_TOKEN_KEY))
        issue(
          "MS_TOKEN_KEY",
          "must be 32 random bytes in base64 when LIST_SOURCE=signin (make one: openssl rand -base64 32)",
        );
    }
    if (env.MAIL_VIA === "graph") need([...app, "MS_MAIL_SENDER"], "MAIL_VIA=graph");
  });

// The key that locks people's stored Microsoft sign-ins: 32 bytes, in base64. null when it is not that.
export function tokenKey(value: string | undefined): Buffer | null {
  if (!value || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(value)) return null;
  const key = Buffer.from(value, "base64");
  return key.length === 32 ? key : null;
}

export type ServiceAccount = { project_id: string; client_email: string; private_key: string };

// The key file's contents as JSON, or that JSON in base64 (easier to paste into a hosting dashboard).
export function parseServiceAccount(value: string | undefined): ServiceAccount | null {
  if (!value) return null;
  const text = value.startsWith("{") ? value : Buffer.from(value, "base64").toString("utf8");
  try {
    const key = JSON.parse(text);
    return typeof key?.project_id === "string" &&
      typeof key?.client_email === "string" &&
      typeof key?.private_key === "string"
      ? key
      : null;
  } catch {
    return null;
  }
}

export type AdapterChoice = {
  list: (typeof ADAPTERS.LIST_SOURCE.built)[number];
  mail: (typeof ADAPTERS.MAIL_VIA.built)[number];
  documents: (typeof ADAPTERS.DOCUMENTS_VIA.built)[number];
  chat: (typeof ADAPTERS.CHAT.built)[number];
};
export type MicrosoftConfig = {
  tenantId: string;
  clientId: string;
  clientSecret: string;
  siteId: string;
  listId: string;
  listUrl: string; // the List's link; used when the ids are not given
  mailSender: string;
};
/** A person signs in to Microsoft themselves (LIST_SOURCE=signin), and the List is read with their access. */
export type SignInConfig = {
  tenantId: string; // the company's tenant, or "organizations" (any work account)
  clientId: string;
  tokenKey: string;
  listUrl: string;
};
export type ServerConfig = {
  projectId: string;
  credentials: (typeof CREDENTIALS)[number];
  emulator: boolean;
  serviceAccount: ServiceAccount | null;
  adapters: AdapterChoice;
  microsoft: MicrosoftConfig | null; // null while nothing is switched to Microsoft Graph
  signIn: SignInConfig | null; // null unless LIST_SOURCE=signin
};

export class ConfigError extends Error {}

// Checks a set of settings (process.env, or a test's own). Throws ConfigError listing every problem.
export function parseServerConfig(env: Record<string, string | undefined>): ServerConfig {
  const blank = (v: string | undefined) => (v?.trim() ? v : undefined);
  const result = schema.safeParse({
    FIREBASE_PROJECT_ID: hostedProjectId(env), // typed in, or the project Firebase App Hosting runs in
    FIREBASE_CREDENTIALS: env.FIREBASE_CREDENTIALS,
    FIRESTORE_EMULATOR_HOST: blank(env.FIRESTORE_EMULATOR_HOST),
    FIREBASE_SERVICE_ACCOUNT: blank(env.FIREBASE_SERVICE_ACCOUNT),
    ...Object.fromEntries([...ADAPTER_SETTINGS, ...MICROSOFT].map((name) => [name, blank(env[name])])),
    VERCEL: blank(env.VERCEL),
  });
  if (!result.success) {
    const lines = result.error.issues.map((i) => `- ${i.path.join(".") || "settings"} ${i.message}`);
    throw new ConfigError(`The server settings are not right:\n${lines.join("\n")}\nSee .env.example.`);
  }
  const env2 = result.data;
  const adapters = {
    list: env2.LIST_SOURCE,
    mail: env2.MAIL_VIA,
    documents: env2.DOCUMENTS_VIA,
    chat: env2.CHAT,
  } as AdapterChoice;
  return {
    projectId: env2.FIREBASE_PROJECT_ID,
    credentials: env2.FIREBASE_CREDENTIALS,
    emulator: env2.FIREBASE_CREDENTIALS === "emulator",
    serviceAccount:
      env2.FIREBASE_CREDENTIALS === "service-account" ? parseServiceAccount(env2.FIREBASE_SERVICE_ACCOUNT) : null,
    adapters,
    microsoft:
      adapters.list === "graph" || adapters.mail === "graph"
        ? {
            tenantId: env2.MS_TENANT_ID ?? "",
            clientId: env2.MS_CLIENT_ID ?? "",
            clientSecret: env2.MS_CLIENT_SECRET ?? "",
            siteId: env2.MS_SITE_ID ?? "",
            listId: env2.MS_LIST_ID ?? "",
            listUrl: env2.MS_LIST_URL ?? "",
            mailSender: env2.MS_MAIL_SENDER ?? "",
          }
        : null,
    signIn:
      adapters.list === "signin"
        ? {
            tenantId: env2.MS_TENANT_ID || "organizations",
            clientId: env2.MS_PUBLIC_CLIENT_ID || GRAPH_CLI_CLIENT_ID,
            tokenKey: env2.MS_TOKEN_KEY ?? "",
            listUrl: env2.MS_LIST_URL ?? "",
          }
        : null,
  };
}

let cached: ServerConfig | undefined;
export const serverConfig = () => (cached ??= parseServerConfig(process.env));
