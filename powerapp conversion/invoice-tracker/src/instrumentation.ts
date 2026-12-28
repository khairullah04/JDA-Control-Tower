import type { Instrumentation } from "next";

// When the server starts: check the settings at once (src/lib/config.ts), so a wrong or missing one stops the
// deployment with a message naming it, instead of the public pages quietly showing their starting content
// (launch review, 2026-11-24).
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { serverConfig } = await import("@/lib/config");
  serverConfig();
}

// Next.js calls this for every error it catches on the server: while showing a page, in a form action, in
// a download, or before a page. Each one goes into the error log (src/lib/errors/report.ts). An error on
// a page carries Next.js's identifier (digest), which is also what the person's screen shows.
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { reportError } = await import("@/lib/errors/report");
  await reportError(error, {
    where: context.routeType === "render" ? "page" : context.routeType,
    what: context.routePath,
    path: request.path,
    method: request.method,
  });
};
