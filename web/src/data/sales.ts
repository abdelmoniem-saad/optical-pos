import { invalidateSales } from './refresh'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { backend } from '@backend'
import type { PaymentLine } from '../lib/payments'
import { CHECKOUT_MUTATION_KEY } from '../lib/offlineMutations'
import type { OrderExaminationInsert, Sale } from '../lib/database.types'

const KEY = ['sales'] as const

/** Today's invoices (id + invoice_no), oldest first - powers the POS day
 *  navigation (first / previous / next / last customer of the day).
 *  Shares the ['sales'] prefix, so every checkout invalidation refetches it. */
export function useTodaySales() {
  return useQuery({
    queryKey: [...KEY, 'today-nav'],
    queryFn: backend.sales.today,
  })
}

/**
 * Lean sales feed for aggregate screens (Reports): header columns ONLY -
 * deliberately WITHOUT sale_items, which dominate the payload as data grows.
 * Years of orders stay a few hundred KB this way.
 *
 * `voided_at` is fetched AND filtered in the database. It has to be: a voided
 * sale keeps its money columns (so the audit trail reads true), so a report
 * that sums `net_amount` without this filter counts a void as REVENUE - the
 * shop looks richer by exactly the amount it gave back. The partial index
 * `sales_live_idx ... where voided_at is null` makes the filter free.
 *
 * The count of voided rows is returned alongside, so the screen can say
 * "3 invoices voided" instead of quietly dropping them.
 */
/**
 * Reporting, Phase 4.
 *
 * Before 016 these totals were computed in the browser from a download of every
 * sale header in the store. Two problems: the payload grew without bound, and
 * the arithmetic could forget a rule - which it did, when voiding started
 * working in Phase 2 and `voided_at` was never filtered, so every void made the
 * shop look richer.
 *
 * The database now does the arithmetic (migration 016), which makes the void
 * exclusion something the schema enforces rather than something a view has to
 * remember. These hooks call the RPCs and fall back to the client path when the
 * migration is not applied yet, so a store can be behind without breaking.
 */
export interface ReportTotals {
  revenue: number
  paid: number
  balanceDue: number
  orderCount: number
  pendingLab: number
  readyLab: number
}

export interface TopCustomer {
  name: string
  total: number
}

export interface VoidSummary {
  voidedCount: number
  voidedNet: number
}

export const fetchReportTotals = backend.reports.totals
export const fetchTopCustomers = backend.reports.topCustomers
export const fetchVoidSummary = backend.reports.voidSummary
export const fetchStoreDay = backend.reports.storeDay

export interface SalesSummary {
  sales: Sale[]
  voided: Sale[]
}

export function useSalesSummary() {
  return useQuery({
    queryKey: KEY,
    queryFn: backend.sales.summary,
  })
}

/** Search terms must not inject PostgREST or-syntax. */
function sanitizeTerm(t: string): string {
  return t.replace(/[,()]/g, ' ').trim()
}

const SALES_PAGE = 50
export type SalesRange = 'all' | 'today' | 'month'

/** Where the next page starts: the last row's sort key.
 *
 *  Both parts are needed. `order_date` alone is not a cursor - sales can share a
 *  timestamp (two checkouts in the same second, or a re-checkout), and a
 *  date-only cursor either skips the rest of that second's rows or re-fetches the
 *  same page forever. `id` is unique, so (order_date, id) totally orders the list
 *  and paging is stable no matter what is inserted while the cashier reads. */
export type SaleCursor = { order_date: string; id: string }

/**
 * Paged, server-filtered sales feed for History. Loads SALES_PAGE orders at a
 * time (newest first) and grows gracefully: filters run in Postgres (date
 * range, invoice-number match, or customer-name match resolved to ids), so
 * the browser never downloads the whole table.
 */
export function useInfiniteSales(range: SalesRange, term: string, saleId: string | null = null) {
  const t = sanitizeTerm(term)
  return useInfiniteQuery({
    queryKey: [...KEY, 'paged', range, t, saleId],
    // A CURSOR, not an offset. With OFFSET, a sale rung up while the cashier is
    // reading page 2 shifts every later row down by one, so they see the same
    // invoice twice and one goes missing. Two registers selling at once makes
    // that routine rather than rare.
    //
    // The cursor is (order_date, id) rather than order_date alone: several sales
    // can share a timestamp - two checkouts in the same second, or a re-checkout -
    // and a date-only cursor would either skip them or loop forever on the same
    // page. `id` is unique and total, so the pair is a stable sort key.
    initialPageParam: null as SaleCursor | null,
    queryFn: ({ pageParam }) => backend.sales.page(range, t, saleId, pageParam, SALES_PAGE),
    // The walk stops on a SHORT final page, not on the accumulated count. The count cannot be trusted for
    // this - it is taken AFTER the search filter, so it can disagree with a cursor
    // walk that also filters server-side, and using it yields either an empty
    // extra page or an infinite walk. A short page is an honest end-of-data.
    getNextPageParam: (_last, all) => {
      const rows = all.flatMap((p) => p.rows)
      if (_last.rows.length < SALES_PAGE) return undefined
      const lastRow = rows[rows.length - 1]
      if (!lastRow?.order_date) return undefined
      return { order_date: lastRow.order_date, id: lastRow.id }
    },
  })
}

/** Paged lab feed: only orders that have a lab status, filtered in Postgres. */
export function useInfiniteLabSales(status: string, saleId: string | null = null) {
  return useInfiniteQuery({
    queryKey: [...KEY, 'lab', status, saleId],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => backend.sales.labPage(status, saleId, pageParam, SALES_PAGE),
    getNextPageParam: (last, all) => {
      const loaded = all.reduce((sum, p) => sum + p.rows.length, 0)
      return loaded < last.count ? all.length : undefined
    },
  })
}

/** All of one customer's orders, with line items AND examinations embedded.
 *  Powers the customer detail page (orders + prescription history). */
export function useCustomerOrders(customerId: string | null) {
  return useQuery({
    queryKey: ['customer-orders', customerId],
    enabled: !!customerId,
    queryFn: () => backend.sales.customerOrders(customerId!),
  })
}

export type CartLine = {
  product_id: string
  qty: number
  unit_price: number
  total_price: number
  name: string
  /** Line-level discount (migration 013), with the reason it was given. The
   *  database refuses a discount larger than the line, and recomputes the
   *  header from it, so this is a request rather than a stored truth. */
  discount?: number
  discount_reason?: string | null
}

export type CreateSaleInput = {
  customerId: string | null
  userId?: string | null
  items: CartLine[]
  examinations?: Omit<OrderExaminationInsert, 'sale_id'>[]
  totals: {
    total_amount: number
    discount: number
    net_amount: number
    amount_paid: number
  }
  doctorName?: string
  paymentMethod?: string
  /** Split tenders for this checkout (migration 011):
   *  [{method:'cash', amount:600}, {method:'instapay', amount:400}].
   *  Omitted = legacy single-method flow (one line synthesized from amount_paid). */
  payments?: PaymentLine[]
  // Expected delivery date shown on receipts/lab copy (YYYY-MM-DD).
  deliveryDate?: string
  // Order photo slots (migration 007): prescriptions paper / frame picture.
  rxImagePath?: string | null
  frameImagePath?: string | null
  // If provided (assigned earlier in the wizard), reuse it instead of generating.
  invoiceNo?: string
  // One key per checkout attempt (migration 012): replaying the same key
  // (double-tap, retry after a lost response) returns the SAME sale instead
  // of creating a second one. Minted by the POS wizard and kept with the draft.
  idempotencyKey?: string | null
  /** Migration 022: what this sale IS. Absent means 'sale', so every ordinary
   *  checkout is unchanged; only a standalone prescription claims 'prescription',
   *  which keeps it out of `order_count` while leaving it in History and in the
   *  lab queue - it is a real job, just not a billable order. The database
   *  re-derives this from the cart rather than trusting it, so claiming the wrong
   *  value here is harmless. */
  kind?: 'sale' | 'prescription'
  /** When Finish was clicked (ISO). A checkout queued offline and replayed
   *  later keeps THIS as order_date and paid_at, so it lands in the store day
   *  the money was actually taken, not the day it reached the server. */
  orderDate?: string
}

export const createSaleMutationFn = backend.sales.create

export function useCreateSale() {
  const qc = useQueryClient()
  return useMutation({
    mutationKey: CHECKOUT_MUTATION_KEY,
    mutationFn: createSaleMutationFn,
    onSuccess: () => {
      void invalidateSales(qc)
      qc.invalidateQueries({ queryKey: KEY })
      qc.invalidateQueries({ queryKey: ['inventory'] })
    },
  })
}

export type UpdateSaleFullInput = CreateSaleInput & {
  saleId: string
  invoiceNo: string
  /** Whether the sale had examinations BEFORE this re-checkout. */
  previousHadExams: boolean
  /** The amount_paid the client last saw (migration 030). The server refuses
   *  the re-checkout if a payment or refund landed since, instead of
   *  reconciling the ledger to a tender list that never saw it. */
  expectedAmountPaid?: number
  /** The per-method tenders the client last saw on the ledger (migration 030).
   *  The server refuses if History changed the split since, even at the same
   *  total (e.g. 100 cash refunded and 100 collected by card). */
  expectedTenders?: PaymentLine[]
}

/**
 * Replace an existing sale's contents after an in-place re-checkout.
 *
 * Migration 013 moved this into `update_sale_order()`: ONE transaction that
 * re-prices the lines against the catalog, refuses a stale cart, swaps the
 * items / exams / stock movements / payment ledger, and recomputes the header.
 * It used to be five separate client round-trips, so a failure in the middle
 * left a half-written order (threat T6). The client-side path is kept only for
 * databases that have not run 013 yet - and on those it is already the old,
 * non-atomic behaviour, so nothing regresses.
 */
export function useUpdateSaleFull() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: backend.sales.recheckout,
    onSuccess: () => {
      void invalidateSales(qc)
      qc.invalidateQueries({ queryKey: KEY })
      qc.invalidateQueries({ queryKey: ['inventory'] })
      qc.invalidateQueries({ queryKey: ['customer-orders'] })
      qc.invalidateQueries({ queryKey: ['past_examinations'] })
    },
  })
}
export function useUpdateLabStatus() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: backend.sales.setLabStatus,
    onSuccess: () => invalidateSales(qc),
  })
}

/**
 * Attach/replace one of an order's two photo slots (prescriptions paper or
 * frame picture). `path === null` clears the slot.
 */
export function useSetOrderImage() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: backend.sales.setImage,
    onSuccess: () => invalidateSales(qc),
  })
}

// ---- lab workflow vocabulary (single source of truth) ----

/** The ONLY lab statuses the Lab tab understands. Every editor/badge/filter
 *  must use these so colors and filters stay aligned across screens. */
export const LAB_STATUSES = ['Not Started', 'In Lab', 'Ready', 'Received'] as const

/** The lab queue with dwell times (migration 019).
 *
 *  `lab_status` alone could not answer "how long has this been waiting?" - the
 *  column is a string with no timestamp, so the Lab screen could colour a badge
 *  by status while being unable to say which job was stuck. `lab_queue()` is a
 *  function rather than a plain select because the durations are computed in
 *  Postgres from stamps the trigger maintains, and because it is tenant-scoped
 *  the way 016 scoped its reports. */
export type LabQueueRow = {
  sale_id: string
  invoice_no: string
  lab_status: string
  order_date: string | null
  status_since: string | null
  hours_in_status: number
  hours_total: number
  customer_name: string
}

export function useLabQueue(status: string | null) {
  return useQuery({
    queryKey: ['lab-queue', status],
    queryFn: () => backend.sales.labQueue(status),
  })
}

/** "3h" / "2d" / "5w" - short enough for a badge, and in the shop's units.
 *
 *  Weeks rather than months deliberately: a job in the lab for a month is a
 *  failure so rare that rounding it to "1mo" hides the number that matters. */
export function formatWait(hours: number): string {
  // `<= 0` rather than `< 0`: zero means "no measurable wait" (a job stamped
  // moments ago, or a database with no 019 stamps), and it must render as
  // nothing. WaitBadge guards the same way, so the two agree and a just-started
  // job shows no badge at all rather than "<1h".
  if (!Number.isFinite(hours) || hours <= 0) return ''
  if (hours < 1) return '<1h'
  if (hours < 24) return `${Math.floor(hours)}h`
  const days = Math.floor(hours / 24)
  if (days < 14) return `${days}d`
  return `${Math.floor(days / 7)}w`
}

/** Badge classes per status - kept next to the vocabulary so they can't drift. */
export const LAB_STATUS_COLORS: Record<string, string> = {
  'Not Started': 'bg-surface text-muted',
  'In Lab': 'bg-warning-bg text-warning',
  Ready: 'bg-success-bg text-success',
  Received: 'bg-brand-bg text-brand-dark',
}

/** Columns on `sales` that migration 013 made LEDGER-OWNED: a direct UPDATE
 *  is refused by a trigger, because these four are recomputed from
 *  `sale_payments` / the catalog by the checkout RPCs. Stripped from every
 *  generic header patch so an ordinary edit never trips the guard. */
export const MONEY_COLUMNS = [
  'total_amount',
  'discount',
  'net_amount',
  'amount_paid',
] as const satisfies readonly (keyof Sale)[]

/** Patch header fields of an existing sale (doctor, dates, photos, lab status…).
 *  Money columns are deliberately dropped: they belong to the ledger. Change
 *  what was paid through the Add-payment flow, not from here. */
export function useUpdateSale() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: backend.sales.update,
    onSuccess: (_data, vars) => {
      void invalidateSales(qc)
      qc.invalidateQueries({ queryKey: KEY })
      qc.invalidateQueries({ queryKey: ['customer-orders'] })
      void vars
    },
  })
}

/**
 * Void a sale (migration 013). This is an EVENT, not a delete: the header,
 * the lines, the exams and the original payment rows all stay, and the sale
 * gains voided_at / voided_by / void_reason. The database puts the stock back
 * (when `restock`), mirrors every tender as a negative `kind = 'refund'` row so
 * the per-method cash-up stays truthful, and recomputes amount_paid.
 *
 * Until 013 is applied the function is missing and the mutation fails loudly
 * rather than silently doing nothing - a void that appears to work but erases
 * nothing would be worse than an error.
 */
export function useVoidSale() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: backend.sales.voidSale,
    onSuccess: () => {
      void invalidateSales(qc)
      qc.invalidateQueries({ queryKey: KEY })
      qc.invalidateQueries({ queryKey: ['inventory'] })
      qc.invalidateQueries({ queryKey: ['customer-orders'] })
      qc.invalidateQueries({ queryKey: ['sale_payments'] })
    },
  })
}

/** Insert a standalone prescription for a customer with no cart items.
 *  Creates a zero-total sale and attaches the exam. Since migration 012 the
 *  invoice number comes from the DB counter like every other sale - the old
 *  `PRESC-<epoch>` namespace (which polluted Reports and broke the numeric
 *  invoice scan) is gone for new rows.
 *
 *  Migration 022: it now also says what it is. This is the ONLY caller that
 *  claims `kind: 'prescription'`, which keeps the row out of the report's
 *  `order_count` - "orders today" should not count work nobody paid for. It is
 *  NOT hidden from History or from the lab queue, because it genuinely is an
 *  order and a genuine job; it just isn't a billable one. The RPC re-derives the
 *  kind from the (empty) cart, so this is a claim rather than a stored truth. */
export function useAddStandalonePrescription() {
  const qc = useQueryClient()
  const create = useCreateSale()
  return useMutation({
    mutationFn: async ({
      customerId,
      exam,
      doctorName,
    }: {
      customerId: string
      exam: Omit<OrderExaminationInsert, 'sale_id'>
      doctorName?: string
    }): Promise<Sale> => {
      return create.mutateAsync({
        customerId,
        userId: null,
        items: [],
        examinations: [exam],
        totals: { total_amount: 0, discount: 0, net_amount: 0, amount_paid: 0 },
        doctorName: doctorName ?? '',
        kind: 'prescription',
      })
    },
    onSuccess: () => {
      void invalidateSales(qc)
      qc.invalidateQueries({ queryKey: KEY })
      qc.invalidateQueries({ queryKey: ['customer-orders'] })
      qc.invalidateQueries({ queryKey: ['past_examinations'] })
    },
  })
}
