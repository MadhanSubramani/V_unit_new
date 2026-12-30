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
- Module access is enforced in the UI via `lib/import/permissions.ts`: `importRoles`, `appModules`, `moduleAccess` (`view`/`edit`), and CFS/SEZ zone restrictions. Empty role lists mean legacy full access, and a missing `moduleAccess` entry means `edit`. The exceptions are `booking_reports` and `booking_masters`, the Bookings tabs with salaries and loans: they exist only in `moduleAccess`, and without an entry only admins can open them (`getBookingTabLevel()`). Pages should gate actions with `canActOnImportModule` / `useCanEditAppModule`.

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
| `import/bookings` | Bookings | `bookings` | `bookingWorkflow.ts` |
| `import/boe-out` | T type BE | `ttype` | `boeOutWorkflow.ts` |
| `import/in-out` | In & Out | `inout` | `inOutWorkflow.ts` |
| `import/accounts` | Accounts | `accounts` | `accountsWorkflow.ts` |

Bookings is not one of the six stages and blocks nothing. A job has one booking per truck in `importBookings` (found by container, `findBookingIndex()`), written only by `saveImportBooking()`; the page lists every container on its own line (`getImportBookingRows()`: the job narrowed to that container, with the real job in `job`). A container is listed, whatever its date, when its truck has a transporter, vehicle and driver in Transport or when it has a booking. A truck without a driver name is taken as a supplier's, unless the vehicle or driver master says otherwise. A new booking is filled in from the job and its truck, and is a copy: later changes in Transport do not reach it. Drivers and vehicles come from the driver and vehicle masters (`drivers` and `vehicles`, in the Masters tab of Bookings). A driver may have no phone number there and is then found by name (`isSameDriver()`), but never on a supplier vehicle, whose driver can have the same name. A vehicle with a supplier (`supplierName`, also on the booking) has no driver payment, needs the supplier's freight, and its driver is left out of the driver report. A truck route with ND, NDR, Nandiambakkam or Mannur makes our own company the paying customer, under the name `…-NDR` or `…-MANNUR` (`getOwnCompanyCustomer()`), so the two are billed apart. While `BOOKINGS_ON_LIVE` is false the module exists only on dev data (`BOOKINGS_ENABLED` hides its page and permissions on live). On dev data the page has two buttons: `bookingTestData.ts` creates sample jobs (`isBookingTest`), and `copyRealJobs.ts` copies the real jobs from live, which it only reads. The Reports tab (`bookingReports.ts`) has a From and To date and counts a trip on its pickup date. Drivers and vehicles download as Excel, consignees as a tax invoice PDF (`generateConsigneePdf.ts`, laid out like the office's own invoice and issued by the firm V Unit, whose GST number and bank differ from those of V Unit Logistics India) after a popup asks for the dates, GST, TDS and received amount, which are not stored; it has no invoice number, as the user wants; that report is by paying customer, and the PDF goes to the customer, so it never shows supplier freight, driver advance or balance. The salary to pay is the salary now in the driver master, counted by days for part of a month, plus the allowance, less advances and loan deduction; the allowance and loan deduction of a month count when its 1st is in the dates (`getPayMonths()`). Allowance and loan deduction are entered per month in the report (`monthPay` on the driver) and loans in the driver master (`loans`); what is left of the loan is always worked out from both (`getDriverLoan()`), and `changeLoan()` in `lib/drivers/drivers.ts` refuses to take back more than was given.

In Freight Forward code, the "movement" status is stored as `momentum`. A Freight Forward job is completed when Movement and Split Manifest are both in its timeline (`isWorkflowCompleted()`); nothing writes a `completed` status any more. Billing, Receivable and Payable are no longer steps, but older jobs still have them in `status` and `statusTimeline`, so read the status with `getCurrentFreightStatus()`.

### Shared UI

Login lands on `/home`. Colours are tokens in `app/globals.css` (navy, primary, done, banner, a blue-tinted `zinc` scale). They have fixed meanings: blue = action or in progress, amber = pending, green = completed, red = errors, delete or late.

Build pages from the shared parts instead of new markup: `ModuleHeader` (banner; pictures in `public/art`), and in `components/shared`: `StatCard`, `StatusChip`, `TablePager` + `usePageSize`, `ColumnsMenu`, `ViewSwitch`, and `DrawerParts` (side panel header/footer, numbered form sections, button classes). Import lists use the toolbar in `ImportTableExtras.tsx`. The six stages and their done conditions are listed in `lib/import/stages.ts`.

### Code duplicated between app and functions

`functions/` cannot import from `lib/`, so these pairs must be edited together: `loginEmail.ts`, `mobile.ts`, `accountsMail.ts` (`lib/import/` ↔ `functions/src/`), and the zip writer (`lib/import/zipBytes.ts` ↔ `functions/src/zip.ts`).

`whatsappWebhook` (`functions/src/whatsappWebhook.ts`) fills in Transport truck details from WhatsApp messages. It writes jobs directly, so `functions/src/truckMessage.ts` mirrors the truck slot logic in `lib/import/transportWorkflow.ts` and `trucksToLegacyPatch()`; edit them together. A truck without a pickup date (`importPickupDate`) gets the day the message was sent. When every container has its truck it also completes Transport; if Z type BE is still open, `saveImportBoeInInward()` does that later (`isTransportReadyFromWhatsapp()` mirrors `trucksReady()`). Allowed senders (3 at most) are managed on the Users page through `adminWhatsappSenders`. `WHATSAPP_ENV` in `functions/.env` chooses dev or live data, and results are logged in `whatsappMessages`.

`portOutTracking` (`functions/src/portOutTracking.ts`, every 30 minutes, live and dev data) looks up containers whose truck route names CCTL (DP World page, many containers in one request, HTML table), CITPL (one container per request, JSON, behind Cloudflare), Ennore or Kattupalli (Adani search form, needs its cookies and token; when one has no record the other is tried) on that port's tracking site. A container that has left gets `portOutAt` and `portDirection: "port_out"` in `importContainerTracking`, the Port and CFS status of each container. `importPortDirection` and `importCfsReached` only sum that up for lists and search (out or reached when every container is), so write them together with it, as `updateImportContainerTracking()` does. Only `Import` rows count, and not those of an old visit, because containers come back to the port as empty exports. It reads only jobs with `importPortTrackingSince`, which `whatsappWebhook`, `saveImportTransportDraft()` and `completeImportTransport()` set and the function removes when done; another place that saves truck routes must set it too. `functions/src/portTracking.ts` (`waitingForPortOut()`) mirrors `lib/import/portTracking.ts` (`needsPortTracking()`); edit them together.

`icegateInbox` (`functions/src/icegateInbox.ts`, every 5 minutes) reads ICEGATE mails from two company Gmail mailboxes (`MAILBOXES`: `main` for INCJJ6 and INNPK6, `hvs` for INTAS6, each with its own secrets and `_state` document) and fills in Z type BE and T type BE: BE number and date from the `.ack` file (job and section found by EZ No and port, since ports share EZ numbers), and the first copy, Final OOC, eTranshipment and eGatepass PDFs (job and section found by the BE number). A job has two EZ numbers: Z (`ezRefNumber`) and T (`tEzRefNumber`; the dates `ezDate` and `tEzDate` are left on older jobs but no longer used), entered at the top of the Z type and T type BE panels (`EzRefSection`, `updateImportEzRef()`) and not in the Add job forms; the Delivery Challan prints the T one, or Z when there is none. T type has no eTranshipment field. The first copy only fills an empty Z type BE (or T BE OOC) attachment, and the Final OOC replaces it (recognised by the stored name `icegate-first-…`). Raise `MAIL_KINDS_VERSION` when adding a kind of mail, so the look-back days are read again. It writes jobs directly, so `functions/src/icegateMail.ts` mirrors `getImportInwardBoeCards()`, `getImportTTypeCards()`, `alignBoeEntries()` and the summary fields of `saveImportBoeInInward()` and `saveImportTTypeBoe()`; edit them together. When there is no empty card, an `.ack` replaces the one different number in an open section (`replaceBoe()`), but never a completed card, a newer BE, or one of several numbers. A mail also sets the steps it proves (`mailStatus()`): Z type BE becomes Filed with its number, and Inward OOC of T type is done when every Z type BE has its Final OOC, even when the checklist or Transport is not finished. A status set by hand is changed only by a newly arrived mail, and a mail never completes a section. "Update now" also does this for jobs that got their mails earlier. A mail without a job waits until a job with its EZ No or BE number is saved (`mailsOfChangedJobs()`, by `updatedAt`); the timed retry is only a daily safety net, because retrying every waiting mail each run used over 100,000 reads a day. "Update now" on the Users page (`adminIcegateUpdate`, `forceIcegateUpdate()`) also reads the mails of the last month once (with its own `_state_month` place, so the timer's reading is unchanged) and tries every waiting mail at once. For now it updates live data from the dev site too. `ICEGATE_ENV` in `functions/.env` chooses dev or live data, and results are logged in `icegateMails`.

`sendAccountsMail` emails real customers from live. Dev sends are redirected to the sender mailbox unless every recipient is in the `DEV_TEST_RECIPIENTS` secret.
