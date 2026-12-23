# Register storage and rules

Phase 2 supplies the local write path, Phase 3b connects the screens and
Phase 4 adds a local sync worker. The cloud build does not open this database.
Owner provisioning and backup are still pending. Keep test data separate
from the shop.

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
its own permanent origin and Chrome profile when provisioning becomes available.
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
  after the referencing operation is acknowledged. Retention and QR capture
  are pending. Note read receipts are local only.

## Synchronization

- `worker.ts` elects one window with the `lensy-register-sync` Web Lock.
  All windows may sell. The worker uses one timeout and listens for local
  commits, cross-window notifications, manual requests and reconnection.
  A separate `:transfer` lock surrounds a drain or photo upload. Updates take
  that lock before the exclusive commit lock. This lets an update proceed
  between drains even when the elected window stays open.
- Future setup must install `meta.registerCredential` with a matching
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
  Provisioning, real Supabase transport and recovery need a separate dry run.

## Integration

1. Open `openRegister()` on the permanent register origin. A newer database
   rejects the open. Show the update message and preserve the site data.
2. Install the single-store snapshot before accepting work. The setup code
   must write `meta.store`, `meta.license`, `meta.register.epoch`, the clock
   and the server's sequence floor. Seed `nextSeq` from `ackedSeq + 1`.
   Import the protected staff markers and use `seedInvoices` to raise the
   invoice counter. The defaults in an empty database are for a new log.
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
node scripts/gen-rules-parity.mjs
npm run test:db:local
```

The tests use synthetic shop data. `tradingDay.test.ts` serializes the PC
outbox and expected reports into `supabase/tests/034_register_parity_test.sql`.
Vitest rejects a stale file. To regenerate intentionally, run that test with
`GENERATE_REGISTER_PARITY=1`, review the SQL and rerun the database suite.
The gate checks the actual migration 034 ingest, the permission catalog,
sales and shift reports, the customer ledger and stock. Keep the production
release sequence in [HANDOFF.md](../../../../HANDOFF.md).
