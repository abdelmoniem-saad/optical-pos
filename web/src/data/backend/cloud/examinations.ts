import type { Backend } from '../types'
import { supabase } from '../../../lib/supabase'
import type { OrderExamination, Sale } from '../../../lib/database.types'
import type { PastExam } from '../../examinations'

export const examinations: Backend['examinations'] = {
  async list(saleId) {
    const { data, error } = await supabase
      .from('order_examinations')
      .select('*')
      .eq('sale_id', saleId)
      .returns<OrderExamination[]>()
    if (error) throw error
    return data ?? []
  },

  async replace(saleId, exams) {
    const { error } = await supabase.rpc('replace_order_examinations', { p_sale: saleId, p_exams: exams })
    if (error) throw error
  },

  async past(customerId) {
    const { data: sales, error: sErr } = await supabase
      .from('sales')
      .select('id, order_date, invoice_no, doctor_name')
      .eq('customer_id', customerId)
      .order('order_date', { ascending: false })
      .limit(20)
      .returns<Pick<Sale, 'id' | 'order_date' | 'invoice_no' | 'doctor_name'>[]>()
    if (sErr) throw sErr
    if (!sales?.length) return []

    const saleMap = new Map(sales.map((s) => [s.id, s]))
    const { data: exams, error: eErr } = await supabase
      .from('order_examinations')
      .select('*')
      .in(
        'sale_id',
        sales.map((s) => s.id),
      )
      .returns<OrderExamination[]>()
    if (eErr) throw eErr

    return (exams ?? [])
      .map((e): PastExam => ({ ...e, sale: saleMap.get(e.sale_id) ?? {} }))
      .sort((a, b) =>
        String(b.sale.order_date ?? '').localeCompare(String(a.sale.order_date ?? '')),
      )
      .slice(0, 10)
  },
}
