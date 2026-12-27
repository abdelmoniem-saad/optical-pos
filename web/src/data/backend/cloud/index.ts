import type { Backend, LocalDevice } from '../types'
import { auth } from './auth'
import { closing } from './closing'
import { customerLedger } from './customerLedger'
import { customers } from './customers'
import { examinations } from './examinations'
import { inventory } from './inventory'
import { licensing } from './licensing'
import { metadata } from './metadata'
import { notes } from './notes'
import { payments } from './payments'
import { permissions } from './permissions'
import { register } from './register'
import { reports } from './reports'
import { sales } from './sales'
import { schema } from './schema'
import { search } from './search'
import { settings } from './settings'
import { staff } from './staff'
import { storage } from './storage'
import { suppliers } from './suppliers'

export const device: LocalDevice | undefined = undefined

export const backend = {
  auth,
  closing,
  customerLedger,
  customers,
  examinations,
  inventory,
  licensing,
  metadata,
  notes,
  payments,
  permissions,
  register,
  reports,
  sales,
  schema,
  search,
  settings,
  staff,
  storage,
  suppliers,
} satisfies Backend
