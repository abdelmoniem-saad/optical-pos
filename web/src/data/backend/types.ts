import type {
  Customer, CustomerInsert, Note, OrderExamination, Product, ProductInsert,
  Sale, SaleItem, SalePayment, SalePaymentInsert, User,
} from '../../lib/database.types'
import type { MyLicense } from '../../lib/licensing'
import type { CustomerSearchHit, DeleteCustomerInput } from '../customers'
import type { CustomerBalance, Debtor } from '../customerLedger'
import type { PastExam } from '../examinations'
import type { ExamRefRow, NamedRow } from '../metadata'
import type { EffectiveAccess } from '../permissionModel'
import type { RegisterFreshness, RegisterFlag } from '../registerStatus'
import type {
  CreateSaleInput, LabQueueRow, ReportTotals, SaleCursor, SalesRange, SalesSummary,
  TopCustomer, UpdateSaleFullInput, VoidSummary,
} from '../sales'
import type { SearchResults } from '../search'
import type {
  Purchase, PurchaseInsert, PurchaseItem, PurchaseItemInsert, PurchaseItemRow, PurchasePayment,
  PurchasePaymentInsert, Supplier, SupplierInsert,
} from '../suppliers'
import type { DayBounds, ShiftClose, ZReportResult } from '../zreport'

// Only the identity fields used by the shared screens. Local sign-in will
// supply an actor without manufacturing a cloud access token.
export type Actor = { id: string; email?: string; user_metadata?: Record<string, unknown> }
export type LocalDevice = ReturnType<typeof import('./local/index').createLocal>
export type AppSession = { user: Actor }
export type NewStaff = {
  username: string
  full_name: string
  password: string
  role_id: string | null
  store_id: string | null
}
export type LoadedSale = {
  sale: Sale
  itemRows: SaleItem[]
  examRows: OrderExamination[]
  payRows: Pick<SalePayment, 'method' | 'amount'>[]
  cust: Customer | null
  productCat: string | null
}
type Page<T> = { rows: T[]; count: number }
type Update<T> = { id: string; patch: Partial<T> }
type Override = { userId: string; permCode: string; allow: boolean | null }
type Grant = { roleId: string; permCode: string; granted: boolean }
type StockAdjustment = { productId: string; qtyChange: number; type?: string; note?: string; refNo?: string }
type ImageSlot = 'rx' | 'frame'
type OrderImages = Partial<Record<ImageSlot, string>>

/**
 * Build-time contract shared by the web and register builds. Operations
 * return domain data or throw. Hooks own query keys, retries and invalidation.
 * Keep CreateSaleInput compatible with persisted pre-3a checkouts.
 */
export interface Backend {
  auth: {
    session(): Promise<AppSession | null>
    onChange(listener: (session: AppSession | null) => void): () => void
    signIn(username: string, password: string): Promise<void>
    signOut(): Promise<void>
  }
  licensing: {
    current(): Promise<MyLicense | null>
    storeId(): Promise<string | null>
    isPlatformAdmin(): Promise<boolean>
  }
  schema: {
    version(): Promise<string | number | null>
  }
  permissions: {
    current(): Promise<EffectiveAccess>
    roleGrants(roleId: string): Promise<string[]>
    userOverrides(userId: string): Promise<Record<string, boolean>>
    toggleRoleGrant(input: Grant): Promise<void>
    setUserOverride(input: Override): Promise<void>
  }
  staff: {
    list(): Promise<User[]>
    get(uid: string): Promise<User | null>
    resolveStaffUserId(): Promise<string | null>
    create(input: NewStaff): Promise<void>
    createRole(name: string): Promise<string>
    setAccess(input: { id: string; role_id: string | null; is_active: boolean }): Promise<void>
  }
  // Phone actions are enabled only for a read-only cloud session.
  register: {
    status(): Promise<RegisterFreshness | null>
    flags(): Promise<RegisterFlag[]>
    revoke(input: { storeId: string }): Promise<void>
    deactivateStaff(input: { userId: string }): Promise<void>
  }
  customers: {
    list(): Promise<Customer[]>
    get(id: string): Promise<Customer | null>
    search(term: string): Promise<Customer[]>
    searchExtended(term: string): Promise<CustomerSearchHit[]>
    page(page: number, size: number): Promise<Page<Customer>>
    add(input: CustomerInsert): Promise<Customer>
    update(input: Update<CustomerInsert>): Promise<void>
    remove(input: DeleteCustomerInput | string): Promise<void>
  }
  customerLedger: {
    balance(customerId: string): Promise<CustomerBalance | null>
    debtors(to: string | null): Promise<Debtor[]>
  }
  examinations: {
    list(saleId: string): Promise<OrderExamination[]>
    replace(saleId: string, exams: Omit<OrderExamination, 'id' | 'sale_id'>[]): Promise<void>
    past(customerId: string): Promise<PastExam[]>
  }
  inventory: {
    list(category?: string): Promise<Product[]>
    stock(productId: string): Promise<number>
    add(input: ProductInsert): Promise<Product>
    update(input: Update<Omit<ProductInsert, 'stock_qty'>>): Promise<void>
    adjust(input: StockAdjustment): Promise<void>
    findOrCreateFrame(name: string, canCreate: boolean): Promise<Product | null>
    quickFind(term: string): Promise<Product | null>
  }
  metadata: {
    list(table: string, order: 'name' | 'custom'): Promise<NamedRow[]>
    add(table: string, input: { name: string; sortOrder?: number }): Promise<NamedRow>
    reorder(table: string, orderedIds: string[]): Promise<void>
    remove(table: string, id: string): Promise<void>
    addMissingOrderMetadata(exams: ExamRefRow[]): Promise<void>
    syncExamReferences(input: { invoiceNo: string; oldRows: ExamRefRow[]; newRows: ExamRefRow[] }): Promise<void>
  }
  notes: {
    everyone(): Promise<Note[]>
    mine(userId: string): Promise<Note[]>
    add(input: { body: string; userId: string | null }): Promise<void>
    update(input: { id: string; body: string }): Promise<void>
    seen(ids: string[]): Promise<{ note_id: string; user_id: string }[]>
    markSeen(input: { noteId: string; userId: string }): Promise<void>
    remove(id: string): Promise<void>
  }
  settings: {
    list(): Promise<Record<string, string>>
    save(input: { key: string; value: string }): Promise<void>
  }
  search: {
    global(term: string): Promise<SearchResults>
  }
  suppliers: {
    list(): Promise<Supplier[]>
    add(input: SupplierInsert): Promise<Supplier>
    update(input: Update<SupplierInsert>): Promise<void>
    remove(id: string): Promise<number>
    purchases(supplierId?: string): Promise<Purchase[]>
    addPurchase(input: PurchaseInsert, items?: PurchaseItem[]): Promise<Purchase>
    items(purchaseId: string): Promise<PurchaseItemRow[]>
    addItems(rows: PurchaseItemInsert[]): Promise<void>
    receive(purchaseId: string): Promise<number>
    allPayments(): Promise<PurchasePayment[]>
    payments(purchaseId: string): Promise<PurchasePayment[]>
    addPayment(input: PurchasePaymentInsert): Promise<PurchasePayment>
    deletePayment(id: string): Promise<void>
  }
  sales: {
    today(): Promise<Pick<Sale, 'id' | 'invoice_no'>[]>
    summary(): Promise<SalesSummary>
    page(range: SalesRange, term: string, saleId: string | null, cursor: SaleCursor | null, size: number): Promise<Page<Sale>>
    labPage(status: string, saleId: string | null, page: number, size: number): Promise<Page<Sale>>
    customerOrders(customerId: string): Promise<Sale[]>
    reserveInvoice(userId: string | null, previous: string): Promise<string>
    load(saleId: string): Promise<LoadedSale>
    create(input: CreateSaleInput): Promise<Sale>
    recheckout(input: UpdateSaleFullInput): Promise<Sale>
    update(input: Update<Sale>): Promise<void>
    setLabStatus(input: { id: string; status: string }): Promise<void>
    setImage(input: { saleId: string; slot: ImageSlot; path: string | null }): Promise<void>
    labQueue(status: string | null): Promise<LabQueueRow[]>
    voidSale(input: { id: string; reason: string; restock: boolean }): Promise<Sale>
  }
  payments: {
    list(saleId: string): Promise<SalePayment[]>
    collect(rows: SalePaymentInsert[]): Promise<SalePayment[]>
    refund(input: { saleId: string; amount: number; method: string; reason: string }): Promise<void>
    range(from: string | null, to: string | null, exclusiveEnd: boolean): Promise<SalePayment[]>
  }
  reports: {
    totals(from: string | null, to: string | null): Promise<ReportTotals | null>
    topCustomers(from: string | null, to: string | null, limit?: number): Promise<TopCustomer[] | null>
    voidSummary(from: string | null, to: string | null): Promise<VoidSummary | null>
    storeDay(day: string): Promise<DayBounds | null>
  }
  closing: {
    report(bounds: DayBounds | undefined | null): Promise<ZReportResult>
    list(limit: number): Promise<ShiftClose[]>
    close(input: DayBounds & { countedCash: number; note?: string | null }): Promise<ShiftClose>
  }
  storage: {
    uploadPrescriptionImage(file: File): Promise<string>
    readPhoto(path: string, signal?: AbortSignal): Promise<Blob>
    uploadOrderImage(file: File, invoiceNo: string, slot: ImageSlot, storeId: string | null | undefined): Promise<string>
    removeOrderImage(path: string): Promise<void>
    findOrderImages(storeId: string, invoiceNo: string): Promise<OrderImages>
  }
}
