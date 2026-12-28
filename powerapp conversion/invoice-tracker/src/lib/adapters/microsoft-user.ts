import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { COLL, FinanceError, hashId, now, ref } from "@/lib/data/base";
import { withTimeLimit } from "@/lib/data/time-limit";
import { tokenKey, type SignInConfig } from "@/lib/config";
import { graphCaller, reach, type Graph } from "./microsoft";

// A person's own Microsoft sign-in, so the List can be read with their access while IT's app registration
// is not in place (LIST_SOURCE=signin). It is Microsoft's "device code" sign-in:
//
//   1. The app asks Microsoft for a short code and shows it with Microsoft's sign-in address.
//   2. The person opens that address, types the code and signs in with their own work account there.
//      Their password never passes through this app.
//   3. Meanwhile the page asks every few seconds whether it is done. When it is, Microsoft hands over a
//      token to read SharePoint (Sites.Read.All: reading only, and only what the person can open anyway).
//
// What lets the app sign in again later (the refresh token) is kept in the database, locked with
// MS_TOKEN_KEY (AES-256-GCM), one document per person, which only the server can reach. Never in a file.
// "Sign out of Microsoft" deletes it.

const SCOPE = "offline_access openid profile https://graph.microsoft.com/Sites.Read.All";

export type SignInStatus =
  | { state: "out" }
  | { state: "waiting"; code: string; link: string; until: string; every: number }
  | { state: "in"; account: string };

/** What a person's sign-in looks like in the database. The secret parts are locked. */
export type StoredSignIn = {
  email: string;
  at: string;
  pending?: { device: string; code: string; link: string; until: string; every: number };
  refresh?: string;
  account?: string;
};
export type SignInStore = {
  get(email: string): Promise<StoredSignIn | null>;
  put(email: string, value: StoredSignIn): Promise<void>;
  remove(email: string): Promise<void>;
};

export const firestoreSignIns: SignInStore = {
  async get(email) {
    const snap = await withTimeLimit(ref(COLL.msSignIns, hashId(email)).get());
    return (snap.data() as StoredSignIn | undefined) ?? null;
  },
  async put(email, value) {
    await withTimeLimit(ref(COLL.msSignIns, hashId(email)).set(value));
  },
  async remove(email) {
    await withTimeLimit(ref(COLL.msSignIns, hashId(email)).delete());
  },
};

// Locking: each secret is bound to its owner (the email is the "additional data"), so a locked token copied
// onto someone else's document does not open.
function locker(keyText: string) {
  const key = tokenKey(keyText);
  if (!key) throw new Error("MS_TOKEN_KEY is not 32 bytes in base64 (src/lib/config.ts should have refused it).");
  return {
    lock(secret: string, owner: string): string {
      const iv = randomBytes(12);
      const c = createCipheriv("aes-256-gcm", key, iv);
      c.setAAD(Buffer.from(owner));
      const body = Buffer.concat([c.update(secret, "utf8"), c.final()]);
      return ["v1", iv, c.getAuthTag(), body]
        .map((p) => (typeof p === "string" ? p : p.toString("base64url")))
        .join(".");
    },
    open(locked: string, owner: string): string | null {
      const [v, iv, tag, body] = locked.split(".");
      if (v !== "v1" || !iv || !tag || !body) return null;
      try {
        const d = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
        d.setAAD(Buffer.from(owner));
        d.setAuthTag(Buffer.from(tag, "base64url"));
        return Buffer.concat([d.update(Buffer.from(body, "base64url")), d.final()]).toString("utf8");
      } catch {
        return null; // another key (MS_TOKEN_KEY was changed), or tampered with: sign in again
      }
    },
  };
}

type TokenAnswer = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  id_token?: string;
  error?: string;
  error_description?: string;
  error_codes?: number[];
};

// Microsoft's refusals, in words a person can act on. The AADSTS numbers are Microsoft's own.
export function refusalInWords(out: TokenAnswer): string {
  const codes = new Set(out.error_codes ?? []);
  const said = out.error_description ?? "";
  const has = (n: number) => codes.has(n) || said.includes(`AADSTS${n}`);
  if (has(65001) || has(90094) || has(90095) || has(900941))
    return "PETRONAS needs an administrator to allow this sign-in (Microsoft asked for admin approval). Until IT allows it, upload an export of the List.";
  if (has(53003) || has(53000) || has(53001) || has(530003))
    return "PETRONAS's sign-in rules did not allow this sign-in (for example, only company devices may sign in this way). Ask IT, or upload an export of the List.";
  if (has(7000218) || has(700016))
    return "Microsoft does not know the app used to sign in (MS_PUBLIC_CLIENT_ID). Ask IT, or upload an export of the List.";
  if (out.error === "expired_token" || has(70020))
    return "The code expired before the sign-in was completed. Please start again.";
  if (out.error === "authorization_declined" || out.error === "access_denied" || has(70000))
    return 'The sign-in was cancelled or refused at Microsoft. If Microsoft said "Need admin approval", PETRONAS does not allow this sign-in yet; ask IT, or upload an export of the List.';
  if (out.error === "invalid_grant") return "Your Microsoft sign-in has run out. Sign in to Microsoft again.";
  return "Microsoft did not accept the sign-in. Start again, or upload an export of the List.";
}

// The account name in the ID token Microsoft hands over (only shown on the page, never trusted for access).
function accountOf(idToken: string | undefined): string {
  try {
    const body = JSON.parse(Buffer.from((idToken ?? "").split(".")[1] ?? "", "base64url").toString("utf8"));
    return String(body.preferred_username || body.email || body.name || "your Microsoft account");
  } catch {
    return "your Microsoft account";
  }
}

export type MicrosoftSignIn = ReturnType<typeof microsoftSignIn>;

export function microsoftSignIn(
  cfg: SignInConfig,
  store: SignInStore = firestoreSignIns,
  fetcher: typeof fetch = fetch,
) {
  const { lock, open } = locker(cfg.tokenKey);
  const login = `https://login.microsoftonline.com/${encodeURIComponent(cfg.tenantId)}/oauth2/v2.0`;
  const tokens = new Map<string, { value: string; until: number }>(); // access tokens, in memory only

  const post = async (
    path: string,
    form: Record<string, string>,
  ): Promise<{ ok: boolean; out: TokenAnswer & Record<string, unknown> }> => {
    const res = await reach(fetcher, `${login}/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: cfg.clientId, ...form }),
    });
    return { ok: res.ok, out: (await res.json().catch(() => ({}))) as TokenAnswer & Record<string, unknown> };
  };

  // A token answer that worked: keep the refresh token (locked) and the access token (in memory).
  async function keep(email: string, out: TokenAnswer, account?: string): Promise<string> {
    const access = out.access_token!;
    tokens.set(email, { value: access, until: Date.now() + (out.expires_in || 3600) * 1000 });
    const was = await store.get(email);
    await store.put(email, {
      email,
      at: now(),
      refresh: out.refresh_token ? lock(out.refresh_token, email) : was?.refresh,
      account: account ?? was?.account ?? accountOf(out.id_token),
    });
    return access;
  }

  async function status(email: string): Promise<SignInStatus> {
    const s = await store.get(email);
    if (s?.refresh) return { state: "in", account: s.account || "your Microsoft account" };
    if (s?.pending && Date.parse(s.pending.until) > Date.now()) {
      const { code, link, until, every } = s.pending;
      return { state: "waiting", code, link, until, every };
    }
    return { state: "out" };
  }

  // Step 1: a code to type at Microsoft.
  async function start(email: string): Promise<SignInStatus & { state: "waiting" }> {
    const { ok, out } = await post("devicecode", { scope: SCOPE });
    const device = typeof out.device_code === "string" ? out.device_code : "";
    const code = typeof out.user_code === "string" ? out.user_code : "";
    if (!ok || !device || !code) {
      console.error("Microsoft device code:", out.error, out.error_description);
      throw new FinanceError(refusalInWords(out), 502);
    }
    const link = typeof out.verification_uri === "string" ? out.verification_uri : "https://microsoft.com/devicelogin";
    const until = new Date(Date.now() + (Number(out.expires_in) || 900) * 1000).toISOString();
    const every = Math.max(5, Number(out.interval) || 5);
    tokens.delete(email);
    await store.put(email, { email, at: now(), pending: { device: lock(device, email), code, link, until, every } });
    return { state: "waiting", code, link, until, every };
  }

  // Step 3: has the person finished at Microsoft? "waiting" until then.
  async function check(
    email: string,
  ): Promise<{ state: "waiting" | "in" | "out"; account?: string; problem?: string }> {
    const s = await store.get(email);
    if (s?.refresh) return { state: "in", account: s.account };
    const device = s?.pending ? open(s.pending.device, email) : null;
    if (!s?.pending || !device) return { state: "out", problem: "No sign-in is under way. Start again." };
    if (Date.parse(s.pending.until) <= Date.now()) {
      await store.remove(email);
      return { state: "out", problem: refusalInWords({ error: "expired_token" }) };
    }
    const { ok, out } = await post("token", {
      grant_type: "urn:ietf:params:oauth:grant-type:device_code",
      device_code: device,
    });
    if (ok && out.access_token) {
      const account = accountOf(out.id_token);
      await keep(email, out, account);
      return { state: "in", account };
    }
    if (out.error === "authorization_pending" || out.error === "slow_down") return { state: "waiting" };
    console.error("Microsoft device sign-in:", out.error, out.error_description);
    await store.remove(email);
    return { state: "out", problem: refusalInWords(out) };
  }

  // An access token for this person, renewed with their refresh token when it runs out.
  async function token(email: string): Promise<string> {
    const t = tokens.get(email);
    if (t && t.until > Date.now() + 60_000) return t.value;
    const s = await store.get(email);
    const refresh = s?.refresh ? open(s.refresh, email) : null;
    if (!refresh) {
      if (s?.refresh) await store.remove(email); // locked with another key: it can never be opened again
      throw new FinanceError("Sign in to Microsoft first (on this page, under 1. The Microsoft List).", 401);
    }
    const { ok, out } = await post("token", { grant_type: "refresh_token", refresh_token: refresh, scope: SCOPE });
    if (!ok || !out.access_token) {
      console.error("Microsoft token renewal:", out.error, out.error_description);
      // a refusal of the sign-in itself ends it; anything else (Microsoft busy) leaves it for next time
      if (out.error === "invalid_grant" || out.error === "interaction_required") await store.remove(email);
      throw new FinanceError(refusalInWords(out), 401);
    }
    return keep(email, out);
  }

  async function signOut(email: string): Promise<void> {
    tokens.delete(email);
    await store.remove(email);
  }

  /** Graph, with this person's access. */
  function graph(email: string): Graph {
    return graphCaller(
      { token: () => token(email), forget: () => tokens.delete(email) },
      "Microsoft refused: your account cannot open this List. Check that you can open the List's link in the browser, or ask its owner to share it with you.",
      fetcher,
    );
  }

  return { status, start, check, token, signOut, graph };
}
