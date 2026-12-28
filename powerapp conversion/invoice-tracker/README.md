# JDA Invoice Tracker

The Invoice Tracker part of the JDA Control Tower, on its own. It contains:

- **Approvals:** the Microsoft List, and sending invoices to the Project Lead
- **Invoice history:** each invoice's page, and approving or rejecting
- **CJI3 payments:** uploading the SAP export, automatic matching, matching by hand
- **Payment tables**
- **Sanctioned amounts**
- **Projects & settings**, the **Audit log** and the **Error log**

**There is no sign-in.** Anyone who can open the app can use it, and every action is recorded in the Audit log under one user, set by `TRACKER_USER_EMAIL` and `TRACKER_USER_NAME`. So put it where only the right people can reach it: for example behind the company network, or with the host's own sign-in switched on (Azure App Service _Authentication_, Vercel _Deployment Protection_).

It is built with Next.js 16 and TypeScript, and keeps its data in Firebase Firestore.

## What is where

| Folder / file                   | What it is                                                                                         |
| ------------------------------- | -------------------------------------------------------------------------------------------------- |
| `src/app/(app)/list`            | Approvals (the Microsoft List, the approval email)                                                 |
| `src/app/(app)/invoices`        | Invoice history, each invoice, new invoice, the Excel download                                     |
| `src/app/(app)/cji3`            | CJI3 payments                                                                                      |
| `src/app/(app)/payments`        | Payment tables and their download                                                                  |
| `src/app/(app)/sanctioned`      | Sanctioned amounts                                                                                 |
| `src/app/(app)/projects`        | Projects & settings                                                                                |
| `src/app/(app)/audit`, `errors` | Audit log, Error log                                                                               |
| `src/lib/finance`               | The rules: money, tax, the approval steps, CJI3 reading and matching, the Payment table, the email |
| `src/lib/data`                  | Reading and writing Firestore                                                                      |
| `src/lib/adapters`              | The Microsoft List and email: a file or Microsoft Graph                                            |
| `src/lib/auth`                  | The one local user (`session.ts`) and the optional role lists (`roles.ts`)                         |
| `public/templates`              | The weekly Markdown templates for the List and CJI3                                                |
| `firebase/`                     | Firestore rules: they refuse everyone, so only the server reads and writes                         |
| `tests/`                        | Database tests (`emulator/`), screen tests (`e2e/`) and the files they upload (`fixtures/`)        |
| `scripts/seed.mts`              | Puts the three JDAs into the local database                                                        |
| `azure-pipelines.yml`           | Azure DevOps: checks on every push, goes live from `main`                                          |

## Run it on your computer

You need **Node.js 22 or newer** and **Java 21** (the Firestore emulator runs on Java).

```
npm install
cp .env.example .env.local
npm run emulators        # terminal 1: the local database (kept in .emulator-data/)
npm run seed             # terminal 2, once: the three JDAs
npm run dev              # then open http://localhost:3000
```

The app opens on **Approvals**. Everything local runs on a `demo-` project, which can never reach a real Firebase project.

## Checks

```
npm run check            # lint, types, formatting, unit tests
npm run test:emulator    # database tests, on their own emulator (project demo-test)
npm run test:e2e         # screen tests in a real browser (first time: npx playwright install chromium)
```

## Put it online

The settings are in `.env.example`. For a real Firebase project:

| Setting                                   | Value                                                                                                                       |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `FIREBASE_PROJECT_ID`                     | The real project id                                                                                                         |
| `FIREBASE_CREDENTIALS`                    | `service-account`                                                                                                           |
| `FIREBASE_SERVICE_ACCOUNT`                | The service-account key file's contents (Firebase console → Project settings → Service accounts → Generate new private key) |
| `TRACKER_USER_EMAIL`, `TRACKER_USER_NAME` | Who the Audit log names                                                                                                     |
| `LIST_SOURCE`, `MAIL_VIA`                 | `file` and `outbox` until IT sets up Microsoft Graph (`src/lib/adapters/README.md`)                                         |

Leave `FIRESTORE_EMULATOR_HOST` and `NEXT_PUBLIC_USE_EMULATORS` **unset** online. Then:

```
npm ci && npm run build && npm run start
```

The app refuses to start if a setting is wrong, and names the setting.
