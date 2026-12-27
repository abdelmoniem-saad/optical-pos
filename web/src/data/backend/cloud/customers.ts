import type { Backend } from '../types'
import { supabase } from '../../../lib/supabase'
import type { Customer } from '../../../lib/database.types'
import type { CustomerSearchHit } from '../../customers'
import { CustomerHasRelatedRecordsError } from '../../customerErrors'

async function countRelated(customerId: string) {
  const [salesRes, presRes] = await Promise.all([
    supabase
      .from('sales')
      .select('id', { count: 'exact', head: true })
      .eq('customer_id', customerId),
    supabase
      .from('prescriptions')
      .select('id', { count: 'exact', head: true })
      .eq('customer_id', customerId),
  ])
  return {
    orderCount: salesRes.count ?? 0,
    prescriptionCount: presRes.count ?? 0,
  }
}

export const customers: Backend['customers'] = {
  async list() {
    const { data, error } = await supabase
      .from('customers')
      .select('*')
      .order('name')
      .returns<Customer[]>()
    if (error) throw error
    return data ?? []
  },

  async get(id) {
    const { data, error } = await supabase
      .from('customers')
      .select('*')
      .eq('id', id)
      .maybeSingle<Customer>()
    if (error) throw error
    return data
  },

  async search(trimmed) {
    const { data, error } = await supabase
      .from('customers')
      .select('*')
      .ilike('name', `%${trimmed}%`)
      .limit(10)
      .returns<Customer[]>()
    if (error) throw error
    return data ?? []
  },

  async searchExtended(q) {
    const like = `%${q}%`
    const [custRes, docRes] = await Promise.all([
      supabase
        .from('customers')
        .select('*')
        .or(`name.ilike.${like},city.ilike.${like},phone.ilike.${like}`)
        .order('name')
        .limit(50)
        .returns<Customer[]>(),
      supabase
        .from('sales')
        .select('customer_id, doctor_name')
        .ilike('doctor_name', like)
        .limit(50)
        .returns<{ customer_id: string | null; doctor_name: string | null }[]>(),
    ])
    if (custRes.error) throw custRes.error
    if (docRes.error) throw docRes.error

    const byId = new Map<string, Customer>()
    for (const c of custRes.data ?? []) byId.set(c.id, c)

    const doctorsByCustomer = new Map<string, string[]>()
    const missing: string[] = []
    for (const s of docRes.data ?? []) {
      if (!s.customer_id || !s.doctor_name) continue
      const list = doctorsByCustomer.get(s.customer_id) ?? []
      if (!list.includes(s.doctor_name)) list.push(s.doctor_name)
      doctorsByCustomer.set(s.customer_id, list)
      if (!byId.has(s.customer_id)) missing.push(s.customer_id)
    }

    if (missing.length) {
      const { data: extra, error } = await supabase
        .from('customers')
        .select('*')
        .in('id', missing)
        .returns<Customer[]>()
      if (error) throw error
      for (const c of extra ?? []) byId.set(c.id, c)
    }

    const hits: CustomerSearchHit[] = [...byId.values()].map((c) => ({
      ...c,
      matchedDoctors: doctorsByCustomer.get(c.id) ?? [],
    }))
    hits.sort((a, b) => a.name.localeCompare(b.name))
    return hits
  },

  async page(pageParam, pageSize) {
    const offset = pageParam * pageSize
    const { data, error, count } = await supabase
      .from('customers')
      .select('*', { count: 'exact' })
      .order('name')
      .range(offset, offset + pageSize - 1)
      .returns<Customer[]>()
    if (error) throw error
    return { rows: data ?? [], count: count ?? 0 }
  },

  async add(input) {
    const { data, error } = await supabase
      .from('customers')
      .insert(input)
      .select()
      .single<Customer>()
    if (error) throw error
    return data
  },

  async update({ id, patch }) {
    const { error } = await supabase.from('customers').update(patch).eq('id', id).select('id').single()
    if (error) throw error
  },

  async remove(input) {
    const id = typeof input === 'string' ? input : input.id
    const { error } = await supabase.from('customers').delete().eq('id', id).select('id').single()
    if (error) {
      const code = (error as { code?: string }).code
      const msg = error.message?.toLowerCase() ?? ''
      const isFk =
        code === '23503' ||
        msg.includes('foreign key') ||
        msg.includes('violates')
      if (isFk) {
        const { orderCount, prescriptionCount } = await countRelated(id)
        throw new CustomerHasRelatedRecordsError(orderCount, prescriptionCount)
      }
      throw error
    }
  },
}
