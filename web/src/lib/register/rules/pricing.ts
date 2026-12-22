import { minor, fromMinor, nonnegative, type Money } from './money'

export type Line = {
  product_id: string
  qty: number
  unit_price: Money
  name?: string | null
  discount?: Money
  discount_reason?: string | null
}
export type Product = { id: string; name: string; sale_price: Money | null; stock_qty: number; cost_price?: Money | null }

export function header(gross: number, net: number) {
  if (net < 0 || gross < 0) throw new Error('Negative sale')
  const total = net > gross + 1 ? net : gross
  const discount = Math.max(0, total - net)
  return { total_amount: fromMinor(total), discount: fromMinor(discount), net_amount: fromMinor(total - discount) }
}

/** Existing units are already off the shelf. Check the aggregate delta for
 * each product even when the cart has several lines for it. */
export function priceCart(lines: Line[], products: Map<string, Product>, net: Money,
  allowNegative: boolean, previous = new Map<string, number>()) {
  let gross = 0
  const quantities = new Map<string, number>()
  const items = lines.map(line => {
    const product = products.get(line.product_id)
    if (!product) throw new Error('Unknown product')
    if (!Number.isSafeInteger(line.qty) || line.qty <= 0 || line.qty > 2147483647) throw new Error('Invalid quantity')
    const price = nonnegative(product.sale_price ?? 0)
    if (nonnegative(line.unit_price) !== price || Number(line.unit_price) !== Number(product.sale_price ?? 0)) {
      throw new Error('Price changed: ' + product.name)
    }
    const total = minor(line.qty * price)
    const discount = nonnegative(line.discount ?? 0)
    if (discount > total) throw new Error('Line discount exceeds the line')
    gross = minor(gross + total)
    const qty = minor((quantities.get(product.id) ?? 0) + line.qty)
    quantities.set(product.id, qty)
    const extra = qty - (previous.get(product.id) ?? 0)
    if (!allowNegative && extra > 0 && (product.stock_qty ?? 0) < extra) throw new Error('Insufficient stock: ' + product.name)
    return {
      id: crypto.randomUUID(), product_id: product.id, name: line.name ?? product.name, qty: line.qty,
      unit_price: fromMinor(price), total_price: fromMinor(total), discount: fromMinor(discount),
      discount_reason: line.discount_reason ?? null,
    }
  })
  return { ...header(gross, nonnegative(net)), items, quantities }
}
