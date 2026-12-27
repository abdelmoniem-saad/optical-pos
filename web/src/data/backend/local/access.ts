import type { Backend } from '../types'
import { ALL_CODES, isBypassRoleName } from '../../permissionModel'
import { atomic } from '../../../lib/register/db'
import { commit } from '../../../lib/register/commit'
import { newCredential } from '../../../lib/register/pins'
import { readAccess } from '../../../lib/register/rules/perms'
import { evaluateLicense } from '../../../lib/register/rules/license'
import { id, type Local } from './session'

export async function staffRows({ db }: Local) {
  const store = await db.get('meta', 'store')
  const roles = new Map((await db.getAll('roles')).filter(r => r.store_id === store?.id).map(r => [r.id, r]))
  return (await db.getAll('users')).filter(u => store && u.store_id === store.id)
    .map(({ id, username, full_name, role_id, store_id, is_active, protected: protectedUser }) =>
      ({ id, username, full_name, role_id, store_id, is_active, protected: protectedUser, roles: roles.get(role_id) ?? null }))
    .sort((a, b) => a.username.localeCompare(b.username))
}

export function access(local: Local) {
  const { db, session, write } = local
  const unavailable = async () => { throw new Error('Owner phone only') }
  const codes = async () => new Map((await db.getAll('permissions')).map(r => [r.id, r.code]))
  return {
    auth: local.auth,
    schema: { async version() { return (await db.get('meta', 'register'))?.schemaVersion ?? null } },
    register: { async status() { return null }, flags: unavailable, revoke: unavailable, deactivateStaff: unavailable },
    licensing: {
      async current() {
        const [license, clock, store] = await Promise.all(['license', 'clock', 'store'].map(k => db.get('meta', k)))
        return { state: evaluateLicense(license, clock).state, plan: license?.plan ?? null,
          starts_at: license?.starts_at, expires_at: license?.expires_at ?? null, store_name: store?.name ?? null }
      },
      async storeId() { return (await db.get('meta', 'store'))?.id ?? null },
      async isPlatformAdmin() { return false },
    },
    permissions: {
      async current() {
        const { actor } = session()
        return atomic(db, ['meta', 'users', 'roles', 'role_permissions', 'user_permissions', 'permissions'], async tx => {
          const store = await tx.objectStore('meta').get('store')
          const a = await readAccess(tx, store.id, actor)
          const sync = await tx.objectStore('meta').get('sync')
          const status = evaluateLicense(await tx.objectStore('meta').get('license'), await tx.objectStore('meta').get('clock'))
          const writable = status.state === 'active' && (sync?.state ?? sync) !== 'stranded'
          return { active: a.active, assigned: !!a.roleId, is_admin: a.admin && writable, is_owner: store.owner_uid === actor,
            read_only: false, codes: ALL_CODES.filter(code => a.can(code) && (writable || (code.endsWith('.view') && code !== 'pos.view'))) }
        })
      },
      async roleGrants(roleId) {
        const names = await codes()
        return (await db.getAllFromIndex('role_permissions', 'role_id', roleId)).map(row => names.get(row.permission_id))
      },
      async userOverrides(userId) {
        const names = await codes()
        return Object.fromEntries((await db.getAllFromIndex('user_permissions', 'user_id', userId))
          .map(row => [names.get(row.permission_id), row.allow]))
      },
      async toggleRoleGrant({ roleId, permCode, granted }) {
        await write('role.set_permission', { id: id(), role_id: roleId, code: permCode, granted })
      },
      async setUserOverride({ userId, permCode, allow }) {
        await write('user.set_permission', { id: id(), user_id: userId, code: permCode, allow })
      },
    },
    staff: {
      list: () => staffRows(local),
      async get(uid) { return (await staffRows(local)).find(row => row.id === uid) ?? null },
      async resolveStaffUserId() { return session().actor },
      async create({ username, full_name, role_id, password }) {
        const actor = session()
        const uid = id()
        if (!role_id) throw new Error('Choose a position')
        const credential = await newCredential(uid, password, false)
        await commit(db, actor, 'staff.create', { id: uid, username, full_name, role_id, is_active: true }, async tx => {
          const role = await tx.objectStore('roles').get(role_id)
          const store = await tx.objectStore('meta').get('store')
          if (isBypassRoleName(role.name) && (actor.actor !== store.owner_uid || password.length < 6)) {
            throw new Error('Only the owner can create an admin with a PIN of at least 6 digits')
          }
          await tx.objectStore('credentials').add(credential)
        })
      },
      async createRole(name) { return (await write('role.create', { id: id(), name })).op.p.id },
      async setAccess({ id, role_id, is_active }) {
        await write('staff.set_access', { user_id: id, role_id, active: is_active })
      },
    },
  } satisfies Pick<Backend, 'auth' | 'register' | 'schema' | 'licensing' | 'permissions' | 'staff'>
}
