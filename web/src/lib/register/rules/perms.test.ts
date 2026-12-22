import { expect, it } from 'vitest'
import { commit } from '../commit'
import { adminId, cashier, fixture, id, owner, sellerId, store } from '../fixtures.test-support'

it('checks role, active status, view prerequisites, explicit denies and inherited grants on each commit', async () => {
  const db = await fixture()
  const write = () => commit(db, cashier, 'customer.upsert', { id: id(), name: 'Test' })
  const toggle = (code: string) => commit(db, owner, 'role.set_permission', { id: id(), code, granted: true, role_id: sellerId })
  const override = (allow: boolean | null) => commit(db, owner, 'user.set_permission', {
    id: id(), user_id: cashier.actor, allow, code: 'customers.view',
  })
  await toggle('customers.create')
  await expect(write()).rejects.toThrow(/Requires/)
  await override(true)
  await write()
  await toggle('customers.view')
  await override(false)
  await expect(write()).rejects.toThrow(/Requires/)
  await override(null)
  await write()
  await commit(db, owner, 'staff.set_access', { user_id: cashier.actor, active: false })
  await expect(write()).rejects.toThrow(/Requires/)
  await commit(db, owner, 'staff.set_access', { user_id: cashier.actor, active: true, role_id: null })
  await expect(write()).rejects.toThrow(/Requires/)
  expect(await db.count('customers')).toBe(2)
})

it('checks active seats and names of inactive users and refuses reserved or protected targets', async () => {
  const db = await fixture()
  const add = (username: string, is_active = true) => commit(db, owner, 'staff.create',
    { username, id: id(), is_active, role_id: sellerId })
  await db.put('meta', { state: 'active', max_staff: 2 }, 'license')
  await expect(add('new')).rejects.toThrow(/limit/)
  await commit(db, owner, 'staff.set_access', { user_id: cashier.actor, active: false })
  await expect(add('ahmed')).rejects.toThrow(/Duplicate/)
  await expect(add('Ahmed ')).rejects.toThrow(/Duplicate/)
  for (const name of ['SuperAdmin', 'REGISTER', 'a', 'a@b', 'a b']) await expect(add(name)).rejects.toThrow(/username/)
  await add('new')
  await add('inactive', false)
  await expect(commit(db, owner, 'staff.set_access', { user_id: cashier.actor, active: true })).rejects.toThrow(/limit/)
  const protectedId = id()
  await db.put('users', { id: protectedId, store_id: store.id, protected: true })
  await expect(commit(db, owner, 'staff.update_profile', { user_id: protectedId, full_name: 'Owner' })).rejects.toThrow(/Protected/)
  await expect(commit(db, owner, 'staff.set_access', { user_id: owner.actor, active: false })).rejects.toThrow(/own/)
  await expect(commit(db, owner, 'role.create', { id: id(), name: ' Owner ' })).rejects.toThrow(/Reserved/)
  await expect(commit(db, owner, 'role.set_permission', {
    role_id: adminId, code: 'staff.view', id: id(), granted: false,
  })).rejects.toThrow(/Reserved/)
})
