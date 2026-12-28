// Puts starter data into the local Firestore emulator: the three JDAs. Safe to run again (it overwrites
// the same documents). Refuses to run against anything but a "demo-" project on the emulator.
//   npm run seed          (the emulators must be running: npm run emulators)
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { JDAS } from "../src/lib/jdas.ts";

const projectId = process.env.FIREBASE_PROJECT_ID ?? "demo-jda";
const host = process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080";
if (!projectId.startsWith("demo-")) throw new Error(`Seeding only runs on a "demo-" project (got ${projectId}).`);
process.env.FIRESTORE_EMULATOR_HOST = host;
process.env.METADATA_SERVER_DETECTION ??= "none"; // local only: do not look for Google Cloud

// The emulator may still be starting: wait for it, up to a minute.
async function waitForEmulator() {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`http://${host}/`)).ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`The Firestore emulator is not answering at ${host}. Start it with: npm run emulators`);
}

await waitForEmulator();
const db = getFirestore(initializeApp({ projectId }));
const batch = db.batch();
for (const j of JDAS) batch.set(db.collection("jdas").doc(j.id), { name: j.name, cji3Group: j.cji3Group });
await batch.commit();
console.log(`Seeded ${JDAS.length} JDAs into ${projectId} on ${host}.`);
