import "server-only";
import { FinanceError } from "@/lib/data/base";
import type { MicrosoftConfig } from "@/lib/config";

// Microsoft Graph with the app registration IT sets up (client credentials): the server signs in as the
// app itself, with a secret from the settings. No token is ever written to disk (the previous system kept
// people's sign-ins in a file: reviews SWE-08). A person's own sign-in, for the List only, is in
// microsoft-user.ts.
// `fetcher` is a parameter so the tests can answer as Microsoft would.

const GRAPH = "https://graph.microsoft.com/v1.0";
const TIME_LIMIT_MS = 15_000;
const BUSY = "Microsoft could not be reached at the moment. Please try again in a minute.";

export type Graph = {
  /** One Graph call. `path` starts with "/", or is a next-page link Graph itself gave. */
  call<T = Record<string, unknown>>(path: string, init?: { method?: string; body?: unknown }): Promise<T>;
};

type Credentials = Pick<MicrosoftConfig, "tenantId" | "clientId" | "clientSecret">;

export function graphClient(ms: Credentials, fetcher: typeof fetch = fetch): Graph {
  let token: { value: string; until: number } | null = null;

  // The app's own access token, asked for again a minute before it runs out.
  async function accessToken(): Promise<string> {
    if (token && token.until > Date.now() + 60_000) return token.value;
    const res = await reach(
      fetcher,
      `https://login.microsoftonline.com/${encodeURIComponent(ms.tenantId)}/oauth2/v2.0/token`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: ms.clientId,
          client_secret: ms.clientSecret,
          scope: "https://graph.microsoft.com/.default",
          grant_type: "client_credentials",
        }),
      },
    );
    const out = (await res.json().catch(() => ({}))) as {
      access_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };
    if (!res.ok || !out.access_token) {
      console.error("Microsoft sign-in failed:", res.status, out.error, out.error_description);
      throw new FinanceError(
        "The server could not sign in to Microsoft. Check MS_TENANT_ID, MS_CLIENT_ID and MS_CLIENT_SECRET (a client secret expires and must be renewed).",
        502,
      );
    }
    token = { value: out.access_token, until: Date.now() + (out.expires_in || 3600) * 1000 };
    return token.value;
  }

  return graphCaller(
    { token: accessToken, forget: () => (token = null) },
    "Microsoft refused: the app registration has not been granted this permission, or not for this site or mailbox (src/lib/adapters/README.md).",
    fetcher,
  );
}

// One call to Microsoft, with a time limit; no answer at all becomes "try again in a minute".
export async function reach(fetcher: typeof fetch, url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetcher(url, { ...init, signal: AbortSignal.timeout(TIME_LIMIT_MS) });
  } catch (e) {
    console.error("Microsoft: no answer:", (e as Error).message);
    throw new FinanceError(BUSY, 502);
  }
}

// Graph calls with an access token from `auth`: the app's own (above), or a person's (microsoft-user.ts).
// `refused` is what to say when Microsoft answers 401 or 403.
export function graphCaller(
  auth: { token(): Promise<string>; forget(): void },
  refused: string,
  fetcher: typeof fetch = fetch,
): Graph {
  return {
    async call<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
      // The token only ever goes to Microsoft Graph, whatever a next-page link says.
      const url = path.startsWith("/") ? `${GRAPH}${path}` : path;
      if (!url.startsWith(`${GRAPH}/`)) throw new FinanceError("That is not a Microsoft Graph address.", 502);
      const res = await reach(fetcher, url, {
        method: init.method ?? "GET",
        headers: { Authorization: `Bearer ${await auth.token()}`, "Content-Type": "application/json" },
        ...(init.body !== undefined && { body: JSON.stringify(init.body) }),
      });
      const out = (await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string } };
      if (!res.ok) {
        console.error("Microsoft Graph:", res.status, out.error?.code, out.error?.message);
        if (res.status === 401) auth.forget(); // refused: ask for a new token next time
        throw new FinanceError(
          res.status === 401 || res.status === 403
            ? refused
            : res.status === 404
              ? "Microsoft could not find it. Check the List's link (MS_LIST_URL, or MS_SITE_ID and MS_LIST_ID), or MS_MAIL_SENDER (the mailbox)."
              : BUSY,
          502,
        );
      }
      return out as T;
    },
  };
}
