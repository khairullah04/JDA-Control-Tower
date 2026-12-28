import "server-only";
import { applicationDefault, cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { serverConfig } from "@/lib/config";

// The one way the server reaches Firebase. Only the server writes the database (see README.md; section
// 3); the browser's rules allow nothing. On the emulators the Admin SDK finds them through
// FIRESTORE_EMULATOR_HOST, and needs no key.
function app(): App {
  const existing = getApps()[0];
  if (existing) return existing;
  const config = serverConfig();
  const credential =
    config.credentials === "service-account" && config.serviceAccount
      ? cert({
          projectId: config.serviceAccount.project_id,
          clientEmail: config.serviceAccount.client_email,
          privateKey: config.serviceAccount.private_key,
        })
      : config.credentials === "default"
        ? applicationDefault()
        : undefined;
  return initializeApp({ projectId: config.projectId, ...(credential && { credential }) });
}

// Kept on globalThis, not in this module: pages and route handlers can each load their own copy of this
// file (and a code change in development reloads it), while the Firebase app underneath stays the same
// one. settings() may be called once per app, so a second copy must find the first one's Firestore.
const shared = globalThis as typeof globalThis & { jdaFirestore?: Firestore };
export function db(): Firestore {
  if (!shared.jdaFirestore) {
    const firestore = getFirestore(app());
    firestore.settings({ ignoreUndefinedProperties: true });
    shared.jdaFirestore = firestore;
  }
  return shared.jdaFirestore;
}
