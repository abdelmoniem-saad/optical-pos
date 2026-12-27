// Server only. Deploy with JWT verification after migration 034.
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { authorize, convertStaff } from './authz.ts'

const headers = {
  'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Cache-Control': 'no-store', 'Content-Type': 'application/json',
}
const response = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers })
const url = Deno.env.get('SUPABASE_URL')!
const auth = { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false }
const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth })

async function rpc(client: typeof admin, name: string, args = {}) {
  const { data, error } = await client.rpc(name, args)
  if (error) throw error
  return data
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { headers })
  const authorization = req.headers.get('Authorization')
  if (req.method !== 'POST' || !authorization) return response({ error: 'Sign in first' }, 401)
  try {
    const body = await req.json()
    const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { auth, global: { headers: { authorization } } })
    const [uid, store, access, platform, schema] = await Promise.all([
      rpc(caller, 'auth_uid'), rpc(caller, 'auth_store_id'), rpc(caller, 'my_permissions'),
      rpc(caller, 'is_platform_admin'), rpc(caller, 'schema_version'),
    ])
    const licensed = !!store && await rpc(caller, 'license_read_ok', { p_store: store })
    const args = authorize({ uid, store, owner: access?.is_owner, platform, schema, licensed }, body)
    // The preflight also detects a lost reply. Only the current, unfinished
    // attempt can rotate its own password. Never accept a login id from HTTP.
    let claim = await rpc(admin, '_register_claim', { ...args, p_uid: null })
    if (claim.error) return response(claim, 409)
    const password = Array.from(crypto.getRandomValues(new Uint8Array(32)), n => n.toString(16).padStart(2,'0')).join('')
    const users = admin.auth.admin
    const domain = Deno.env.get('AUTH_EMAIL_DOMAIN') ?? 'lensypos.local'
    const email = 'register.' + store + '.' + (body.expected + 1) + '.' + crypto.randomUUID().slice(0,8) + '@' + domain
    const account = claim.resume_uid
      ? await users.updateUserById(claim.resume_uid, { password })
      : await users.createUser({ email, password, email_confirm: true })
    const user = account.data.user
    if (account.error || !user?.email) throw new Error('Failed to provision login')
    if (!claim.resume_uid) {
      const result = await admin.rpc('_register_claim', { ...args, p_uid: user.id })
      if (result.error || result.data?.error) {
        // Never delete a login when a network timeout leaves commit uncertain.
        if (result.data?.error || (result.error && /^[0-9A-Z]{5}$/.test(result.error.code))) {
          await users.deleteUser(user.id)
        }
        if (result.data?.error) return response(result.data, 409)
        throw result.error
      }
      claim = result.data
    }
    const ban = async (id: string) => {
      if (id === uid || id === user.id) throw new Error('Protected identity')
      const { error } = await users.updateUserById(id, { ban_duration: '876000h' })
      if (error && error.status !== 404) throw error
    }
    if (claim.previous_uid) await ban(claim.previous_uid)
    const ids = await rpc(admin, '_register_convert_staff', { p_store: store })
    await convertStaff(ids, uid, ban, async converted => {
      await rpc(admin, '_register_mark_local', { p_store: store, p_ids: converted })
    })
    return response({ credential: { storeId: store, uid: user.id, epoch: claim.epoch, email: user.email, password },
      lastSeq: claim.last_seq, maxInvoice: claim.max_invoice, until: claim.snapshot_until })
  } catch (error) {
    const message = error instanceof Error ? error.message : String((error as { message?: string })?.message ?? '')
    if (message.includes('takeover requires')) return response({ error: 'force_required' }, 409)
    if (message.includes('retained history')) return response({ error: 'retention' }, 409)
    return response({ error: 'claim_failed' }, 403)
  }
})
