/** Read the fields Aaysh actually returns on list and detail orders. */

export function airExpressShipment(order: any) {
  return order?.shipment || order?.shipments?.[0] || {}
}

export function airExpressCustomerName(order: any): string {
  const customer = order?.customer
  const fromCustomer =
    typeof customer === 'string'
      ? customer
      : [customer?.name, customer?.last_name].filter(Boolean).join(' ')
  return (
    fromCustomer ||
    order?.shipping_customer_name ||
    [order?.billing_customer_name, order?.billing_last_name].filter(Boolean).join(' ') ||
    ''
  )
}

export function airExpressPhone(order: any): string {
  const customer = order?.customer
  return String(
    customer?.phone ||
      order?.shipping_phone ||
      order?.billing_phone ||
      customer?.alternate_phone ||
      '',
  ).trim()
}

export function airExpressEmail(order: any): string {
  return String(order?.customer?.email || order?.shipping_email || order?.billing_email || '').trim()
}

export function airExpressAddress(order: any) {
  const nested = order?.shipping_address || {}
  return {
    line1: String(nested.address || nested.address1 || order?.shipping_address || order?.billing_address || ''),
    line2: String(nested.address2 || nested.address_2 || order?.shipping_address_2 || order?.billing_address_2 || ''),
    city: String(nested.city || order?.shipping_city || order?.billing_city || ''),
    state: String(nested.state || order?.shipping_state || order?.billing_state || ''),
    pincode: String(nested.pincode || nested.zip || order?.shipping_pincode || order?.billing_pincode || ''),
    country: String(nested.country || order?.shipping_country || order?.billing_country || ''),
  }
}

export function airExpressDestination(order: any): string {
  const address = airExpressAddress(order)
  return [address.city, address.pincode].filter(Boolean).join(' · ')
}

export function airExpressProducts(order: any): Array<{ name: string; sku: string; quantity: number; price: number }> {
  const items = Array.isArray(order?.products)
    ? order.products
    : Array.isArray(order?.order_items)
      ? order.order_items
      : []
  return items.map((item: any) => ({
    name: String(item?.name || item?.title || 'Item'),
    sku: String(item?.sku || ''),
    quantity: Number(item?.quantity ?? item?.units ?? 1) || 1,
    price: Number(item?.selling_price ?? item?.price ?? 0) || 0,
  }))
}

export function airExpressProductLabel(order: any): string {
  return airExpressProducts(order)
    .map((item) => `${item.name}${item.quantity > 1 ? ` ×${item.quantity}` : ''}`)
    .join(', ')
}

export function airExpressAmount(order: any): number | null {
  const invoice = Number(order?.invoice_value)
  if (Number.isFinite(invoice) && invoice > 0) return invoice
  const items = airExpressProducts(order)
  if (!items.length) return null
  const sum = items.reduce((total, item) => total + item.price * item.quantity, 0)
  return sum > 0 ? sum : null
}

export function formatAirExpressInr(amount: number | null): string {
  if (amount == null) return '—'
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount)
}

export function formatAirExpressDate(value?: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  })
}

export function airExpressAwb(order: any): string {
  const shipment = airExpressShipment(order)
  const first = order?.shipments?.[0]
  return String(
    order?.docketNumber ||
      order?.docket_number ||
      order?.docketNo ||
      order?.docket ||
      shipment?.docketNumber ||
      shipment?.docket_number ||
      shipment?.docketNo ||
      shipment?.docket ||
      first?.docketNumber ||
      first?.docket_number ||
      first?.docket ||
      shipment?.awbNumber ||
      shipment?.awb_number ||
      first?.awbNumber ||
      order?.awbNumber ||
      order?.awb_number ||
      shipment?.awb ||
      shipment?.awb_code ||
      order?.awb ||
      order?.awb_code ||
      '',
  ).trim()
}

export function airExpressCourier(order: any): string {
  const shipment = airExpressShipment(order)
  return String(shipment.courier || shipment.courier_name || shipment.courierName || '').trim()
}

export function airExpressStatus(order: any): string {
  const shipment = airExpressShipment(order)
  return String(shipment.status || order?.shippingStatus || order?.status || '').trim()
}

export function airExpressRemark(order: any): string {
  const shipment = airExpressShipment(order)
  return String(shipment.status_remark || shipment.attempt_failure_reason || '').trim()
}
