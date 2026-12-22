import { ALL_CODES, isBypassRoleName, resolveCan } from '../../../data/permissionModel'
import { requireRow, type Context, type Tx } from '../db'
import type { Operation } from '../ops'

export interface Access {
  admin: boolean
  active: boolean
  roleId: string | null
  can: (code: string) => boolean
}

export async function readAccess(tx: Tx, storeId: string, userId: string): Promise<Access> {
  const user = await tx.objectStore('users').get(userId)
  const role = user?.role_id ? await tx.objectStore('roles').get(user.role_id) : null
  const active = user?.is_active === true && user.store_id === storeId && role?.store_id === storeId
  if (!active) return { active: false, admin: false, roleId: null, can: () => false }
  const admin = isBypassRoleName(role.name)
  const granted = new Set<string>()
  const overrides: Record<string, boolean> = {}
  if (!admin) {
    const [codes, grants, exceptions] = await Promise.all([
      tx.objectStore('permissions').getAll(),
      tx.objectStore('role_permissions').index('role_id').getAll(role.id),
      tx.objectStore('user_permissions').index('user_id').getAll(userId),
    ])
    const byId = new Map(codes.map(p => [p.id, p.code]))
    for (const row of grants) granted.add(byId.get(row.permission_id))
    for (const row of exceptions) overrides[byId.get(row.permission_id)] = row.allow === true
  }
  return { active, admin, roleId: role.id, can: code =>
    admin ? ALL_CODES.includes(code) : resolveCan(granted, overrides, code) }
}

export function requireAccess(access: Access, ...codes: string[]) {
  if (!codes.some(code => access.can(code))) throw new Error('Requires ' + codes.join(' or '))
}

function checkTarget(ctx: Context, target: { id: string; protected?: boolean; store_id: string }) {
  if (target.id === ctx.actor) throw new Error('Cannot change own access')
  if (target.protected || target.id === ctx.store.owner_uid || target.store_id !== ctx.store.id) {
    throw new Error('Protected staff account')
  }
}

async function checkRole(ctx: Context, roleId: string | null, access: Access) {
  if (!roleId) return
  const role = await requireRow(ctx.tx, 'roles', roleId)
  if (role.store_id !== ctx.store.id || (isBypassRoleName(role.name) && !access.admin)) {
    throw new Error('Cannot assign administrator access')
  }
}

async function checkSeats(ctx: Context) {
  const max = ctx.license?.max_staff
  if (max == null) return
  const users = await ctx.tx.objectStore('users').getAll()
  if (users.filter(u => u.store_id === ctx.store.id && u.is_active).length >= max) throw new Error('Staff limit reached')
}

type StaffKind = 'staff.create' | 'staff.set_access' | 'staff.update_profile' | 'role.create' |
  'role.set_permission' | 'user.set_permission'

type StaffRequest = { [K in StaffKind]: Pick<Operation<K>, 'k' | 'p' | 'sid'> }[StaffKind]

export async function validateStaff(ctx: Context, access: Access, op: StaffRequest) {
  const { tx } = ctx
  const command = op.k === 'staff.set_access' && op.p.via_command
  if (!command) requireAccess(access, op.k === 'staff.create' ? 'staff.create' : 'staff.edit')
  switch (op.k) {
    case 'staff.create': {
      const p = op.p
      const key = p.username.trim().toLowerCase()
      const users = await tx.objectStore('users').getAll()
      if (users.some(u => u.id === p.id || (u.store_id === ctx.store.id && u.username.trim().toLowerCase() === key))) {
        throw new Error('Duplicate staff username or id')
      }
      if (!/^[^@\s]{2,32}$/u.test(p.username) || ['superadmin', 'register'].includes(key)) {
        throw new Error('Invalid staff username')
      }
      if (typeof p.is_active !== 'boolean') throw new Error('Active state required')
      await checkRole(ctx, p.role_id, access)
      if (p.is_active) await checkSeats(ctx)
      break
    }
    case 'staff.update_profile':
    case 'staff.set_access': {
      const target = await requireRow(tx, 'users', op.p.user_id)
      checkTarget(ctx, target)
      if (op.k === 'staff.update_profile') {
        if (!op.p.full_name.trim()) throw new Error('Name required')
        break
      }
      const p = op.p
      if (typeof p.active !== 'boolean') throw new Error('Active state required')
      if (command) {
        if (op.sid || ctx.actor !== ctx.store.owner_uid || p.active !== false || 'role_id' in p ||
          await tx.objectStore('meta').get('command:' + command)) throw new Error('Invalid owner command')
        break
      }
      await checkRole(ctx, target.role_id, access)
      await checkRole(ctx, p.role_id ?? null, access)
      if (target.is_active !== p.active) {
        requireAccess(access, 'staff.delete')
        if (p.active) await checkSeats(ctx)
      }
      break
    }
    case 'role.create': {
      const key = op.p.name.trim().toLowerCase()
      if (!key || ['owner', 'admin', 'superadmin'].includes(key)) throw new Error('Reserved role')
      if ((await tx.objectStore('roles').getAll()).some(r => r.name.trim().toLowerCase() === key)) {
        throw new Error('Duplicate role')
      }
      break
    }
    case 'role.set_permission':
    case 'user.set_permission': {
      const code = op.p.code
      if (!ALL_CODES.includes(code) || !(await tx.objectStore('permissions').index('code').getKey(code))) {
        throw new Error('Unsupported permission')
      }
      if (op.k === 'role.set_permission') {
        const role = await requireRow(tx, 'roles', op.p.role_id)
        if (role.store_id !== ctx.store.id || isBypassRoleName(role.name) ||
          role.name.trim().toLowerCase() === 'superadmin') throw new Error('Reserved role')
        if (typeof op.p.granted !== 'boolean') throw new Error('Grant required')
        if (access.roleId === role.id && !op.p.granted && ['staff.view', 'staff.edit'].includes(code)) {
          throw new Error('Cannot remove own access')
        }
      } else {
        const target = await requireRow(tx, 'users', op.p.user_id)
        checkTarget(ctx, target)
        if (op.p.allow !== null && typeof op.p.allow !== 'boolean') throw new Error('Invalid override')
        if (target.role_id && isBypassRoleName((await requireRow(tx, 'roles', target.role_id)).name)) {
          throw new Error('Cannot override administrator permissions')
        }
      }
    }
  }
}
