# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## Commands

```bash
npm run dev            # next dev; uses dev_ Firestore collections (.env.development)
npm run build          # static export to out/ against LIVE data
npm run build:dev      # static export to out-dev/ against dev_ data
npm run deploy:dev     # build:dev + deploy to the dev hosting site
npm run lint           # already reports many errors; compare against the baseline for files you touch
npx tsc --noEmit       # type-check the web app (excludes functions/)
npm --prefix functions run build   # type-check/compile Cloud Functions (separate package, Node 22)
```

- There is no test suite. Verify with `tsc`, lint on the changed files (`npx eslint <path>`), and the running app.
- `build:dev` uses POSIX syntax (`VAR=x cmd`, `rm -rf`), so on Windows run it from Git Bash with npm's `script-shell` set to bash; it fails under cmd/PowerShell.
- Hosting targets are `live` (`out/`) and `dev` (`out-dev/`), in the same Firebase project. `scripts/checkHostingBuild.cjs` runs as a predeploy step and refuses to put a dev-data build on live or the reverse.
- Maintenance scripts in `scripts/` run through `tsx` (see the `seed:*`, `db:*`, `auth:*`, `import:*` npm scripts). Each file's header documents its flags. Some can write to production (`--target=prod --yes-prod`); use `--dry-run` first where it is supported.

## Architecture

Operations app for a logistics company: freight forwarding, import, KYC and CFS/SEZ masters. It is a client-only Next.js app (`output: "export"`) on Firebase Hosting that talks to Firestore/Storage directly from the browser. There is no server at runtime, so server actions and API routes do not work once deployed; `app/api/import/merge-documents` is unused (merging happens in `lib/import/mergeDocuments.ts`). Privileged work belongs in callable Cloud Functions in `functions/src`.

README.md is outdated: it describes the original password-in-Firestore login. Login now uses Firebase Auth, as described below.

### Dev / live data split

`NEXT_PUBLIC_USE_DEV_DB` is inlined at build time. Everything must go through `lib/firebaseEnv.ts`:
- `col("name")` for every Firestore collection (gives `dev_name` in dev); never pass a literal collection name.
- `storageFolder()` for uploads and `canDeleteStoragePath()` before deletes. Dev jobs are copies whose attachments still point at production files.

Callable functions take an `env` (`AUTH_ENV`) argument and select collections the same way. Do not set the flag in `.env.local`, which would also affect production builds.

### Auth and permissions

- Users log in by username, mapped to an internal email by `loginEmailFor()`. The Auth account carries custom claims `{ env, userId, role }`, which `firestore.rules` checks. The rules are in a staged rollout: live collections are still open, and the locked-down version is in the comment at the end of the file.
- User profiles are written only by Cloud Functions (`adminCreateUser`, `adminUpdateUser`, `adminDeleteUser`).
- `components/AppShell.tsx` gates all of `app/(app)`. It keeps the live profile in `sessionStorage("user")`, where pages read it.
- Module access is enforced in the UI via `lib/import/permissions.ts`: `importRoles`, `appModules`, `moduleAccess` (`view`/`edit`), and CFS/SEZ zone restrictions. Empty role lists mean legacy full access, and a missing `moduleAccess` entry means `edit`. Pages should gate actions with `canActOnImportModule` / `useCanEditAppModule`.

### The `freightForward` collection is the core of the app

Freight Forward and Import are two views of the same documents (`types/freightForward.ts`). `useForImport` puts a job into Import, and `isDeleted` is the trash flag. Freight Forward progress is in `status`/`statusTimeline`; Import progress is in `import*` fields and `importWorkflowTimeline`.

**Reads.** `lib/freightForward/freightSyncStore.ts` holds one shared copy of the whole collection in IndexedDB and listens only for documents whose `updatedAt` is newer than the last sync. Filtering, search, sorting and card counts happen in the browser. Import pages use `useLiveImportRecords()` (`lib/import/importLiveStore.ts`), which derives from that store.

**Writes.** All job mutations belong in `lib/freightForward/freightForward.ts`, including the Import ones. A new mutation must:
- set `updatedAt: serverTimestamp()`, otherwise other browsers never receive the change;
- call `invalidateFreightForwardListCache()` afterwards;
- call `syncFreightForwardCounts(before, after)` if it changes anything the dashboard counts depend on (status, timeline, deletion), since totals are stored in `stats/freightForwardCounts`;
- recompute derived fields when their sources change: `etaSort`, pipeline flags, and `buildFreightSearchIndex()`;
- pass data through `stripUndefined()`, because Firestore rejects `undefined`. It must leave sentinels such as `deleteField()` untouched.

If a script changes documents without touching `updatedAt`, bump `SCHEMA` in `freightSyncStore.ts` to force browsers to re-download.

### Import workflow

Each Import stage is a page with a matching rules file in `lib/import/*Workflow.ts`, which defines the stage's record list, filter cards, counts, and completion/unlock conditions. Change stage logic there rather than in the page. IGM inward (and its attachment) belongs to Z type BE, not Liner. Route names differ from UI labels and permission keys:

| Route | UI label | Module key | Rules |
|---|---|---|---|
| `import/worklist` | Job List | `worklist` | `currentStatus.ts` |
| `import/liner` | Liner (Movement, DO) | `liner` | `linerWorkflow.ts` |
| `import/boe-in` | Z type BE | `ztype` | `boeInWorkflow.ts` |
| `import/transport` | Transport | `transport` | `transportWorkflow.ts` |
| `import/boe-out` | T type BE | `ttype` | `boeOutWorkflow.ts` |
| `import/in-out` | In & Out | `inout` | `inOutWorkflow.ts` |
| `import/accounts` | Accounts | `accounts` | `accountsWorkflow.ts` |

In Freight Forward code, the "movement" status is stored as `momentum`.

### Shared UI

Login lands on `/home`. Colours are tokens in `app/globals.css` (navy, primary, done, banner, a blue-tinted `zinc` scale). They have fixed meanings: blue = action or in progress, amber = pending, green = completed, red = errors, delete or late.

Build pages from the shared parts instead of new markup: `ModuleHeader` (banner; pictures in `public/art`), and in `components/shared`: `StatCard`, `StatusChip`, `TablePager` + `usePageSize`, `ColumnsMenu`, `ViewSwitch`, and `DrawerParts` (side panel header/footer, numbered form sections, button classes). Import lists use the toolbar in `ImportTableExtras.tsx`. The six stages and their done conditions are listed in `lib/import/stages.ts`.

### Code duplicated between app and functions

`functions/` cannot import from `lib/`, so these pairs must be edited together: `loginEmail.ts`, `mobile.ts`, `accountsMail.ts` (`lib/import/` ↔ `functions/src/`), and the zip writer (`lib/import/zipBytes.ts` ↔ `functions/src/zip.ts`).

`whatsappWebhook` (`functions/src/whatsappWebhook.ts`) fills in Transport truck details from WhatsApp messages. It writes jobs directly, so `functions/src/truckMessage.ts` mirrors the truck slot logic in `lib/import/transportWorkflow.ts` and `trucksToLegacyPatch()`; edit them together. When every container has its truck it also completes Transport; if Z type BE is still open, `saveImportBoeInInward()` does that later (`isTransportReadyFromWhatsapp()` mirrors `trucksReady()`). Allowed senders (3 at most) are managed on the Users page through `adminWhatsappSenders`. `WHATSAPP_ENV` in `functions/.env` chooses dev or live data, and results are logged in `whatsappMessages`.

`icegateInbox` (`functions/src/icegateInbox.ts`, every 5 minutes) reads ICEGATE mails from two company Gmail mailboxes (`MAILBOXES`: `main` for INCJJ6 and INNPK6, `hvs` for INTAS6, each with its own secrets and `_state` document) and fills in Z type BE and T type BE: BE number and date from the `.ack` file (job and section found by EZ No and port, since ports share EZ numbers), and the first copy, Final OOC, eTranshipment and eGatepass PDFs (job and section found by the BE number). A job has two EZ refs: Z (`ezRefNumber`, `ezDate`) and T (`tEzRefNumber`, `tEzDate`), entered at the top of the Z type and T type BE panels (`EzRefSection`, `updateImportEzRef()`) and not in the Add job forms; the Delivery Challan prints the T one, or Z when there is none. T type has no eTranshipment field. The first copy only fills an empty Z type BE (or T BE OOC) attachment, and the Final OOC replaces it (recognised by the stored name `icegate-first-…`). Raise `MAIL_KINDS_VERSION` when adding a kind of mail, so the look-back days are read again. It writes jobs directly, so `functions/src/icegateMail.ts` mirrors `getImportInwardBoeCards()`, `getImportTTypeCards()`, `alignBoeEntries()` and the summary fields of `saveImportBoeInInward()` and `saveImportTTypeBoe()`; edit them together. When there is no empty card, an `.ack` replaces the one different number in an open section (`replaceBoe()`), but never a completed card, a newer BE, or one of several numbers. It never changes a card's status or completion. A mail without a job waits until a job with its EZ No or BE number is saved (`mailsOfChangedJobs()`, by `updatedAt`); the timed retry is only a daily safety net, because retrying every waiting mail each run used over 100,000 reads a day. `ICEGATE_ENV` in `functions/.env` chooses dev or live data, and results are logged in `icegateMails`.

`sendAccountsMail` emails real customers from live. Dev sends are redirected to the sender mailbox unless every recipient is in the `DEV_TEST_RECIPIENTS` secret.
