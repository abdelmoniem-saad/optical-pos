import type { Backend } from '../types'
import { supabase } from '../../../lib/supabase'
import type { Customer, OrderExamination, OrderExaminationInsert, Sale, SaleItem, SaleItemInsert, SalePayment } from '../../../lib/database.types'
import { clampPaymentLines, legacyMethodKey, methodSummary, type PaymentLine } from '../../../lib/payments'
import { isMissingPaymentLedger, replaceSalePayments } from './payments'
import { isMissingRpc, type RpcErrorLike } from '../../rpc'
import { removeOrderImage } from './storage'
import type { CartLine, CreateSaleInput } from '../../sales'

/** True when an RPC call failed because the function isn't installed yet
 *  (PostgREST returns PGRST202 / 42883 / "not found in schema cache"). Lets checkout
 *  fall back to client-side inserts until 002_create_sale_rpc.sql is run. */
function isMissingFunction(error: RpcErrorLike): boolean {
  return isMissingRpc('create_sale_order', error)
}

/** True when a sale insert or RPC fails due to unique constraint collision on
 *  invoice_no (the global key before migration 030, the per-store index after). */
export function isInvoiceNoConflict(
  error: { code?: string; message?: string; details?: string; hint?: string } | null | undefined,
): boolean {
  if (!error) return false
  const code = error.code ?? ''
  const msg = `${error.message ?? ''} ${error.details ?? ''} ${error.hint ?? ''}`
  return (
    code === '23505' ||
    /sales_(store_)?invoice_no_key/i.test(msg) ||
    (/duplicate key/i.test(msg) && /invoice_no/i.test(msg))
  )
}

function localDate(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** Next zero-padded invoice number by scanning the table client-side.
 *  @deprecated legacy fallback ONLY - used while migration 012 is unapplied.
 *  Prefer nextInvoiceNo() below: this scan invents a timestamp number on
 *  error instead of failing, which is exactly the defect 012 removes. */
export async function getNextInvoiceNo(): Promise<string> {
  try {
    const [{ data: byInv }, { data: byDate }] = await Promise.all([
      supabase
        .from('sales')
        .select('invoice_no')
        .order('invoice_no', { ascending: false })
        .limit(100)
        .returns<{ invoice_no: string }[]>(),
      supabase
        .from('sales')
        .select('invoice_no')
        .order('order_date', { ascending: false })
        .limit(100)
        .returns<{ invoice_no: string }[]>(),
    ])

    let maxNum = 0
    const seen = new Set<string>()
    for (const row of [...(byInv ?? []), ...(byDate ?? [])]) {
      if (row?.invoice_no) {
        const str = String(row.invoice_no).trim()
        seen.add(str)
        if (/^\d+$/.test(str)) {
          const val = Number.parseInt(str, 10)
          if (!Number.isNaN(val) && val > maxNum) {
            maxNum = val
          }
        }
      }
    }

    if (maxNum === 0) {
      const { count } = await supabase
        .from('sales')
        .select('id', { count: 'exact', head: true })
      maxNum = count ?? 0
    }

    let candidate = maxNum + 1
    for (let attempt = 0; attempt < 50; attempt++) {
      const candidateStr = String(candidate).padStart(6, '0')
      if (!seen.has(candidateStr)) {
        const { data: exists } = await supabase
          .from('sales')
          .select('id')
          .eq('invoice_no', candidateStr)
          .limit(1)
        if (!exists || exists.length === 0) {
          return candidateStr
        }
        seen.add(candidateStr)
      }
      candidate++
    }
    return String(candidate).padStart(6, '0')
  } catch (err) {
    // Previously this returned `Date.now() % 1000000` — a number shaped like a
    // real invoice, carrying a real sale, that had no relationship to the
    // store's sequence. A single dropped connection could mint one, and the
    // duplicate-invoice bug report would start there with nothing to trace it
    // to. Failing a checkout is recoverable; a wrong number in the ledger is
    // not, and the cashier has no way to tell which one they are looking at.
    // So this surfaces. The retry in createSaleOrder's invoice-conflict loop
    // still applies above: a collision is a normal race, not a failure.
    throw new Error(
      'Could not determine the next invoice number. Check the connection and try again.',
      { cause: err },
    )
  }
}

/**
 * Next invoice number from the atomic DB counter (migration 012). This is the
 * numbering path the app uses: the row-locked counter can never hand two
 * registers the same number and never invents a meaningless one. Falls back to
 * the legacy JS scan only while 012 is unapplied (same contract as checkout's
 * isMissingFunction); any other failure SURFACES instead of inventing a number.
 */
export async function nextInvoiceNo(): Promise<string> {
  const { data, error } = await supabase.rpc('next_invoice_no')
  if (error) {
    if (isMissingRpc('next_invoice_no', error)) {
      console.warn('next_invoice_no() missing (run 012_integrity.sql) - falling back to legacy JS numbering')
      return getNextInvoiceNo()
    }
    throw error
  }
  if (typeof data === 'string' && data) return data
  throw new Error('next_invoice_no() returned no number')
}

/** Cart lines as create_sale_order / update_sale_order take them, line
 *  discount and its reason included (migration 013). Only a 030 database prices
 *  a line discount correctly on the FIRST checkout (H3), which is why this ships
 *  with 030 and EXPECTED_SCHEMA_VERSION 30. */
export function toRpcItems(items: CartLine[]) {
  return items.map((i) => ({
    product_id: i.product_id,
    qty: i.qty,
    unit_price: i.unit_price,
    total_price: i.total_price,
    name: i.name,
    discount: i.discount ?? 0,
    discount_reason: i.discount_reason ?? null,
  }))
}

/**
 * Create a complete sale: header + line items + stock movements + examinations.
 *
 * Preferred path is the atomic `create_sale_order` RPC (migration 002, extended
 * by 011/012/013); the sequential client inserts below are the pre-002 fallback
 * for a database that has not applied it yet, and they are NOT atomic.
 *
 * `mutationKey: CHECKOUT_MUTATION_KEY` opts this mutation into offline replay
 * (see lib/offlineMutations.ts). It is safe because `input.idempotencyKey` is
 * stable per attempt, so a replay returns the original sale rather than writing
 * a second one.
 *
 * Module-level (not inline in the hook) so lib/queryClient.ts can register it
 * as the checkout key's default: a checkout queued offline is restored from
 * localStorage after a reload with no hook attached, and without a default
 * mutationFn the resumed sale failed with 'No mutationFn found' and was dropped.
 */
export async function createSaleMutationFn(input: CreateSaleInput): Promise<Sale> {
  let lastError: any = null
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      let invoiceNo = input.invoiceNo
      if (!invoiceNo || attempt > 0) {
        invoiceNo = await nextInvoiceNo()
      } else if (!invoiceNo.startsWith('PRESC-')) {
        const { data: existing } = await supabase
          .from('sales')
          .select('id')
          .eq('invoice_no', invoiceNo)
          .limit(1)
        if (existing && existing.length > 0) {
          invoiceNo = await nextInvoiceNo()
        }
      }

      // Payment lines (migration 011): use what the POS sent; callers that
      // don't know about splits get ONE synthesized line from amount_paid,
      // so the ledger always agrees with the header (the DB trigger
      // recomputes sales.amount_paid from the rows we're about to write).
      const fallbackLines: PaymentLine[] =
        input.payments ??
        (input.totals.amount_paid > 0
          ? [
              {
                method: legacyMethodKey(input.paymentMethod ?? 'cash'),
                amount: input.totals.amount_paid,
              },
            ]
          : [])
      const pay = clampPaymentLines(fallbackLines, input.totals.amount_paid)
      const paymentMethod = input.paymentMethod ?? methodSummary(pay)
      // The Finish-click time (absent = now, as before). A queued checkout
      // replayed tomorrow must still belong to the day the money was taken.
      const orderDate = input.orderDate ?? new Date().toISOString()
      const payLines = pay.map((p) => ({ ...p, paid_at: orderDate }))

      const salePayload = {
        invoice_no: invoiceNo,
        customer_id: input.customerId,
        user_id: input.userId ?? null,
        total_amount: input.totals.total_amount,
        discount: input.totals.discount,
        net_amount: input.totals.net_amount,
        amount_paid: input.totals.amount_paid,
        payment_method: paymentMethod,
        order_date: orderDate,
        delivery_date: input.deliveryDate ? input.deliveryDate : null,
        doctor_name: input.doctorName ?? '',
        lab_status: input.examinations?.length ? 'Not Started' : null,
        rx_image_path: input.rxImagePath ?? null,
        frame_image_path: input.frameImagePath ?? null,
        // Migration 022. Absent means 'sale', so an ordinary checkout sends
        // nothing and needs no change; only useAddStandalonePrescription
        // claims 'prescription', so "orders today" stops counting work that
        // nobody paid for. The RPC does not BELIEVE this - it re-derives the
        // kind from the cart and stores 'sale' unless there are no lines and
        // no payments, because create_sale_order's whole job is not trusting
        // the browser.
        kind: input.kind ?? 'sale',
      }
      // The line discount and its reason ride along (H5); the database turns
      // them into the header discount (price_cart, migration 030).
      const items = toRpcItems(input.items)
      const exams = input.examinations ?? []

      // Preferred path: atomic Postgres function (web/supabase/002_create_sale_rpc.sql).
      // p_payments only rides along when there ARE lines: an 002-only database
      // (011 not run yet) keeps its atomic 3-arg path, while a missing 4-arg
      // match surfaces through isMissingFunction and falls back below.
      const rpcArgs: Record<string, unknown> = {
        p_sale: salePayload,
        p_items: items,
        p_exams: exams,
      }
      if (pay.length) rpcArgs.p_payments = payLines
      // Idempotency (migration 012): the same key means "this checkout
      // already happened" - the RPC returns the existing sale instead of
      // writing a second one. Omitted on pre-012 databases (4-arg call).
      if (input.idempotencyKey) rpcArgs.p_idempotency_key = input.idempotencyKey
      try {
        const rpc = await supabase.rpc('create_sale_order', rpcArgs)
        if (!rpc.error && rpc.data) return rpc.data as Sale
        if (rpc.error) {
          if (isInvoiceNoConflict(rpc.error)) {
            lastError = rpc.error
            continue
          }
          if (!isMissingFunction(rpc.error)) throw rpc.error
        }
      } catch (err: any) {
        if (isInvoiceNoConflict(err)) {
          lastError = err
          continue
        }
        if (!isMissingFunction(err)) throw err
      }

      // Fallback (RPC not installed yet): non-atomic client-side inserts.
      // This is NOT atomic — a failure part-way through leaves a sale
      // header with no items, and the stock movement is applied by the
      // browser. It is kept only so a shop that has not yet run 002 can
      // still take money; removing it would mean refusing to sell. What
      // changed is that it can no longer happen quietly: the console
      // record survives a closed tab, and SchemaBanner tells the user the
      // actual cause. Once 002 is applied this branch is never reached.
      console.error(
        'create_sale_order() is not installed (run 002_create_sale_rpc.sql) - ' +
          'falling back to NON-ATOMIC client-side inserts. A partial failure can ' +
          'leave an incomplete sale.',
        { hasItems: items.length > 0, hasExams: exams.length > 0, hasPayments: pay.length > 0 },
      )
      // `kind` arrived in 022, and this branch exists precisely for a
      // database that has NOT run it. A 42703 here must not refuse the sale:
      // the fallback's job is to take the money, and a missing column is not
      // a reason to stop - the same reasoning the image_path retry below
      // already follows. Without this, a shop 21+ migrations behind would
      // find the fallback broken by a migration that has nothing to do with
      // checkout. Degradation is honest: without the column there is no
      // marker, which is exactly the pre-022 state.
      let { data: sale, error: saleErr } = await supabase
        .from('sales')
        .insert(salePayload)
        .select()
        .single<Sale>()
      if (saleErr && saleErr.code === '42703') {
        const { kind: _dropped, ...withoutKind } = salePayload
        const retry = await supabase
          .from('sales')
          .insert(withoutKind)
          .select()
          .single<Sale>()
        sale = retry.data
        saleErr = retry.error
      }
      if (saleErr) {
        if (isInvoiceNoConflict(saleErr)) {
          lastError = saleErr
          continue
        }
        throw saleErr
      }
      // `.single()` answering with neither a row nor an error is not a state
      // PostgREST should ever produce, but the retry above made `sale`
      // mutable and a mutable value is not narrowed by the throw above. Say
      // it out rather than asserting: an unexplained missing sale should
      // read as an error, not as a half-finished checkout.
      if (!sale) {
        throw new Error(
          'the sale insert returned no row and no error - the order was NOT saved',
        )
      }

      if (items.length) {
        // The pre-002 fallback writes the PRE-013 columns only: a database this
        // far behind has no sale_items.discount, and a 42703 must not refuse
        // the sale.
        const rows: SaleItemInsert[] = items.map(
          ({ discount: _d, discount_reason: _r, ...i }) => ({ ...i, sale_id: sale.id }),
        )
        const { error: itemsErr } = await supabase.from('sale_items').insert(rows)
        if (itemsErr) throw itemsErr

        const movements = items.map((i) => ({
          product_id: i.product_id,
          qty: -i.qty,
          type: 'sale',
          ref_no: sale.invoice_no,
          note: `POS Sale: ${sale.invoice_no}`,
          created_at: new Date().toISOString(),
        }))
        const { error: movErr } = await supabase.from('stock_movements').insert(movements)
        if (movErr) throw movErr
      }

      if (exams.length) {
        const exRows: OrderExaminationInsert[] = exams.map((e) => ({
          ...e,
          doctor_name: (e as any).doctor_name || input.doctorName || null,
          sale_id: sale.id,
        }))
        let { error: exErr } = await supabase.from('order_examinations').insert(exRows)
        // If image_path column does not exist in user's schema (42703 / undefined column), retry without image_path
        if (exErr && (exErr.code === '42703' || /image_path/i.test(exErr.message ?? ''))) {
          const stripped = exRows.map(({ image_path: _unused, ...rest }: any) => rest)
          const retry = await supabase.from('order_examinations').insert(stripped)
          exErr = retry.error
        }
        if (exErr) throw exErr
      }

      // Payment lines (migration 011). Legacy databases without the ledger
      // keep the header amount_paid only; running 011 later backfills rows.
      if (pay.length) {
        const payRows = payLines.map((p) => ({
          sale_id: sale.id,
          amount: p.amount,
          method: p.method,
          paid_at: p.paid_at,
        }))
        const { error: payErr } = await supabase.from('sale_payments').insert(payRows)
        if (payErr && !isMissingPaymentLedger(payErr)) throw payErr
      }

      return sale
    } catch (err: any) {
      if (isInvoiceNoConflict(err) && attempt < 2) {
        lastError = err
        continue
      }
      throw err
    }
  }
  throw lastError
}

/** PostgREST can return lab dwell times as numbers or numeric strings. */
function num(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value ?? 0)
  return Number.isFinite(parsed) ? parsed : 0
}

export const sales: Backend['sales'] = {
  async today() {
    const { data, error } = await supabase
      .from('sales')
      .select('id, invoice_no')
      .gte('order_date', localDate())
      .order('order_date', { ascending: true })
      .order('invoice_no', { ascending: true })
      .returns<Pick<Sale, 'id' | 'invoice_no'>[]>()
    if (error) throw error
    return data ?? []
  },

  async summary() {
    const columns =
      'id, invoice_no, customer_id, total_amount, discount, net_amount, amount_paid, order_date, delivery_date, lab_status, voided_at, void_reason'
    const { data, error } = await supabase
      .from('sales')
      .select(columns)
      .order('order_date', { ascending: false })
      .returns<Sale[]>()
    if (error) throw error
    const rows = data ?? []
    return { sales: rows.filter((s) => !s.voided_at), voided: rows.filter((s) => !!s.voided_at) }
  },

  async page(range, t, saleId, cursor, pageSize) {
    // Both user_id (cashier) and voided_by (who cancelled it) now point
    // at users. An unqualified embed fails with PGRST201 after migration 032.
    let q = supabase
      .from('sales')
      .select(
        'id, invoice_no, customer_id, user_id, total_amount, discount, net_amount, amount_paid, payment_method, order_date, delivery_date, doctor_name, lab_status, rx_image_path, frame_image_path, voided_at, void_reason, users!user_id(full_name, username), customers(name)',
        { count: 'exact' },
      )
      .order('order_date', { ascending: false })
      // Deterministic tiebreak, so "page 2" is the same page 2 on every fetch.
      .order('id', { ascending: false })

    if (saleId) q = q.eq('id', saleId)
    else if (range === 'today') q = q.gte('order_date', `${localDate()}T00:00:00`)
    else if (range === 'month') q = q.gte('order_date', `${localDate().slice(0, 8)}01T00:00:00`)

    if (cursor) {
      // Strictly "after the cursor, in this sort order": older order_date, or the
      // same order_date with a smaller id. One `or` group, because PostgREST
      // cannot AND a bare filter with an or-group.
      q = q.or(
        `order_date.lt.${cursor.order_date},and(order_date.eq.${cursor.order_date},id.lt.${cursor.id})`,
      )
    }

    if (t && !saleId) {
      const { data: custs } = await supabase
        .from('customers')
        .select('id')
        .ilike('name', `%${t}%`)
        .limit(50)
      const ids = (custs ?? []).map((c) => c.id)
      const parts = [`invoice_no.ilike.%${t}%`]
      if (ids.length) parts.push(`customer_id.in.(${ids.join(',')})`)
      // A second or-group ANDs with the cursor group rather than replacing it,
      // which is why the cursor is expressed as a group above.
      q = q.or(parts.join(','))
    }

    // limit(), not range(): a cursor has a start, not an end.
    q = q.limit(pageSize)
    const { data, error, count } = await q.returns<Sale[]>()
    if (error) throw error
    return { rows: data ?? [], count: count ?? 0 }
  },

  async labPage(status, saleId, pageParam, pageSize) {
    const offset = pageParam * pageSize
    let q = supabase
      .from('sales')
      .select(
        'id, invoice_no, customer_id, total_amount, net_amount, amount_paid, order_date, delivery_date, lab_status, customers(name)',
        { count: 'exact' },
      )
      .not('lab_status', 'is', null)
      .is('voided_at', null)
      .order('order_date', { ascending: false })
      .range(offset, offset + pageSize - 1)
    if (saleId) q = q.eq('id', saleId)
    if (status === 'Pending') q = q.in('lab_status', ['Not Started','In Lab','In Progress'])
    else if (status !== 'All') q = q.eq('lab_status', status)
    const { data, error, count } = await q.returns<Sale[]>()
    if (error) throw error
    return { rows: data ?? [], count: count ?? 0 }
  },

  async customerOrders(customerId) {
    const { data, error } = await supabase
      .from('sales')
      .select('*, sale_items(*), order_examinations(*)')
      .eq('customer_id', customerId)
      .order('order_date', { ascending: false })
      .returns<Sale[]>()
    if (error) throw error
    return data ?? []
  },

  async recheckout({
    saleId,
    invoiceNo,
    previousHadExams,
    items,
    examinations,
    totals,
    doctorName,
    deliveryDate,
    paymentMethod,
    payments,
    rxImagePath,
    frameImagePath,
    expectedAmountPaid,
    expectedTenders,
  }) {
    // Payment lines (migration 011): explicit split from the POS, or one
    // synthesized line so a caller that doesn't know about the ledger still
    // ends up with header == SUM(ledger) after the replace below.
    const fallbackLines: PaymentLine[] =
      payments ??
      (totals.amount_paid > 0
        ? [
            {
              method: legacyMethodKey(paymentMethod ?? 'cash'),
              amount: totals.amount_paid,
            },
          ]
        : [])
    const pay = clampPaymentLines(fallbackLines, totals.amount_paid)
    const exams = examinations ?? []

    // net_amount is the ONE money input the server keeps - it recomputes
    // total/discount from the catalog. amount_paid is derived from `pay`.
    const salePayload = {
      customer_id: null,
      doctor_name: doctorName ?? '',
      delivery_date: deliveryDate ? deliveryDate : null,
      payment_method: paymentMethod ?? methodSummary(pay),
      net_amount: totals.net_amount,
      amount_paid: totals.amount_paid,
      lab_status: exams.length ? 'Not Started' : null,
      rx_image_path: rxImagePath ?? null,
      frame_image_path: frameImagePath ?? null,
      // Ignored by a pre-030 database (jsonb_populate_record drops unknown keys).
      ...(expectedAmountPaid !== undefined ? { expected_amount_paid: expectedAmountPaid } : {}),
      ...(expectedTenders ? { expected_tenders: expectedTenders.map(({ method, amount }) => ({ method, amount })) } : {}),
    }
    const linePayload = toRpcItems(items)

    const rpc = await supabase.rpc('update_sale_order', {
      p_sale_id: saleId,
      p_sale: salePayload,
      p_items: linePayload,
      p_exams: exams,
      p_payments: pay,
    })
    if (!rpc.error && rpc.data) return rpc.data as Sale
    if (rpc.error && !isMissingRpc('update_sale_order', rpc.error)) throw rpc.error

    // ---- pre-013 fallback: the old, non-atomic client-side replace ----
    // lab_status only changes when the exam set appears/vanishes; an
    // in-progress lab status must never be reset by a re-checkout.
    const headerPatch: Partial<Sale> = {
      total_amount: totals.total_amount,
      discount: totals.discount,
      net_amount: totals.net_amount,
      amount_paid: totals.amount_paid,
      payment_method: paymentMethod ?? methodSummary(pay),
      delivery_date: deliveryDate ? deliveryDate : null,
      doctor_name: doctorName ?? '',
      rx_image_path: rxImagePath ?? null,
      frame_image_path: frameImagePath ?? null,
    }
    if (exams.length) headerPatch.lab_status = 'Not Started'
    else if (previousHadExams) headerPatch.lab_status = null

    const { data: sale, error: hdrErr } = await supabase
      .from('sales')
      .update(headerPatch)
      .eq('id', saleId)
      .select()
      .single<Sale>()
    if (hdrErr) throw hdrErr

    const { error: delItemsErr } = await supabase
      .from('sale_items')
      .delete()
      .eq('sale_id', saleId)
    if (delItemsErr) throw delItemsErr
    if (items.length) {
      const rows: SaleItemInsert[] = items.map((i) => ({ ...i, sale_id: saleId }))
      const { error: itemsErr } = await supabase.from('sale_items').insert(rows)
      if (itemsErr) throw itemsErr
    }

    const { error: delExErr } = await supabase
      .from('order_examinations')
      .delete()
      .eq('sale_id', saleId)
    if (delExErr) throw delExErr
    if (exams.length) {
      const exRows: OrderExaminationInsert[] = exams.map((e) => ({
        ...e,
        doctor_name: (e as any).doctor_name || doctorName || null,
        sale_id: saleId,
      }))
      let { error: exErr } = await supabase.from('order_examinations').insert(exRows)
      if (exErr && (exErr.code === '42703' || /image_path/i.test(exErr.message ?? ''))) {
        const stripped = exRows.map(({ image_path: _unused, ...rest }: any) => rest)
        const retry = await supabase.from('order_examinations').insert(stripped)
        exErr = retry.error
      }
      if (exErr) throw exErr
    }

    // Stock movements carry no sale_id column - ref_no holds the invoice
    // number and type='sale'.
    const { error: delMovErr } = await supabase
      .from('stock_movements')
      .delete()
      .eq('type', 'sale')
      .eq('ref_no', invoiceNo)
    if (delMovErr) throw delMovErr
    if (items.length) {
      const movements = items.map((i) => ({
        product_id: i.product_id,
        qty: -i.qty,
        type: 'sale',
        ref_no: invoiceNo,
        note: `POS Sale: ${invoiceNo}`,
        created_at: new Date().toISOString(),
      }))
      const { error: movErr } = await supabase.from('stock_movements').insert(movements)
      if (movErr) throw movErr
    }

    // The sale_payments_sync trigger recomputes amount_paid from the rows.
    await replaceSalePayments(
      saleId,
      pay.map((p) => ({ sale_id: saleId, amount: p.amount, method: p.method })),
    )

    return sale
  },

  async setLabStatus({ id, status }) {
    const { error } = await supabase.rpc('set_lab_status', { p_sale: id, p_status: status })
    if (error) throw error
  },

  async setImage({ saleId, slot, path }) {
    const patch =
      slot === 'rx' ? { rx_image_path: path } : { frame_image_path: path }
    const { error } = await supabase.from('sales').update(patch).eq('id', saleId)
    if (error) throw error
  },

  async labQueue(status) {
    const { data, error } = await supabase.rpc('lab_queue', { p_status: status })
    // A database without 019 has no such function. Surfaced as an error so the
    // screen can keep working from the plain sales list rather than claiming
    // no job is waiting.
    if (isMissingRpc('lab_queue', error)) throw new Error('Lab timings need migration 019_lab_dwell.sql.')
    if (error) throw error
    const rows = (data as Record<string, unknown>[] | null) ?? []
    return rows.map((r) => ({
      sale_id: String(r.sale_id ?? ''),
      invoice_no: String(r.invoice_no ?? ''),
      lab_status: String(r.lab_status ?? ''),
      order_date: (r.order_date as string | null) ?? null,
      status_since: (r.status_since as string | null) ?? null,
      hours_in_status: num(r.hours_in_status),
      hours_total: num(r.hours_total),
      customer_name: String(r.customer_name ?? ''),
    }))
  },

  async update({ id, patch }) {
    // Strip embedded relations so PostgREST doesn't try to write them, and
    // strip the ledger-owned money columns.
    const {
      sale_items: _si,
      order_examinations: _oe,
      users: _u,
      customers: _c,
      id: _id,
      total_amount: _t,
      discount: _d,
      net_amount: _n,
      amount_paid: _a,
      ...clean
    } = patch as Partial<Sale> & {
      sale_items?: unknown
      order_examinations?: unknown
      users?: unknown
      customers?: unknown
    }
    void _si
    void _oe
    void _u
    void _c
    void _id
    void _t
    void _d
    void _n
    void _a
    const { error } = await supabase.from('sales').update(clean).eq('id', id).select('id').single()
    if (error) throw error
  },

  async voidSale({ id, reason, restock }) {
    const { data, error } = await supabase.rpc('void_sale', {
      p_sale_id: id,
      p_reason: reason,
      p_restock: restock,
    })
    if (error) throw error
    const voided = data as Sale
    // A voided invoice's photos are dead weight in the bucket. The DB cannot
    // reach the storage API, so this is the client's job - and it is best
    // effort: a failed delete must never turn a successful void into an error.
    for (const path of [voided?.rx_image_path, voided?.frame_image_path]) {
      if (path) void removeOrderImage(path).catch(() => {})
    }
    return voided
  },

  create: createSaleMutationFn,

  async reserveInvoice(_userId, previous) {
    if (previous) {
      try {
        const { data } = await supabase.from('sales').select('id').eq('invoice_no', previous).limit(1)
        if (!data?.length) return previous
      } catch {
        // Keep the draft number if the check fails. Checkout also checks uniqueness.
        return previous
      }
    }
    return nextInvoiceNo()
  },

  async load(saleId) {
    const { data: sale, error } = await supabase
      .from('sales')
      .select('*')
      .eq('id', saleId)
      .single<Sale>()
    if (error) throw error

    const [
      { data: itemRows, error: itemsErr },
      { data: examRows },
      { data: payRows, error: payErr },
    ] = await Promise.all([
      supabase.from('sale_items').select('*').eq('sale_id', saleId).returns<SaleItem[]>(),
      supabase.from('order_examinations').select('*').eq('sale_id', saleId).returns<OrderExamination[]>(),
      supabase.from('sale_payments').select('method, amount').eq('sale_id', saleId).returns<Pick<SalePayment, 'method' | 'amount'>[]>(),
    ])
    if (itemsErr) throw itemsErr
    // The tenders are the re-checkout's DESIRED state (030), so a ledger we
    // could not read must not be guessed at (a pre-011 database has no
    // table and falls back below).
    if (payErr && !isMissingPaymentLedger(payErr)) throw payErr

    let cust: Customer | null = null
    if (sale.customer_id) {
      const { data } = await supabase
        .from('customers')
        .select('*')
        .eq('id', sale.customer_id)
        .maybeSingle<Customer>()
      cust = data
    }
    let productCat: string | null = null
    const firstPid = itemRows?.[0]?.product_id
    if (firstPid) {
      const { data: p } = await supabase
        .from('inventory')
        .select('category')
        .eq('id', firstPid)
        .maybeSingle()
      productCat = p?.category ?? null
    }
    return { sale, cust, productCat, itemRows: itemRows ?? [], examRows: examRows ?? [], payRows: payRows ?? [] }
  },
}
