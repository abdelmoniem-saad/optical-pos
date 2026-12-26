# Register storage and rules

Phase 2 supplies the local write path, Phase 3b connects the screens and
Phase 4 adds a local sync worker, owner setup, recovery and phone photos. The cloud build
does not open this database. Keep test data separate from the shop.

## Running the register

From `web/`, `npm run dev:register` uses loopback port 5175. A new profile
shows the setup notice. `npm run build:register` produces `dist-register/`
and `npm run test:register:browser` uses that build in headless Chrome.
Set `CHROME_PATH` if Chrome is installed elsewhere. The smoke test uses a
temporary profile, creates a sample shop and then refuses HTTP requests for
the application files. It exercises a cached boot, PIN lock, two windows,
draft recovery, checkout, re-checkout, an exam, a local photo and a reload.
There is no demo account, seeding route or sample PIN in the shipping app.

The default `npm run build` remains the cloud build. Keep the register on
its own permanent origin and Chrome profile.
The same Windows user, hostname, scheme and port matter for every launch.
An empty profile does not mean the old profile's data was erased.

## Identity and UI

- Each window creates one local backend and one non-persisted TanStack client.
  The shared permissions provider reads the live local permissions. Expired
  and stranded registers retain viewing and reprints. The write transaction
  rechecks permissions and licence independently.
- Only active staff with a local store role are listed. The PIN is verified
  with PBKDF2-SHA256 and a random salt. Only the `credentials` store contains
  the verifier. Five failures start a one-minute lockout, doubling to 30
  minutes. PIN reset and access changes revoke live sessions atomically.
  The user signs in again after a reset. Staff can change their own PIN with
  their current PIN. Staff editors can reset non-admins. Only the owner can
  reset other admins. The owner's own change requires online reauthentication
  and a matching owner id through migration 033.
- An open `session:<sid>` in `meta` supports revocation and audit recovery
  only. It cannot sign in a window. On acquiring the sync lock the worker
  calls `device.reap()`, which waits 500 ms for live claims before closing
  unclaimed sessions. Exclude session markers and credentials from backups.
- The default lock delay is five minutes. Settings accepts a custom number of
  minutes. Locking, changing routes and hiding the page flush the draft.
  Successful checkout prints from stored rows. An open second window with the
  same checkout key receives the saved receipt. A different checkout using a
  taken number gets a new number and a visible receipt notice.
- Local photos use random paths, a JPEG and a 320-pixel thumbnail. A referenced
  photo becomes pending at commit. Voiding never removes it. Upload starts
  after the referencing operation is acknowledged. The register keeps a
  replaced pending photo until the replacement is acknowledged, then drops
  it without upload. On an explicit refusal or park, the worker sets the
  affected pending images aside for review. Long-term retention is pending.
  Note reads are local only.

## QR photos and owner status

- The cloud site at `VITE_CLOUD_URL` and the register at
  `VITE_REGISTER_ORIGIN` must have separate HTTPS origins. Both builds must
  point to the same Supabase project. Override the register build's QR base
  with the test web origin for a rehearsal. Changing the web address needs
  a register rebuild. Changing the register origin needs a data migration.
- Use the 033 ticket RPCs and deploy `register-photo-drop` with the matching
  function config. Only this function accepts a ticket without a staff login.
  `create-user` and `create-register` still require authentication.
  Never send the service key to the phone or PC. The QR fragment contains
  the ticket and slot only. The phone sends a JPEG of up to 1 MiB with the
  ticket in `X-Photo-Ticket` plus the project's public browser key in `apikey`
  for the hosted gateway. Allow both headers and `content-type` on preflight.
  Omit cookies and staff authorization. Avoid logging tickets. Use synthetic
  images in QA. The staging gateway accepted this request with its dashboard
  defaults. The CLI config allows ticket-only calls to this function.
- The elected worker checks requests on sync and every five seconds while
  a QR is displayed. The local binding includes actor, draft key or sale id,
  invoice, previous path, slot and epoch. A matching upload becomes a local
  draft before cleanup. The PC confirms the attachment through the existing
  checkout or history path. Confirmation can be resumed after a reload.
- The RPC spends the ticket before Storage finishes. An early download
  failure is retried. After an uncertain phone response check the PC, then
  get a new code if necessary. Include storage failures and abandoned drops
  in the rehearsal. Require private Storage for prescriptions and verify
  signed-in downloads. Keep paths confidential and use synthetic photos only
  in dry runs. Uploaded originals are separate from the backup thumbnails.
- The owner view uses `register_status` and `register_flags(50)` from 033.
  These reads stay out of the cloud query cache on disk. The queue and oldest
  timestamp are the PC's last report, which can be stale.

## Synchronization

- `worker.ts` elects one window with the `lensy-register-sync` Web Lock.
  All windows may sell. The worker uses one timeout and listens for local
  commits, cross-window notifications, manual requests and reconnection.
  A separate `:transfer` lock surrounds a drain or photo upload. Updates take
  that lock before the exclusive commit lock. This lets an update proceed
  between drains even when the elected window stays open.
- Setup installs `meta.registerCredential` with a matching
  `storeId`, `epoch`, register auth `uid`, `email` and `password`. Without it
  the worker makes no requests. Only the elected window constructs the
  client. Its session lives under `auth:<uid>:` keys in IndexedDB. Use an
  explicit allowlist for backup metadata. Never copy credentials or tokens.
- `sync.ts` sends ordered prefixes and retires only a confirmed prefix in
  a strict transaction. Losing a reply leaves the same ids for replay.
  A final ping reports the remaining count after a successful drain. A
  vendor park can clear a hold. Only an active admin may retry a held head
  early or archive a permitted leaf and replace it with a noop. A normal
  sync request respects holds and server retry delays.
- `protocol.ts` owns timing, batch limits and response types. The 64 KiB
  target applies to grouped operations. One larger operation is sent alone.
  `meta.bytes` and `meta.photoBytes` are monthly estimates for RPCs and image
  uploads, including a fixed allowance per request. They exclude token
  exchanges and app updates.
- Local schema 3 adds an image status index. Three permanent refusals set
  an image aside without removing it. The PC panel shows the count.
- `progress.lastPushAt` tracks an advance in the acknowledged sequence.
  Heartbeats update the clock's last contact separately. The sync indicator
  requires a configured register, a contiguous acknowledged queue and no
  pending or set-aside photos. Skips, parked edits, flags or a known refusal
  prompt review. Older profiles acquire the timestamp on the next push.
- Setup checks storage protection before claiming the register. The status
  bar rechecks it on focus and periodically. Request protection again only
  on user action, without rerunning setup or touching the register login.

## Setup and recovery

The owner guide is [OFFLINE.md](../../../OFFLINE.md). The register build
expects `VITE_REGISTER_ORIGIN` to contain the exact HTTPS origin, with no
trailing slash or path. Use a register-only environment file or a scoped
build variable. The default remains unset. The setup action is disabled in
an unconfigured build. Set the Supabase URL and public key for an isolated
test shop first. Never ship a service-role key to either frontend.

1. Apply the Phase 4 revision of 034 on a disposable test project before
   deploying `supabase/functions/create-register` there. The original Phase
   1b draft lacks `_register_claim`. JWT verification must stay enabled.
2. `owner.ts` signs in with non-persisting clients. The Edge Function checks
   identity and shop as the caller, then uses the service role for Auth and
   the restricted installation RPCs. `_register_claim` checks ownership,
   licence, expected epoch, takeover and attestation while holding the store
   and register rows. Unknown history returns a boundary for support.
3. `provision.ts` saves the attempt id before conversion. Retrying during the
   open snapshot rotates the password for that same login and resumes staff
   conversion. A new review id invalidates any previous PIN form. The client
   checks the register ping and the counts of all 25 exports. Downloads are
   paged, with the assembled mirror held in memory until installation.
4. `recovery.ts` rechecks the live owner session, export evidence and commit
   sequence under the transfer and commit locks. It swaps the mirror and
   counters in one strict transaction. A failed snapshot close leaves
   `pendingActivation` for retry and prevents trading on a partial install.
   A file restore sets a null transport epoch. Offline audit rows carry the
   previous epoch while the worker stays disabled.
5. On owner reconnection, page through the retained log for operation ids,
   including dup_import. Import a fresh, verified server snapshot and fold
   only unmatched local operations. This costs a full snapshot download in
   addition to the owner log. It avoids merging partial updates into a mirror
   that already includes local payments and movements. Review large-shop
   memory and bandwidth during the pilot. A same-PC reclaim keeps the
   existing mirror and replays the original ids after attestation.
6. `backup.ts` reads one consistent snapshot. A checksum detects accidental
   corruption. It provides no encryption or proof of origin. File handles,
   sessions, login secrets, drafts and PIN verifiers are excluded. The backup
   time for a browser download records when it was requested. Only the user
   can confirm the completed download. A selected directory supports a
   verified write and automatic rotation.

## Integration

1. Open `openRegister()` on the permanent register origin. A newer database
   rejects the open. Show the update message and preserve the site data.
2. Install the single-store snapshot before accepting work. The setup code
   must write `meta.store`, `meta.license`, `meta.register.epoch`, the clock
   and the server's sequence floor. Seed `nextSeq` from `ackedSeq + 1`.
   Import the protected staff markers and raise the invoice counter from
   the exported counters and numeric invoices in the same transaction.
   Seed PINs only after authenticated setup. The owner's own credential
   must be a fresh PIN. Set the register device marker at provisioning.
3. Pass the signed-in window's `{actor, sid}` to
   `commit(db, session, kind, input)`. The TypeScript input for each kind
   lives in `build.ts`. The resulting wire types live in `ops.ts`. Use
   `crypto.randomUUID()` for new entity ids and retain the same checkout
   idempotency key through retries. Do all network, image and WebCrypto work
   before entering the transaction.
4. Read the stored sale to print. A duplicate checkout returns
   `{replay: true, saleId, invoiceNo}` without appending an operation. On a new
   checkout, inspect `op.p.renumbered_from` before printing. A successful
   commit returns its first operation, any follow-ups and the final
   `commitSeq`. Large collections and deliveries can produce several
   operations. They all succeed or fail together.
5. Subscribe to `onCommit` and the `<database name>:changes` BroadcastChannel.
   Notifications follow transaction completion. Re-read `meta.commitSeq` on
   return to a sleeping tab. A notification can end a session but must never
   sign another window in.

## Recovery and constraints

- The sale ledger and stock movements are append-only. A re-checkout supplies
  the previously observed `expect` split and desired payments. A reduction in
  total paid requires an explicit refund. Pass the exact stored method for a
  refund, including case and spaces on older invoices.
- A saved invoice draft should capture `editRevision(db, actor)` when opened.
  Pass it as `draft.editRevision` so a delayed save cannot revive a completed
  edit. Flush the draft writer on idle lock and navigation. Leave incompatible
  draft versions read-only.
- The future sync worker stores an authenticated pending owner command under
  `pendingCommand:<id>` in `meta`. A matching deactivation commits with the
  owner as actor and a null session, including when the register is stranded.
- For recovery, feed verified, ordered, already accepted operations to
  `applyOp(tx, op)` inside a transaction over `COMMIT_STORES`. It reuses the
  original ids and timestamps. The recovery caller owns sequence bookkeeping.
  Never replay refused or parked writes into the mirror.
- A write that cannot be split safely and exceeds 128 KiB fails with
  `OversizedPayload`. Preserve the draft. Migration 034 treats each sale as
  a complete invoice and replaces entire item sets on edit.

## Local checks

Run from `web/`. The SQL test is generated from the same fixtures as Vitest.
The SQL runner requires an empty, disposable database.

```sh
npx vitest run src/lib/register
npx vitest run src/data/backend/local
npm run build
npm run test:phone:browser
npm run build:register
npm run test:register:browser
npm run test:register:browser -- --qr
npm run test:register:recovery
node scripts/gen-rules-parity.mjs
npm run test:db:local
```

The browser checks use disposable Chrome profiles and synthetic records.
The phone test needs Node with native TypeScript stripping. Build with a
test Supabase URL and public key. External connections are blocked during
the tests. The phone check uses the actual request handler with fake storage.
The QR test supplies simulated Auth, ticket and Storage HTTP responses.

The recovery test builds its own entry point without a Vite environment
file. It uses local synthetic export pages, real IndexedDB and a Chrome
private directory in a temporary profile. It checks rotation, restarts
Chrome, then sends the reopened backup over loopback to a blank profile.
It checks an unsent split-payment sale, stock, photo, credentials and the
reconnection guard. Allow several minutes and set `CHROME_PATH` if needed.
The printed heap samples cover JavaScript allocations only. Verify Windows
folder access and storage persistence separately in an installed test app.

`tradingDay.test.ts` serializes the PC
outbox and expected reports into `supabase/tests/034_register_parity_test.sql`.
Vitest rejects a stale file. To regenerate intentionally, run that test with
`GENERATE_REGISTER_PARITY=1`, review the SQL and rerun the database suite.
The gate checks the actual migration 034 ingest, the permission catalog,
sales and shift reports, the customer ledger and stock. Keep the production
release sequence in [HANDOFF.md](../../../../HANDOFF.md).
