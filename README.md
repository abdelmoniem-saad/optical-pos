# LensyPOS — Optical Shop Point of Sale

> **New here (person or AI)?** Read [`HANDOFF.md`](HANDOFF.md) first: what is live, what is waiting, what comes next, and how to work in this repo.

LensyPOS is a web-based point-of-sale system for optical shops: a multi-step sale
wizard with optical examinations, inventory, customers, lab tracking, sales
history, reports, staff/roles and store licensing — in **Arabic and English**
(full RTL support).

The entire UI is a React single-page app in [`web/`](./web) that talks directly
to [Supabase](https://supabase.com/) (Postgres + Row-Level Security). The legacy
Flet/Python desktop app was removed from this repository — the web app is the
only UI (see [History](#history)).

![React](https://img.shields.io/badge/React-19-61DAFB.svg)
![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6.svg)
![Vite](https://img.shields.io/badge/Vite-8-646CFF.svg)
![Supabase](https://img.shields.io/badge/Supabase-3ECF8E.svg)
![vitest](https://img.shields.io/badge/vitest-5-729B1B.svg)
![License](https://img.shields.io/badge/License-MIT-green.svg)

## Features

- **Point of sale** — multi-step wizard (category → customer → examination →
  items → payment), keyboard-first entry (Enter/arrow navigation), discounts,
  partial payments, balance tracking, printable receipts (Arabic + English)
- **Optical examinations** — multiple Rx rows per order (distance / reading /
  contact lens), history and reuse, prescription image attachments
- **Inventory** — product catalog, stock movements (sale, purchase,
  adjustment…), optical metadata (lens/frame types, colors) with drag-sort
- **Customers** — CRM with order history, examination history, and per-customer
  balances (what they owe) since migration `018_purchase_stock.sql` — the balance
  was listed here before it existed
- **Suppliers** — shipments, a payment ledger, and receiving a delivery into stock
  (also `018`; before it, a recorded purchase never moved stock)
- **Lab** — order status pipeline (Not Started → In Lab → Ready → Received)
  with lab-copy printing
- **Sales history** — search/filter invoices, record extra payments, reprint
- **Reports** — revenue summary, low stock, top customers, order statistics
- **Suppliers & purchase payments**
- **Staff & roles** — positions with permission grants, per-user overrides,
  in-app account creation via an Edge Function
- **Notes** — shared per-customer notes with read/unread state
- **Platform admin** — multi-store licensing (trial / active / grace / expired)
- **Global search** across customers, products and invoices
- **PWA** — installable, offline read cache, shared-tablet hygiene
  (cache + in-progress draft cleared on sign-out)

## Stack

- **Vite + React 19 + TypeScript** — client-side rendering
- **Tailwind CSS v4** — design tokens in `web/src/index.css` and `web/src/theme/tokens.ts`
- **React Router 7** — routing, protected shell, URL-driven filters
- **TanStack Query** — server-state cache with localStorage persistence (offline reads)
- **Supabase JS** — browser → Postgres over RLS, Auth, Storage, Edge Functions
- **vitest + jsdom / oxlint** — tests and linting

## Repository layout

```
web/                    the entire application
  src/                  app source (features/, data/, lib/, i18n/, routes/, components/)
  supabase/             SQL migrations 000–010 + SETUP.md (first-time setup)
  public/               PWA icons and manifest assets
supabase/functions/     Edge Function: create-user (staff account creation)
render.yaml             Render blueprint — static site serving web/dist
.claude/launch.json     dev launch config (npm --prefix web run dev)
```

## Quick start

Prerequisites: **Node.js 20+** and a Supabase project.

```bash
git clone https://github.com/abdelmoniem-saad/optical-pos.git
cd optical-pos/web
npm ci                      # first install (npm install works too)
cp .env.example .env.local  # then fill in the values
npm run dev                 # http://localhost:5173 (LAN-exposed for shop tablets)
```

### Environment (`web/.env.local`)

| Variable | Meaning |
| --- | --- |
| `VITE_SUPABASE_URL` | Your Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | Browser-safe **only** because RLS is on every table |
| `VITE_AUTH_EMAIL_DOMAIN` | Staff log in with a username, mapped to `<username>@<domain>` (default `lensypos.local`) |

### Scripts (run inside `web/`)

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server with HMR |
| `npm run build` | Type-check (`tsc -b`) + production bundle |
| `npm run preview` | Serve the production build locally |
| `npm run lint` | oxlint |
| `npm test` / `npm run test:watch` | vitest suite |
| `npm run test:db` | pgTAP database gate — applies every migration in order to a throwaway Postgres and runs all gates (needs `psql`/`bash`/`pgTAP`; CI runs it on every push) |
| `npm run db:fingerprint` | Print the schema fingerprint (needs a migrated database + `pg_dump`) |
| `npm run db:update-fingerprint` | Record the current schema fingerprint as the drift baseline |

## Database & migrations

First-time setup is documented in [`web/supabase/SETUP.md`](./web/supabase/SETUP.md)
(RLS, admin login, atomic checkout RPC, storage bucket, Edge Function deploy).

Migrations run in numeric order in the Supabase SQL editor:

| # | File | What it does |
| --- | --- | --- |
| 000 | `000_base_schema.sql` | Historical base bootstrap (kept for reference — see note below) |
| 001 | `001_security_rls.sql` | Row-Level Security on every table |
| 002 | `002_create_sale_rpc.sql` | Atomic checkout (`create_sale_order`) |
| 003 | `003_purchase_payments.sql` | Purchase payments |
| 004 | `004_rbac_notes.sql` | RBAC tables + notes |
| 005 | `005_notes_edit.sql` | Note editing |
| 006 | `006_note_seen.sql` | Read/unread note state |
| 007 | `007_order_images.sql` | Prescription image attachments |
| 008 | `008_multi_tenancy.sql` | Store scoping, license-gated write policies |
| 009 | `009_store_licensing.sql` | Store licensing (trial/grace/expired) |
| 010 | `010_metadata_sort.sql` | Optical metadata ordering |
| 011 | `011_sale_payments.sql` | Sale payment ledger — split cash/wallet/instapay + later payments |
| 012 | `012_integrity.sql` | Server-side checkout pricing + stock guard, atomic invoice counter, checkout idempotency, `stock_qty` read model |
| 013 | `013_void_refunds.sql` | Voiding (an event, never a delete), refunds in the payment ledger, atomic re-checkout, direct `DELETE` revoked on the seven money tables, line-level discounts |
| 014 | `014_server_rbac.sql` | `resolve_can` / `require_perm` in SQL, the three RBAC tables under tenant policies, store resolution without the email-username fallback, `audit_log` |
| 015 | `015_link_staff_ids.sql` | Repairs a staff row whose id disagrees with its login, in both directions; refuses anything ambiguous |
| 016 | `016_reporting.sql` | Server-side reports, one store-timezone definition of "today", indexed substring search |
| 017 | `017_schema_version.sql` | The database records which migrations it absorbed, so the app can say when it is behind |
| 018 | `018_purchase_stock.sql` | Receiving a delivery into stock (idempotent, weighted-average cost), and per-customer balances / debtor list |
| 019 | 19_lab_dwell.sql | How long a job has been waiting in the lab - the status is stamped by a trigger, so the badge cannot go stale |
| 020 | `020_version_gate.sql` | Makes the drift check trustworthy: a migration that forgets to record its own version now fails CI |
| 030 | `030_money_fixes.sql` | Re-checkout appends ledger and stock deltas (never deletes refunds or re-dates history) and refuses to give money back until it is refunded from History, legacy tenders take no new money, a stale per-tender view is refused, `price_cart` keeps the net with line discounts, a queued checkout's device time is bounded, a partly refunded sale can be voided, a checkout replay is answered before the permission/licence gates, invoice numbers unique per store; security: `link_staff_ids` and `staff_id_problems` dropped, `contact_lens_types` closed, `search_path` pinned on seven functions. Ship with the matching web client (see `RELEASE_030.md`) |
| 031 | `031_per_store_unique.sql` | SKU and lens/frame type and colour names unique per store (not globally), per-store settings key (global key kept until 032), paged `referenced_image_paths` so the photo sweep never lists a live photo, staff limit counts active staff and is checked when switching staff on. Ship SQL first, then `create-user` and the web client (see `RELEASE_031.md`) |
| 032 | `032_actor_core.sql` | Permission checks stay inside a store, store-scoped internals for the register, `tender_key`, `_z_report`, payment/void/close actors must be staff rows, `sale_payments.store_id` NOT NULL, global settings key dropped, weighted-cost fix. Paste after reloading every shop device on the 031 client (see `RELEASE_033.md`) |
| 033 | `033_register.sql` | Offline register groundwork, shipped dark: `register_only` guard on 25 tables, store owner, register tables, owner phone actions, photo tickets, register storage rules, per-store register usernames. See `RELEASE_033.md` |
| 034 | `034_register_ingest.sql` | Register replay, owner claim, sync, recovery and exports. [Release procedure](RELEASE_034.md) and [supervised pilot](PILOT.md). Check the actual project before applying. |

> **Note on 000:** it is the original bootstrap the app shipped with. The live
> project has drifted from it (e.g. Supabase Auth now owns passwords, not the
> legacy `users.password_hash`). The **actual** live schema is captured as
> `web/supabase/baseline/schema_after_012.sql` (run from the **Schema baseline**
> workflow, `.github/workflows/schema-baseline.yml`); see
> [`web/supabase/SETUP.md`](./web/supabase/SETUP.md) → "Schema baseline" for how
> to refresh it. The name says *after_012* because that capture was taken with
> `012_integrity.sql` already applied — use it as the diff base for `013`+.

## Security model

- **RLS on every table** (001) — the anon key shipped in the browser bundle
  cannot read or write anything without it.
- **Roles → grants, per-user overrides**, admin bypass and a superadmin
  break-glass; permission codes are mirrored in `web/src/data/permissions.tsx`.
- **Multi-tenancy** — rows scoped by store (008); license writes are gated
  server-side by `license_write_ok()` policies.
- **Fail-open with visibility** — an account with no role still signs in (so a
  mis-provisioned login never bricks), but the shell shows a visible
  "no access assigned" marker instead of failing silently.

## Store licensing

Each store is licensed (trial / active / grace / expired) — see
`008_multi_tenancy.sql` and `009_store_licensing.sql`. During **grace** the app
is read-only: `SELECT` is allowed, `INSERT/UPDATE/DELETE` policies require
`license_write_ok(store_id)`, and the shell shows a grace banner. Licenses are
managed from the in-app **Platform** page.

## Testing

```bash
npm test
```

Vitest suites cover pricing/discounts, invoice numbering (the historically
buggy path), receipt rendering (Arabic/RTL), POS keyboard navigation,
permissions resolution, in-progress sale draft storage, and an **i18n test that
fails when a `t('…')` key has no Arabic translation**.

## Deploy

[`render.yaml`](./render.yaml) deploys `web/` as a static site:
build `npm ci && npm run build`, publish `dist/`. The app is installable as a
PWA; offline reads are served from the persisted query cache.

## History

Until 2026 this repository also contained a Flet (Flutter-for-Python)
desktop/web UI (`app/`, `main.py`, `tests/`, …) with machine-locked licensing
and a local JSON database. It was removed in commit `62b9272` because the
server-driven UI round-tripped every interaction through Python; the web app
replaced it without a data migration (same Supabase project). Recover anything
from git history if needed.

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make changes (run `npm run build && npm run lint && npm test` in `web/`)
4. Submit a pull request

## License

This project is licensed under the MIT License.

---

**Developed for Lensy Optical Shop** 🏪👓
