import { isBypassRoleName } from '../../data/permissionModel'
import { atomic, requireRow, type RegisterDB, type Tx } from './db'
import { commit } from './commit'
import type { Session } from './ops'
import { readAccess } from './rules/perms'

const iterations = 600_000

type Credential = {
  userId: string
  salt: Uint8Array<ArrayBuffer>
  hash: Uint8Array
  iterations: number
  failures: number
  until: number
  revision: string
}

export function checkPin(pin: string, privileged: boolean) {
  const min = privileged ? 6 : 4
  if (!/^\d+$/.test(pin) || pin.length < min || pin.length > 32) {
    throw new Error('Use ' + min + ' to 32 digits')
  }
  if (/^(\d+)\1+$/.test(pin) || ['01234567890123456789', '98765432109876543210'].some(run => run.includes(pin))) {
    throw new Error('Avoid repeated digits and sequences')
  }
}

async function derive(pin: string, salt: Credential['salt'], count: number) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({
    name: 'PBKDF2', hash: 'SHA-256', iterations: count, salt,
  }, key, 256))
}

// Called by setup after owner verification, and by the authenticated PIN flows.
export async function newCredential(userId: string, pin: string, privileged: boolean): Promise<Credential> {
  checkPin(pin, privileged)
  const salt = crypto.getRandomValues(new Uint8Array(16))
  return { userId, salt, hash: await derive(pin, salt, iterations), iterations,
    failures: 0, until: 0, revision: crypto.randomUUID() }
}

export function lockSeconds(failures: number) {
  return failures < 5 ? 0 : Math.min(1800, 60 * 2 ** (failures - 5))
}

class Changed extends Error {
  constructor() { super('PIN changed. Try again.') }
}

async function unchanged(tx: Tx, expected: Credential) {
  const current = await tx.objectStore('credentials').get(expected.userId)
  if (!current || current.revision !== expected.revision) throw new Changed()
}

// Derive outside IDB. A competing attempt must re-read the failure count or
// lock before it can write, even when two windows submit at the same time.
export async function verifyPin(db: RegisterDB, userId: string, pin: string): Promise<Credential> {
  for (;;) {
    const row: Credential | undefined = await db.get('credentials', userId)
    if (!row) throw new Error('Ask the owner to set your PIN')
    if (row.until > Date.now()) throw new Error('PIN locked. Try again in ' + Math.ceil((row.until - Date.now()) / 1000) + ' s')
    const hash = await derive(pin, row.salt, row.iterations)
    let diff = hash.length ^ row.hash.length
    for (let i = 0; i < hash.length; i++) diff |= hash[i] ^ row.hash[i]
    const failures = diff ? row.failures + 1 : 0
    const seconds = lockSeconds(failures)
    const next = !diff && row.iterations < iterations
      ? await newCredential(userId, pin, false)
      : { ...row, failures, until: seconds ? Date.now() + seconds * 1000 : 0, revision: crypto.randomUUID() }
    const write = async (tx: Tx) => {
      await unchanged(tx, row)
      await tx.objectStore('credentials').put(next)
    }
    try {
      if (seconds) {
        await commit(db, { actor: userId, sid: null }, 'auth.lockout',
          { user_id: userId, failures, until: new Date(next.until).toISOString() }, write)
      } else await atomic(db, ['credentials'], write)
    } catch (e) {
      if (e instanceof Changed) continue
      throw e
    }
    if (seconds) throw new Error('PIN locked. Try again in ' + seconds + ' s')
    if (diff) throw new Error('Incorrect PIN')
    return next
  }
}

export async function startSession(db: RegisterDB, actor: string, pin: string) {
  const record = await verifyPin(db, actor, pin)
  const sid = crypto.randomUUID()
  await commit(db, { actor, sid }, 'session.start', { user_id: actor, sid }, async tx => {
    await unchanged(tx, record)
    const store = await tx.objectStore('meta').get('store')
    const access = await readAccess(tx, store.id, actor)
    if ((access.admin || actor === store.owner_uid) && pin.length < 6) throw new Error('Administrator PIN reset required')
  })
  return { actor, sid, managed: true }
}

export async function authorizePin(tx: Tx, session: Session, id: string, pin: string, verifiedOwner: boolean) {
  const store = await tx.objectStore('meta').get('store')
  const user = await requireRow(tx, 'users', id)
  const actor = await readAccess(tx, store.id, session.actor)
  if (user.store_id !== store.id || !actor.active) throw new Error('Access denied')
  const role = user.role_id && await requireRow(tx, 'roles', user.role_id)
  const admin = isBypassRoleName(role?.name)
  const owner = id === store.owner_uid
  checkPin(pin, owner || admin)
  if (owner) {
    if (session.actor !== id || !verifiedOwner) throw new Error('Owner sign-in required')
  } else if (session.actor !== id && (admin ? session.actor !== store.owner_uid : !actor.can('staff.edit'))) {
    throw new Error('Cannot reset this PIN')
  }
}

export async function changePin(db: RegisterDB, session: Session, userId: string, pin: string,
  current: string, reauth: (id: string, password: string) => Promise<void>) {
  const owner = (await db.get('meta', 'store')).owner_uid
  const self = userId === session.actor
  const online = self && userId === owner
  if (online) await reauth(userId, current)
  const verified = self && !online ? await verifyPin(db, userId, current) : null
  const credential = await newCredential(userId, pin, userId === owner)
  await commit(db, session, 'credential.set', {
    user_id: userId, by: session.actor, kind: self ? 'change' : 'reset',
  }, async tx => {
    await authorizePin(tx, session, userId, pin, online)
    if (verified) await unchanged(tx, verified)
    await tx.objectStore('credentials').put(credential)
  })
}
