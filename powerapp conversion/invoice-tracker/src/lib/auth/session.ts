import "server-only";
import { connection } from "next/server";

// This copy of the Invoice Tracker has no sign-in: everyone who can open it is treated as the one local user
// below. Actions are still recorded under this name in the Audit log. Set TRACKER_USER_EMAIL and
// TRACKER_USER_NAME to record a real name.
export type SessionUser = { uid: string; email: string; name: string };

export async function currentUser(): Promise<SessionUser> {
  await connection(); // read per request, never at build time
  const email = (process.env.TRACKER_USER_EMAIL || "tracker@local").trim().toLowerCase();
  return { uid: "local", email, name: (process.env.TRACKER_USER_NAME || email.split("@")[0]).trim() };
}

export async function requireUser(): Promise<SessionUser> {
  return currentUser();
}
