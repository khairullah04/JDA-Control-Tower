"use server";
import { currentUser } from "@/lib/auth/session";
import { reportError } from "./report";

// Something went wrong in a signed-in person's browser (not on the server): the error screen sends it
// here. Only for people signed in, so a stranger cannot fill the error log.
export async function reportBrowserError(input: { message?: string; stack?: string; path?: string }): Promise<string> {
  const user = await currentUser();
  if (!user) return "";
  const error = new Error(String(input?.message ?? "").slice(0, 2000) || "An error in the browser");
  error.name = "BrowserError";
  error.stack = String(input?.stack ?? "").slice(0, 8000);
  return reportError(error, { where: "browser", path: String(input?.path ?? ""), by: user.email });
}
