// What Firebase App Hosting tells the app about its own project, so the live site needs no project id or
// web keys typed in by hand: FIREBASE_CONFIG (build and run time) and FIREBASE_WEBAPP_CONFIG (build time),
// both JSON. A value set by hand always wins. Pure functions: next.config.ts and the settings check use them.
type Env = Record<string, string | undefined>;

function json(value: string | undefined): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(value ?? "");
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

// The project the server works on: FIREBASE_PROJECT_ID, or the one App Hosting runs in.
export const hostedProjectId = (env: Env): string =>
  str(env.FIREBASE_PROJECT_ID) || str(json(env.FIREBASE_CONFIG).projectId);
