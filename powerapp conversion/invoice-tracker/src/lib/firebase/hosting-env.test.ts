import { describe, expect, it } from "vitest";
import { hostedProjectId } from "./hosting-env";
import { parseServerConfig } from "@/lib/config";

// On Firebase App Hosting the project id comes from Firebase itself.

describe("settings Firebase App Hosting provides", () => {
  it("takes the project id from FIREBASE_CONFIG when none is typed in; a typed one wins", () => {
    const hosted = { FIREBASE_CONFIG: JSON.stringify({ projectId: "jda-live", storageBucket: "x" }) };
    expect(hostedProjectId(hosted)).toBe("jda-live");
    expect(hostedProjectId({ ...hosted, FIREBASE_PROJECT_ID: "jda-test" })).toBe("jda-test");
    expect([hostedProjectId({}), hostedProjectId({ FIREBASE_CONFIG: "not json" })]).toEqual(["", ""]);
    // Firebase App Hosting needs only FIREBASE_CREDENTIALS=default: the settings check passes with that alone
    expect(parseServerConfig({ ...hosted, FIREBASE_CREDENTIALS: "default" }).projectId).toBe("jda-live");
    expect(() => parseServerConfig({ FIREBASE_CREDENTIALS: "default" })).toThrow(/FIREBASE_PROJECT_ID is required/);
  });
});
