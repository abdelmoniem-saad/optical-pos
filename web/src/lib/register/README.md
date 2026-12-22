# Register storage and rules

Phase 2 supplies the local write path. The cloud build does not open this database.
The register UI, PIN verification and authenticated sync worker come later.

## Integration

1. Open `openRegister()` on the permanent register origin. A newer database
   rejects the open. Show the update message and preserve the site data.
2. Install the single-store snapshot before accepting work. The setup code
   must write `meta.store`, `meta.license`, `meta.register.epoch`, the clock
   and the server's sequence floor. Seed `nextSeq` from `ackedSeq + 1`.
   Import the protected staff markers and use `seedInvoices` to raise the
   invoice counter. The defaults in an empty database are for a new log.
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
node scripts/gen-rules-parity.mjs
npm run test:db:local
```

The tests use synthetic shop data. The generated gate exercises the existing
PostgreSQL functions through migration 033 and checks the list of money
operations when the separate ingest migration is present. Keep the production
release sequence in [HANDOFF.md](../../../../HANDOFF.md).
