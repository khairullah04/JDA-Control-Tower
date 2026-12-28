# Adapters: the outside services

The app needs five jobs done by something outside it. Each job has one shape (`types.ts`), a version
that works **now** with no help from IT, and a version for **later**. Screens and actions ask
`index.ts` for the job and never name a service, so switching is a setting, not a rewrite.

| Job                  | Setting         | Now                                                                                            | Later                                                   |
| -------------------- | --------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Microsoft List       | `LIST_SOURCE`   | `file`: upload an export of the List, or `signin`: each person's own Microsoft sign-in (built) | `graph`: read the List through Microsoft Graph (built)  |
| Emails               | `MAIL_VIA`      | `outbox`: kept, downloaded as `.eml`                                                           | `graph`: sent by Microsoft Graph (built)                |
| Supporting documents | `DOCUMENTS_VIA` | `link`: a web link to the document                                                             | `sharepoint`: a SharePoint document library (not built) |
| Chat bot (Ask AI)    | `CHAT`          | `off`                                                                                          | `copilot` or `model` (not built)                        |
| Invoice reading (AI) | none            | people type invoices, or upload a file                                                         | AI Builder fills the List; `LIST_SOURCE=graph` reads it |

The settings are checked when the server starts (`src/lib/config.ts`). A wrong value, a version that is
not built yet, or a missing Microsoft setting stops the server with a message naming the setting.

**What is tested, and what is not.** The two Graph versions are written and tested against a faked
Microsoft (`adapters.test.ts`): the tests fix what the app sends and how it reads the answers. They have
**not yet run against the real PETRONAS tenant**, because the app registration does not exist yet. Expect
small corrections on the first real run, and make them here.

**Where they are used.** The Microsoft List page (`/list`, `src/lib/data/list.ts`) reads the List through
`listSource()` and writes the approval request through `mailer()`. Its rules are in
`src/lib/finance/list.ts` (columns found automatically, amounts, proof links, what is missing, which
invoice is which) and `src/lib/finance/email.ts` (the Outlook-safe email, its subject, the `.eml`).

## What to ask IT for (one app registration)

The server signs in to Microsoft as the app itself (client credentials). Nobody signs in to Microsoft in
a browser, and no token is written to disk.

1. An **app registration** in Microsoft Entra ID, with a **client secret**. Note the secret's expiry
   date: it must be renewed before then, or every Graph call fails with "could not sign in to Microsoft".
2. **Application permissions** (not delegated), with admin consent:
   - to read the List: **Sites.Selected**, plus read access granted on the one site that holds the List.
     (Sites.Read.All also works, but lets the app read every site; ask for Sites.Selected.)
   - to send emails: **Mail.Send**, limited by IT to the one sending mailbox (Exchange Online can restrict
     an app to chosen mailboxes). Without that limit, Mail.Send lets the app send as anyone.
3. These values, for the settings:

   | Setting            | What it is                                                               |
   | ------------------ | ------------------------------------------------------------------------ |
   | `MS_TENANT_ID`     | Directory (tenant) ID of the app registration                            |
   | `MS_CLIENT_ID`     | Application (client) ID                                                  |
   | `MS_CLIENT_SECRET` | The client secret's value. A secret: hosting settings only, never in git |
   | `MS_LIST_URL`      | The List's link, copied from the browser or from Share (for the List)    |
   | `MS_SITE_ID`       | Instead of the link: the site's id                                       |
   | `MS_LIST_ID`       | Instead of the link: the List's id, or its name                          |
   | `MS_MAIL_SENDER`   | The sending mailbox's address (for emails)                               |

## Switching the List to Microsoft Graph

1. Get the app registration and the Sites permission above.
2. Set `MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET`, and `MS_LIST_URL`: the List's link, copied from
   the browser's address bar or from the List's Share button. A team site (`/sites/…`, `/teams/…`) and a
   List in someone's OneDrive (`/personal/…`) are both understood; the app looks up the site and the List
   once. (`MS_SITE_ID` and `MS_LIST_ID` instead of the link also work.)

   **A List in someone's OneDrive** (owner's link, 2026-11-18: `petronas-my.sharepoint.com/personal/…`)
   belongs to that person: when they leave, it is deleted with their OneDrive, and IT may be slower to
   grant an app read access to it. Moving the List to a team SharePoint site before going live is safer;
   then only `MS_LIST_URL` changes.

3. Set `LIST_SOURCE=graph` and restart (or redeploy).
4. To go back: `LIST_SOURCE=file`. Nothing else changes.

What people then see (owner, 2026-11-18): the Approvals page (`/list`) reads the List each time it is
opened, at most once a minute (`refreshListPull` in `src/lib/data/list.ts`), with a **Read again** button.
If Microsoft cannot be reached, the page says so and keeps the last reading. Uploading an export stays
available behind "Upload an export instead", as a backup. The audit log gets a line only when the List's
contents changed.

How it reads (`list-graph.ts`): the List's columns, then every item, 500 at a time. Rows come back by the
columns' **display names**, so they look like an export's rows and the same column mapping reads both. A
List with more than 5,000 items is refused with a message, not cut short without a word.

## Reading the List with your own Microsoft sign-in (`LIST_SOURCE=signin`)

Owner, 2026-11-18: "I want to use the Microsoft List", without waiting for IT. The person signs in to
Microsoft themselves, and the List is read with **their** access (`microsoft-user.ts`):

1. On Approvals, **Sign in to Microsoft** shows a short code and Microsoft's address
   (`login.microsoft.com/device`).
2. The person opens it, types the code and signs in with their PETRONAS account **at Microsoft**; their
   password never passes through this app. The page asks every few seconds whether it is done, then reads
   the List.
3. The permission asked for is `Sites.Read.All`, delegated: reading only, and only what that person can
   open in the browser anyway. A user may grant it themselves unless the company has switched that off.

The refresh token (what lets the app read again later without a new sign-in, for up to about 90 days of
use) is kept in the `msSignIns` collection, one document per person, **locked** with `MS_TOKEN_KEY`
(AES-256-GCM, bound to the person's email). Only the server reaches that collection. Access tokens are
kept in memory only. **Sign out of Microsoft** deletes the document; changing `MS_TOKEN_KEY` signs
everyone out. Settings: `MS_LIST_URL`, `MS_TOKEN_KEY` (`openssl rand -base64 32`, a secret: hosting
settings only); optional `MS_TENANT_ID` (default `organizations`) and `MS_PUBLIC_CLIENT_ID` (default
Microsoft's own "Microsoft Graph Command Line Tools", `14d82eec-204b-4c2f-b7e8-296a70dab67e`).

**Tried 2026-11-18: PETRONAS blocks it** ("an authentication flow that is restricted by your admin"), so it is
switched off; the List comes in as a weekly Markdown file instead (`list-file.ts`, templates in
`public/templates/`).

**What can stop it:** PETRONAS may require an administrator's approval for that app ("Need admin
approval" at Microsoft), or allow this kind of sign-in only from company devices. The page then says so
in words, and the upload stays available. IT's app registration (`graph`, above) is the lasting way: it
does not depend on one person staying signed in. Tested against a faked Microsoft
(`microsoft-user.test.ts`); Microsoft really gives out codes for it (checked 2026-11-18); the sign-in at
PETRONAS itself is not yet tried.

## Switching emails to Microsoft Graph

1. Get the app registration, Mail.Send, and the mailbox limit above.
2. Set `MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET`, `MS_MAIL_SENDER`.
3. Set `MAIL_VIA=graph` and restart (or redeploy).
4. To go back: `MAIL_VIA=outbox`.

Either way, every email is first kept in the `outbox` collection with a line in the audit log
(`mail-outbox.ts`). With `outbox` it waits there and is downloaded as an `.eml` file, which Outlook opens
as a draft to check and send. With `graph` it is sent from `MS_MAIL_SENDER` and marked sent. If the
sending fails, the message is still in the outbox, unsent, and its `.eml` is the way out.

## AI Builder (invoice reading)

The app never calls AI Builder. A Power Automate flow does: it reads an invoice with AI Builder and
writes the result as an item in the SharePoint List. The app then reads that List like any other List
item, so "switching on AI Builder" is building the flow, then `LIST_SOURCE=graph`. The flow needs Power
Automate Premium and Copilot Credits .

Keep the List's column names close to the usual ones (Invoice Number, Vendor, Invoice Amount, Currency,
Description, JDA, Supporting Documents): `autoMapping` in `src/lib/finance/list.ts` finds columns by name
first, then by what they hold.

## Adding a version that is not built yet

For example supporting documents in a SharePoint library, or the chat bot:

1. Write the file here (`documents-sharepoint.ts`, `chat-copilot.ts`) giving the job's shape from
   `types.ts`. Use `graphClient` from `microsoft.ts` for Graph calls: it handles the sign-in, the time
   limit and the error messages, and takes a `fetch` so tests can fake Microsoft.
2. In `src/lib/config.ts`, move its name from `planned` to `built` in `ADAPTERS`, and require the settings
   it needs.
3. Return it from `index.ts` when the setting chooses it.
4. Add tests beside the others, and a line in the table above and in `.env.example`.

Notes for those two:

- **Supporting documents:** Graph cannot read a List item's attachments, so files must live in a document
  library. The later version fills `upload` (it is `null` now) and still gives back a link, so nothing
  that stores links changes.
- **Chat bot:** `chatBot()` gives `null` while `CHAT=off`. A screen shows Ask AI only when it is not
  `null`.
