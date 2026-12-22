/** The upsert target: one value per key PER STORE (migration 031). The tenant
 *  trigger fills store_id before the conflict check, so the row is this store's. */
export const SETTINGS_CONFLICT = 'store_id,key'
