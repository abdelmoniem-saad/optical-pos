# LensyPOS - handoff and current status

**Current work · 2026-12-28** — [Deployment map and operator steps](START_HERE.md) take priority over the historical notes below. The new build targets and licence controls are local. No separate Star project or register activation yet. Never create Star in the shared Platform or apply a shared release to Star. Treat the earlier pilot date as obsolete for Star.

Read this first if you are picking the project up with no history. It says what
is live, what is waiting, what comes next and how to work in this repository
without tripping over its quirks. Last updated 2026-12-28 after production deployment.

**Read this before the historical phase notes.** [PR #10](https://github.com/abdelmoniem-saad/optical-pos/pull/10)
reconciles current main with the Phase 4 claim and the receipt fix. PostgreSQL
16 CI and the web job passed on `6b8e363` and merged main `52687ff`. Both live websites serve that release. Verify
status using [RELEASE_034.md](RELEASE_034.md). Do not merge the earlier draft
of 034 or reapply the SQL if the server already reports 34.

The original shared release used the Star register address. That is a temporary configuration until the split.
The existing web origin stays separate. A holding page is a stop signal.
See the [first-day checklist](PILOT.md). No change to web hosting, server
schema or register hosting by itself approves shop activation.

For a new installation start with [FIRST_SHOP.md in English](FIRST_SHOP.md#english)
or [دليل أول محل بالعربي](FIRST_SHOP.md#arabic). Use synthetic details on TEST.

For setup, operating instructions, deletion and offboarding, start with
[the shop owner's guide](ONBOARDING.md). The short [staff reference](web/OFFLINE.md)
also has Arabic reminders. Use the [Phase 4 release checklist](RELEASE_034.md)
for historical release checks. Use the deployment map for the current environments.

## 1. What the project is

LensyPOS is a point-of-sale system for one optical shop (one store, one shop PC,
the owner's phone), built so it can host more stores later.

- `web/` - the app: React 19 + Vite + TanStack Query 5, talking to Supabase.
- `web/supabase/NNN_*.sql` - numbered database migrations through 034, applied in production. Each is
  applied in order after checking the target and current schema. Each is one
  transaction and records its own number
  (`record_schema_version(N, ...)`).
- `web/supabase/tests/*_test.sql` - pgTAP gates. CI applies every migration to an
  empty database, then runs every gate.
- `supabase/functions/create-user/` - the Edge Function that creates staff
  logins (`index.ts` does the I/O, `authz.ts` the decisions, tested from
  `web/src/lib/createUser*.test.ts`).
- Production: Supabase project ref `qhbprvavoudetjbyxrsn`; the web app is a
  [Render static site](https://lensy-web.onrender.com/) currently tracking `main`. The split Blueprints require manual releases.
  Public sign-up is OFF (staff logins are made by `create-user`).
- GitHub: `abdelmoniem-saad/optical-pos`. Work happens on a branch, lands by PR.

## 2. Where things stand

| Piece | What | State |
|---|---|---|
| 029 | Effective staff permissions (PR #1) | Live |
| 030 | Money fixes, offline checkout queue, security hardening (PR #3) | Live (applied 2026-11-27) |
| 031 | Per-store names, safe photo sweep, active staff seats (PR #4) | Live (applied 2026-11-27, `create-user` deployed) |
| 032 + 033 | Offline register groundwork, shipped dark; read-only phone client (PR #5) | Live (applied 2026-11-28, `create-user` deployed, merged as 1499640) |
| 034 | Register ingest and Phase 4 claim | **Live** on 2026-12-28 via PR #10 and the verified migration. Draft PR #7 is superseded. |

Shared database version at release was **34**. Private image bucket, signup off, all three functions deployed. No real shop was created or claimed. Use the [pilot checklist](PILOT.md) against the dedicated project before activating Star.

**Store owner.** Main Store (`d2fa0efc-5aab-445d-8888-ac68f8088928`) has two admin logins (`admin`, `d`), so 033's backfill left `owner_uid` empty. The owner chose `admin` (`c6abb73f-3f73-4aef-8bbe-b07bc88ab268`); the vendor set it with `set_store_owner` on 2026-11-28 (command in `RELEASE_033.md`, run as the `superadmin` platform account) and the owner confirmed `owner_uid` reads it. Re-check with `select id, name, owner_uid from public.stores;` before Phase 4 setup. Production `teststore` has no owner. Run drills only on the isolated project described below. Staff row `o` has no login (cannot sign in): recreate or switch off.

## 3. The big goal: an offline-first register

The owner wants the shop PC to work fully without internet, forever, and sync
to the cloud when it can so the owner's phone shows the latest data with a
"last synced" status. The cloud website still queues only new sales offline.
The separate installed register uses the local database and synchronizes its queue.

The whole plan is `docs/offline-v2/design.md` (revision 3). Key sections:

- section 1: core decision (the PC keeps an ordered log of operations, the cloud
  replays them through dedicated `_ingest_<kind>` writers; the online money
  functions stay untouched)
- section 2: PC architecture (IndexedDB store, rules engine, clock and licence,
  invoice numbers, PIN sign-in, phone view, photos incl. QR drop)
- section 3: replication protocol; section 4: each migration (031-034) in detail
- sections 5-6: security and recovery; section 7: what to reuse from the old v1
  branch `origin/offline-first`
- section 8: the phased build plan with tests per phase, cutover checklist,
  rollback; section 9: owner decisions (all answered, see below)
- Appendix A: every review finding and where it is resolved

Other background in `docs/offline-v2/`: `critique.md` (review of revision 1) and
`main-map.md` (a map of the code on `main`).

### Phases

| Phase | Content | Days (one developer) | State |
|---|---|---|---|
| 0 | Money fixes (030) | - | Live |
| 0b | 031 | - | Live |
| 1a | 032 + 033 + read-only phone client + create-user 409 | - | Live (PR #5) |
| 1b | 034 register ingestion and exports | - | Live in PR #10 |
| 3a | Cloud backend | 6-9 | Live in PR #10 |
| 2 | PC database and rules | 12-16 | Live in register build |
| 3b | Register shell, PIN lock screen, local backend | 12-18 | Live in register build |
| 4 | Sync, setup, recovery, phone status, QR uploads | 15-21 | Deployed. Production rehearsal and actual hardware checks pending. |
| - | Dry run on a test store, cutover, 2-week pilot | - | Pending. Never claim the owner's shop on the development PC. |
| 5 | Thumbnails, paging, docs | 2-5 | |

### Owner decisions (design section 9)

One shop, one register device; only the owner uses the phone (read-only, with
last-sync status); the owner is the store's existing admin login; photos from
the PC or by QR from a phone (QR needs the PC online); **no offline time limit**
(licence end date only); backups to the Downloads folder until a folder is
chosen; the register runs as an installed Google Chrome app in one fixed Windows
user and Chrome profile. Unanswered items keep the defaults in brackets.

### Phase 1b result (034) and what it means for the next phases

- `web/supabase/034_register_ingest.sql` (~3,400 lines) on branch
  `offline-v2-phase1b`, draft PR #7. Built in three steps by separate agents,
  then reviewed independently for security and money parity; five confirmed
  findings fixed (design Appendix A.6, R34-1 to R34-5). Gates
  `tests/034_register_ingest_test.sql` (268) and `tests/034_ingest_twin_test.sql`
  (12); full suite 1009, green in a Cairo session and in UTC.
- It is a WORKING NUMBER and must not be pasted into production or merged to
  `main` before Phase 4 (design 4.4): applied early, every Phase 4 change would
  need another migration. When applied it takes the next free number with its
  stamp, test files and the register build's `EXPECTED_SCHEMA_VERSION`.
- Everything the PC code and `create-register` must honour (payload shapes,
  outcomes, the store-zone shift-close window, the attested revert boundary,
  export/re-hydrate) is in `docs/offline-v2/034-contract.md`.
- Later branches that need 034 (Phase 4's parity test) should branch from or
  merge `offline-v2-phase1b`.

### Phase 3a release

- Phase 3a starts from `origin/main` at `bfe76c6`. It requires schema 33 and
  has no SQL, Edge Function or register provisioning step. Keep 034 on PR #7.
- Shared screens and hooks use `@backend`. The contract lives in
  `web/src/data/backend/types.ts`. `web/backendPlugin.ts` selects the cloud
  implementation for the app, tests and QA. Omit `VITE_DATA_MODE` or use
  `cloud`. Phase 3b adds a separate register build. Keep Render on the cloud default.
- Preserve `sale-checkout`, the checkout variables, `lensy-query-cache` and
  `access-029`. `checkoutUpgrade.test.ts` replays a synthetic checkout persisted
  with the previous build. `backendSeam.test.ts` enforces the four documented
  cloud-only exceptions. See design sections 2.2 and 8.
- Local checks passed with 379 Vitest tests, two isolated QA tests and 729
  pgTAP assertions through 033 on PostgreSQL 18. TypeScript and the production
  PWA build passed. The existing shim lint warning remains.
- Review via PR and wait for CI. Deploy the cloud client at closing with every
  checkout journal empty. Verify a reload, sign-in, invoice reopening and Lab
  with the shop online. Never clear browser data to empty a journal.

### Phase 2 local implementation

- `codex/offline-v2-phase2` builds on local Phase 3a commit `ac8f706`. Both
  branches still need review and CI. The live schema stays at 33. No setup,
  register sign-in, background replication or change to the live shop yet.
- The PC modules are in `web/src/lib/register/`. `db.ts` opens the database.
  `commit.ts` accepts the actor, session, kind and input. It checks the live
  data, applies the rules and writes the mirror and outbox atomically.
  `applyOp.ts` is also the recovery fold. It handles all 39 operation kinds,
  including replay of `noop`. Only the future sync panel can initiate Skip.
- Local checks passed with 435 Vitest tests, two isolated QA checks and 756
  pgTAP assertions through 033. A separate temporary database with 034 from
  PR #7 accepted 38 synthetic operations. The expected clock-reset flag was
  the only flag and 222 compared fields matched. This was a sample. The full
  Phase 4 parity gate and pilot are still required.
- A temporary Chrome profile retained the draft, invoice, split ledger, stock
  and outbox after a browser restart. A retry returned the same sale and two
  concurrent database connections reserved 50 distinct invoice numbers.
- Large collections and receipts of supplier shipments can span multiple
  operations in one local transaction. The 128 KiB limit rejects oversized
  indivisible writes without changing local state. See design section 2.3.

### Phase 3b local implementation

- `codex/offline-v2-phase3b` starts at Phase 2 commit `de939d8`. The stacked
  branches still need review and remote CI. No live database or deployment
  changes. The production register site and permanent custom domain are still pending.
- From `web/`, `npm run build:register` builds the prompt-update PWA into
  `dist-register/`. `npm run build` keeps producing the web client in `dist/`.
  The register boot guard refuses a cloud cache or checkout journal. Never use
  the shop's web origin to preview the register or clear data to bypass it.
- `npm run test:register:browser` tests the compiled register on a new loopback
  origin, in a disposable Chrome profile with synthetic records. It refuses to
  seed an existing store and shuts off asset serving after PWA installation.
  A normal fresh profile shows **Register setup required**. Do not manually
  populate a shop PC. Provisioning and backup belong to Phase 4.
- `web/src/data/backend/local/` implements the shared backend. `registerMain.ts`
  opens IndexedDB before importing `registerApp.tsx`. Vite must normalize
  Windows paths so boot and shared screens use the same instance. Session
  revocation, draft recovery, PIN policy, clock and storage warnings, local
  photos and the checkout flow are described in
  [the register notes](web/src/lib/register/README.md).
- In Phase 3b the one online action in the register UI was changing the owner's PIN.
  A temporary client verifies the owner password, matching user id and
  `my_permissions().is_owner` from 033. Tested with a simulated verifier.
  No live account was used.
- Local validation passed with 447 application tests, two isolated cloud QA
  checks and 756 database assertions through 033 on disposable PostgreSQL 18.
  Both production builds, TypeScript and the generated SQL check passed.
  The existing shim lint warning remains. Chrome verified a cached boot with
  asset serving disabled, a locked reload, two windows sharing one committed
  receipt, draft recovery, re-checkout and a local exam photo. The backend
  test also covers refund, void and close with network calls forbidden.

### Phase 4 local sync and trading-day test

- `codex/offline-v2-phase4` starts from Phase 3b at `5815c37` and includes
  the reviewed Phase 1b migration and tests via local merge `49bb16d`.
  PR #7 remains separate. Only the staging branch was pushed for testing.
  The production shop remains online. The online client still expects 033.
- The worker and queue panel are in the register build. There is no client
  or network request from the worker without a matching register credential.
  See [register notes](web/src/lib/register/README.md) for the lock order,
  acknowledgement rules, credential boundaries and IndexedDB v3 upgrade.
  The PC processes owner deactivation commands and sends pending photos
  after acknowledgement. The owner phone reads the 033 status and flags RPCs.
- `web/src/lib/register/tradingDay.test.ts` creates a sale with an exam and
  split payments, edits the invoice, collects and refunds money, updates the
  lab, voids another order and closes the shift. The generated pgTAP test
  submits the actual PC operations to 034. The SQL and PC agree on shift,
  sales, customer balance, inventory and permission catalog. All 1,045
  database assertions passed on a disposable local PostgreSQL 18 database.
- TypeScript, both builds, 482 app tests and two cloud QA checks passed.
  Disposable Chrome verified the queue panel, offline restart and checkout
  across two windows with zero application fetch calls. The existing lint
  warning in the psql shim remains.
- Local client tests use simulated HTTP. See the hosted rehearsal below.
  PostgreSQL 16 CI and the schema fingerprint still need verification before release.

### Phase 4 local owner setup and recovery

- The local Phase 4 copy of **034 now includes a service-only
  `_register_claim` RPC** with expected-epoch checks, forced takeover
  reasons, owner and licence checks, resumable attempts and attestation
  before reclaim. Do not use the older draft PR #7 file on its own with
  this client. No production SQL or Edge Function was deployed.
- `supabase/functions/create-register/` and `supabase/config.toml` are
  ready for review. Local checks used fake Auth and HTTP, plus the installed
  Supabase client types. Local Deno was unavailable. The hosted rehearsal
  exercised the function and staff conversion on a separate project.
- [Register notes](web/src/lib/register/README.md) cover the 25-table import,
  setup guards, backup v3, recoverable snapshot close, takeover, restore and
  re-claim. [Shop guide](web/OFFLINE.md) covers daily use. The permanent
  address is the URL the shop PC will always open. The register-only build
  setting `VITE_REGISTER_ORIGIN` is unset for production pending that decision.
  An existing PC with an empty profile should check its address and profile
  before trying setup.
- The offline restore test reconnects after 1,200 newer invoices, rebases
  the queue and checks renumbered receipts, movements and images. TypeScript,
  both builds, 492 application tests and two cloud QA checks passed. Local
  PostgreSQL 18 passed 1,058 assertions, including 13 claim checks. Chrome
  verified an offline backup with photos and no credentials, then a second
  backup containing the newly committed shift close.

### Phase 4 local phone and QR checks

- Owner phone sessions can review last ingest, contact, reported queue,
  held operation, conflict or refusal alerts and the latest 50 exceptions.
  Staff see basic freshness. SQL 033 allows store members to read the same
  short summaries. The owner-only presentation is a UI choice.
- The web app serves `/photo-drop` separately from login and checkout.
  The QR destination comes from the target's phone origin in `web/scripts/release-settings.mjs`.
  The test register points exclusively at the test phone site.
- [Register notes](web/src/lib/register/README.md) describe ticket binding,
  tests and deployment. [Shop guide](web/OFFLINE.md) covers phone photos and
  changing addresses. No new SQL is required for these features.
- Local checks passed for both builds, 502 application tests, two cloud
  QA checks and 1,058 PostgreSQL assertions. Chrome exercised the compiled
  phone page with a synthetic JPEG and the register with simulated Auth
  and Storage. The handler was tested in Node and checked against the
  installed SDK types.

### Phase 4 hosted rehearsal · 2026-12-24

- [Register TEST](https://lensy-register-test.onrender.com/) and
  [phone TEST](https://lensy-phone-test.onrender.com/) are separate free
  static sites. The [staging Blueprint](https://dashboard.render.com/blueprint/exs-dcm6ih88v5cc739pvu50/resources)
  uses `render-staging.yaml` on `codex/offline-v2-staging`. Both sites
  first deployed build `7176a6e`. Service auto-deploys are off. Check the
  deployed commit for each site on Render after code changes. Keep staging
  separate from the production Blueprint and `main`.
- [Supabase staging](https://supabase.com/dashboard/project/fbikirmegkjoibdzurbk)
  has migrations 000 through the Phase 4 version of 034, `create-user`,
  `create-register`, and `register-photo-drop`. The repository's default
  Supabase project is production. Always target staging explicitly for QA.
  Use synthetic data only. The original public bucket and signup settings
  were changed after the authenticated viewer deployed. See the update below.
- The owner's separate test shop was empty and unclaimed after the drill.
  Use the private test login on the setup PC. Never put credentials in Git,
  screenshots or logs. Do not use production accounts or the production teststore.
- The register modules ran with temporary in-memory IndexedDB against
  hosted Auth, Storage, functions and SQL. A second synthetic shop completed
  setup and PIN sign-in. A JPEG ticket returned 204 then 410 on reuse.
  The PC downloaded the correct bytes and removed the temporary copy.
  With network calls disabled the PC saved one 120.25 invoice, 50 cash and
  30 card. Repeating checkout returned the same sale. A backup made before
  sync restored onto an empty register. After both sync and recovery the
  owner saw one invoice, two payments, stock 9 from 10 and the original photo.
  The old PC was fenced off. A phone deactivation reached the replacement PC
  and the cloud. The reported queue drained to zero.
- A second pass resumed an interrupted installation with a rotated password,
  verified that converted staff could no longer sign in online, and rejected
  a retry after activation. The rehearsal shop exited register mode without
  force. Chrome tests separately passed on the compiled builds in disposable
  profiles. Hosted offline assets matched the local builds, including all
  cache entries and revisions. The generated file order varied by platform.

### Full-size Chrome recovery test · 2026-12-26

From `web/`, run `npm run test:register:recovery`. Two temporary Chrome
profiles verified a 28.3 MB backup with 5,000 customers, 2,000 products,
20,000 previous invoices and a new offline sale. The first profile kept
30 daily files and reopened its browser-private test directory after a
restart. The second profile restored the pending JPEG and the unsent sale
with two payments, correct stock and no login to the cloud.

On this PC, grouping 250 writes at a time inside the same transaction
reduced measured setup from 93.8 to 42.6 seconds and restore from 67.5
to 24.9 seconds. The latter excludes reading and checking the file.
Sampled JavaScript heap peaked at 142 MiB on setup/backup and 173 MiB on
restore. These are individual runs with synthetic export pages. They
exclude production network time and total browser process memory.

### Installed test app · 2026-12-26

The staging register is installed in a dedicated Chrome profile on the
test PC. Use the **LensyPOS Register TEST** shortcut. The owner test shop
was still empty and unclaimed at installation. Leave personal credentials,
test shortcuts, profile data and exported backups outside this repository.

Opening the app from a browser tab triggered a focus refresh before a store
existed. This produced a time zone warning. The shell now waits for an
installed shop before refreshing its clock. The Chrome test covers focus,
page show and visibility changes on a blank profile. The first screen checks
installation and reads the storage protection state without claiming a shop.
Submitting setup still checks the address, requests persistence if necessary
and verifies the device marker before online owner verification.

The owner subsequently activated the test shop and created an order. The
PC and hosted owner view agreed after reopening. The server recorded one
sale, its payment and two separate JPEG uploads. Both queues emptied. A
downloaded backup passed the app's checksum and contents checks. Retain
this profile and use the existing PIN. Do not set up or replace it again.

The installed app later reported unprotected storage despite passing the
initial setup check. The cause of the change is unconfirmed. The register
now offers **Protect storage** and rechecks Chrome's response. A fresh
backup and an empty queue remain essential even with persistence enabled.

The installed register received the staging update from `f5209bd`. The
owner retried protection and Chrome confirmed it. After closing the app
and opening a fresh window, the warning stayed gone, **✓ Synced** was
visible and the server had accepted the new session. There was still only
one order. The completed sale intentionally stays editable until **New
Sale**. Check protection again after a Windows restart.

An isolated in-memory file restore of the downloaded backup matched all
24 local tables and both thumbnail references. The restored copy had no
server credential and could not sync. No replacement register was activated.

### Phone History and first-owner setup · 2026-12-26

Both test sites deployed `5a54935`. Phone TEST uses the owner's online
password. The installed register PIN is local. One-time photo tickets
require no login. History failed with PostgREST PGRST201 because migration
032 gave sales a second relationship to users through voided_by. Select
`users!user_id` to show the original cashier. Staging now returns the
invoice, customer and cashier. Invoice search, date ranges, payments, exams
and Lab reads passed. The signed-in Zen owner page opened the invoice and
showed payments and Print without trading controls after a second reload.
Check the same query when preparing the web release from main.

The web Platform page now offers an opt-in first-owner assignment for
new stores only. It checks the create-user response and reads the fresh
store before calling the vendor-only set_store_owner RPC. Store creation,
licensing, roles, login and assignment remain separate writes. Inspect the
existing store on a partial failure. Never retry the entire form blindly.
Mocked UI tests cover the decision and failure paths.

### First shop from Platform · 2026-12-26

- Staging has a dedicated platform account with no shop membership.
  The private Windows login helpers stay outside Git. Use the
  [rehearsal instructions](ONBOARDING.md#try-the-rehearsal-shop).
  Never bootstrap this environment again or give that account to a shop.
- The React form ran in an isolated DOM against hosted staging. One
  submission created a standard licence, Admin and empty Seller positions,
  an online owner account and the owner link. That owner could see one
  shop and had no platform access. The platform permission codes include
  POS even without a shop. The cloud shell now waits for the platform check
  and routes a dedicated vendor to Platform, hiding shop tabs and global
  search. A linked vendor keeps both sets of tabs. The revised login form
  and router opened the new shop list under the dedicated account.
- An in-memory register used the hosted setup function and snapshot. The
  phone became read-only. With fetch disabled, the owner granted New Sale
  View and Create to Seller, set up an employee and added a customer and
  product. The cashier used a separate PIN. Replaying the same checkout
  produced one invoice, one exam, two payments and one stock reduction.
  The owner closed the shift with zero variance. A pre-sync backup restored
  into a second empty database with the queue intact, no device credential
  and a required reclaim. The original synced all 17 operations with no
  flags, skips, refusals or holds.
- The cloud History list, invoice search and detail queries matched before
  and after the owner ended register mode without force. The device was
  revoked, the local employee disabled, the attribution retained and the
  online invoice counter continued at 2. Leave this rehearsal shop online.
  The installed test shop is separate and stayed in register mode. This
  run did not test the physical printer, camera or Windows folder prompts.

### Receipt release and installed update · 2026-12-27

- Printing a synthetic Arabic A4 sheet with different eye values exposed
  reversed measurements beneath the shop and lab headings. OD belongs to
  RIGHT and OS to LEFT. Checkout data and stored exams were unchanged.
  [PR #9](https://github.com/abdelmoniem-saad/optical-pos/pull/9) merged
  into main as `246dbc1`. The two-file fix passed 366 tests, the web
  build and CI. Production is still the online website on schema 033.
  Preserve the fix when reconciling branches. The staging equivalent is
  `918be1f`. All three hosted receipt bundles were checked.
- Both Render TEST sites deployed `8c21abb`. The web viewer downloads
  through authenticated Storage, uses temporary browser URLs and discards
  them on account or path changes. Register images come from IndexedDB.
  The staging prescriptions bucket is private and public signup is off.
  The owner opened both existing images. Another test shop and unauthenticated
  public URLs were denied. Platform and both shop accounts could sign in.
  In Zen an older cached client initially retained public links. Ctrl+Shift+R
  loaded the new viewer and both previews survived a normal reload.
  Production photo access was not changed.
- On the installed PC, the pre-update sync panel showed zero pending
  photos, set-aside images, skips, parked edits and flags. A fresh manual
  download was restored offline in a disposable database and copied to
  the local Test backups folder. Receipt, payment totals and thumbnails
  matched. A restore had no register credential. The full-size originals
  were checked separately. This was a manual download and copy, not a test
  of Chrome's permission to write to an external folder after reboot.
- Applied the update through the TEST app, closed it and relaunched it
  from the same shortcut. The original shop reopened, the unlocked status
  showed synced with no storage warning, and the server reported one
  invoice, zero pending changes, no hold and no alert.
- Staging validation passed 523 unit tests, two cloud tests, both builds,
  the Chrome phone and register tests, and 1,058 pgTAP assertions in a
  disposable local database. All 110 hosted precache files matched local
  output. Separate Chrome recovery restored 20,001 invoices and 20,002
  payments after a browser restart. The [release checks](RELEASE_034.md#3-read-only-checks)
  were run read-only on both synthetic shops. The empty selection returned
  zero rows. The live receipt CI did not exercise the Phase 4 migration.

### First-shop walkthrough and identity checks · 2026-12-27

- Both TEST sites served `25c6cdc`. Confirmed the HTML, 54 phone and 56
  register precache entries and revisions, and the served Shop ID bundles.
  Platform shows the full ID on creation and under each shop. Compare it
  with the register prompt before committing to the mode switch. Arabic
  and English Platform logins showed the same ID as the rehearsal owner.
  Verified public signup was still disabled. With the register claim
  endpoint blocked, the setup dialog in both languages showed the matching
  ID and username, cleared the password input and stopped on Cancel before
  attempting a claim. The original register and its profile stayed intact.
- `89694e5` adds the shop name above search on the phone and distinguishes
  a newly created owner's login from the original TEST helper. Verified
  the client in an isolated DOM against hosted TEST accounts. Both the
  English online shop and Arabic read-only shop showed their correct names
  and opened invoice 000001 under History. TypeScript, 526 unit tests,
  two cloud tests, both staging builds and all three Chrome runs passed.
  The following deployment included these changes.
- The [first-shop guide](FIRST_SHOP.md) covers a new shop, not a migration.
  The English and Arabic versions have matching checklists. Use the
  [full guide](ONBOARDING.md) for access changes, corrections and recovery.

### Practice shop with private photos

On 2026-12-27 both TEST services deployed `8eb33c1`. Verified the login,
Platform, History and register routes, cache revisions and all 110 files
byte for byte. The installed TEST app reopened at its name selector.
Its online owner login was rotated and verified via helper 2. The server
reported zero pending operations, no hold and no alert for that shop.

- With public signup disabled, the React Platform form created a new
  standard shop and linked its first owner in one submission. The owner
  had no vendor role. The IDs matched. An isolated register claimed the
  new shop. An existing web session could no longer add customers.
- The owner configured Seller with view and create for POS and Customers.
  A cashier with a separate PIN attached two synthetic JPEGs using the
  hosted one-use endpoint. Each code returned 204 then 410 on reuse.
  The delivered bytes matched, and the temporary copies were removed.
- With network calls blocked, submitting one checkout twice produced
  invoice 000001 once, 100 total, 40 cash and 60 due. Demo Blue stock
  went from 5 to 4. The shift closed with zero variance. Restoring the
  pre-sync file offline matched both originals, totals, stock and shift.
- The register synced all 21 operations with no flags, holds or refusals.
  The test harness initially mixed DOM form data with Node fetch. That
  combination encoded a plain text request. Matching native multipart
  and Blob types allowed the pending uploads to retry successfully.
  Authenticated originals matched. A different test owner and public
  URLs were denied. Arabic and English History showed both thumbnails.
  The post-sync restore had both thumbnails and no device credential.
- The owner returned only this practice shop to online mode without
  force. Its temporary cashier became inactive and the receipt remained.
  Helper 7 opens the owner login for this example. The disposable register
  checkpoint was removed. Keep this shop online and the original TEST
  register in its own profile. This used isolated test clients with real
  staging services. It did not exercise a physical camera or printer.

### Remaining Phase 4 work

1. Continue the [test shop walkthrough](web/OFFLINE.md#test-shop-walkthrough)
   from the phone and offline checks. Verify a real camera scan, printing,
   storage protection and Windows folder permission after a PC restart.
   Repeat recovery with a user-selected folder and the installed app.
   The automated test uses Chrome's private test filesystem, which does
   not exercise permission prompts for an external folder.
2. Repeat the synthetic setup in the intended production project after
   its approved release, with a separate profile and real phone camera.
   See [pilot checks](RELEASE_034.md#4-first-customer). Do not replace
   the installed TEST register.
3. Before shop cutover, review design sections 3, 4, 6 and 8. Verify the
   production checks including the seven-day observation period and the
   supervised rehearsal. Keep both approved addresses unchanged.

## 4. How to work here

### Git
The checkout is owned by another Windows user, so every git command needs
`git -c safe.directory=D:/Projects/optical-pos/optical-pos ...`. Never change
global git config. Never stage `.junie/` (an unrelated tool folder). Commit
messages end with the Co-Authored-By line; PR bodies with the Claude Code line.

### Tests (all must be green before a PR)
```sh
cd web
npx tsc -b && npx vitest run && npx oxlint && npm run build
npx vitest run --config qa/vite.config.ts qa/cloud.test.ts
npm run build:register
npm run test:register:browser
node scripts/gen-rules-parity.mjs
git -c safe.directory=D:/Projects/optical-pos/optical-pos diff --exit-code -- supabase/tests/rules_parity_test.sql
npm run db:local          # once: starts a throwaway local Postgres (Windows, embedded)
npm run test:db:local     # recreates database "lensy", applies 000-NNN, runs every gate
```
- To run the suite in a separate database (e.g. parallel agents): create it via
  the shim (`export PATH="$PWD/web/.local-db/shim:$PATH"; psql postgresql://postgres:postgres@localhost:5432/postgres -c 'create database X'`)
  and run `DATABASE_URL=postgresql://postgres:postgres@localhost:5432/X bash web/scripts/test-db.sh`.
- `psql` locally is a node shim: no backslash meta-commands; put SQL in a file and use `-f`.
- Local Postgres is 18.x; CI uses 16. CI is the authority.
- The one oxlint warning in `web/scripts/psql-shim.js` predates everything.

### Adding a migration
1. `web/supabase/NNN_name.sql`: header comment explaining every change and the
   production-apply rules; `begin; ... record_schema_version(NNN, '...'); commit;`
   idempotent; every function pins `search_path`; SECURITY DEFINER functions
   revoke from `public, anon` and grant explicitly; every table has RLS
   (`tests/030_security_hardening_test.sql` fails otherwise).
2. A gate `web/supabase/tests/NNN_name_test.sql` (begin/rollback, pgTAP plan).
3. Bump `EXPECTED_SCHEMA_VERSION` in `web/src/lib/schemaVersion.ts` and its test
   when the client needs the new schema.
4. `RELEASE_NNN.md` (order of SQL / Edge Function / merge, prechecks, checks),
   a step in `web/supabase/SETUP.md`, a row in `README.md`'s migration table.
5. **Schema fingerprint:** CI is authoritative. If the schema changed, CI's
   "Schema drift - fingerprint" step fails and prints the new hash; write it to
   `web/supabase/schema.fingerprint`, note it in the RELEASE file, push.
6. The SQL must be applied to production BEFORE the PR is merged when the client
   depends on it (Render deploys `main` immediately).

### Editing quirks
- Many files have CRLF line endings. The Edit tool copes; a script that matches
  text must normalise `\r\n` first.
- In JavaScript `String.replace`, `$$` in the replacement becomes `$` - fatal for
  SQL dollar quotes. Use `split(a).join(b)`.
- Never run `tests/*_test.sql`, `_shim.sql` or local-db scripts against production.

## 5. Other documents
- `RELEASE_029.md`, `RELEASE_030.md`, `RELEASE_031.md`, `RELEASE_033.md` - per-release steps.
- `web/supabase/SETUP.md` - every migration step from a fresh project (steps 1-30).
- `DEFERRED.md` - what was deliberately not done and when to revisit it.
- `IMPLEMENTATION_PLAN.md` - older plan; the offline work follows `docs/offline-v2/design.md`.
