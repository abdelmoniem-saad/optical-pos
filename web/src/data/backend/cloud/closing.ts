import type { Backend } from '../types'
import { supabase } from '../../../lib/supabase'
import { callReportRow } from './reports'
import { isMissingRpc, type RpcErrorLike } from '../../rpc'
import type { ShiftClose } from '../../zreport'

const num = (v: unknown): number => {
  const x = typeof v === 'string' ? Number(v) : typeof v === 'number' ? v : NaN
  return Number.isFinite(x) ? x : 0
}

const int = (v: unknown): number => Math.trunc(num(v))

/** Postgres jsonb arrives as an object; anything else means "no tenders", which
 *  is a real state (a day with no money) rather than an error. */
function tenderMap(v: unknown): Record<string, number> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
  const out: Record<string, number> = {}
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) out[k] = num(val)
  return out
}

function mapClose(row: Record<string, unknown>): ShiftClose {
  return {
    id: String(row.id ?? ''),
    closedAt: (row.closed_at as string) ?? null,
    fromAt: String(row.from_at ?? ''),
    toAt: String(row.to_at ?? ''),
    countedCash: num(row.counted_cash),
    expectedCash: num(row.expected_cash),
    expectedByTender: tenderMap(row.expected_by_tender),
    expectedTotal: num(row.expected_total),
    variance: num(row.variance),
    orderCount: int(row.order_count),
    prescriptionCount: int(row.prescription_count),
    voidCount: int(row.void_count),
    refundTotal: num(row.refund_total),
    labDelivered: int(row.lab_delivered),
    note: (row.note as string) ?? null,
  }
}

export const closing: Backend['closing'] = {
  async report(b) {
    if (!b) return { status: 'no-bounds' }
    try {
      // Single-row `returns table` - PostgREST wraps it in an array, which is
      // why this goes through callReportRow and not callReport.
      const row = await callReportRow<Record<string, unknown>>('z_report', () =>
        supabase.rpc('z_report', { p_from: b.from, p_to: b.to }),
      )
      if (!row) {
        // callReportRow swallows a MISSING function (it returns null) and
        // throws on a real error, so null here means "not installed".
        return { status: 'missing' }
      }
      return {
        status: 'ready',
        bounds: b,
        report: {
          expectedCash: num(row.expected_cash),
          expectedByTender: tenderMap(row.expected_by_tender),
          expectedTotal: num(row.expected_total),
          orderCount: int(row.order_count),
          prescriptionCount: int(row.prescription_count),
          voidCount: int(row.void_count),
          refundTotal: num(row.refund_total),
          labDelivered: int(row.lab_delivered),
        },
      }
    } catch (err) {
      if (isMissingRpc('z_report', err as RpcErrorLike)) return { status: 'missing' }
      return { status: 'error', message: (err as Error)?.message ?? 'unknown error' }
    }
  },

  async list(limit) {
    const { data, error } = await supabase
      .from('shift_closes')
      .select('*')
      .order('closed_at', { ascending: false })
      .limit(limit)
    if (error) throw error
    return ((data ?? []) as Record<string, unknown>[]).map(mapClose)
  },

  async close(input) {
    // `returns public.shift_closes` is a COMPOSITE, so this arrives as ONE
    // object rather than an array - the opposite of z_report above.
    const { data, error } = await supabase.rpc('close_shift', {
      p_from: input.from,
      p_to: input.to,
      p_counted_cash: input.countedCash,
      p_note: input.note ?? null,
    })
    if (error) throw error
    if (!data) throw new Error('the close returned no row - nothing was recorded')
    return mapClose(data as Record<string, unknown>)
  },
}
