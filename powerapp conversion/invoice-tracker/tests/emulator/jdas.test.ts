import { beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { db } from "@/lib/firebase/admin";

// The JDAs as the seed wrote them, in name order.
async function listJdas() {
  const snap = await db().collection("jdas").orderBy("name").get();
  return snap.docs.map((d) => ({ id: d.id, name: String(d.get("name")), cji3Group: String(d.get("cji3Group")) }));
}

// Runs against the real Firestore emulator (npm run test:emulator starts it, runs this, and stops it).
describe("the database, on the Firestore emulator", () => {
  beforeAll(() => {
    execFileSync("npx", ["tsx", "scripts/seed.mts"], { stdio: "inherit", env: process.env });
  });

  it("the seed puts in the three JDAs, and the server reads them back by their stable ids", async () => {
    const jdas = await listJdas();
    expect(jdas.map((j) => [j.id, j.name, j.cji3Group])).toEqual([
      ["jda1", "JDA 1", "jda12"],
      ["jda2", "JDA 2", "jda12"],
      ["jda3", "JDA 3", "jda3"],
    ]);
  });

  it("seeding twice changes nothing", async () => {
    execFileSync("npx", ["tsx", "scripts/seed.mts"], { stdio: "ignore", env: process.env });
    expect((await listJdas()).length).toBe(3);
  });
});
