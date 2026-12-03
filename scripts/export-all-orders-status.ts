/**
 * Full order dump: first cached order through latest, with delivery bucket
 * and COD confirmation.
 *
 *   npx tsx scripts/export-all-orders-status.ts
 *
 * Writes exports/all_orders_status_<start>_to_<end>.csv
 * and exports/all_orders_status_summary_<start>_to_<end>.csv
 */

import fs from 'fs'
import path from 'path'
import { isCodOrder, getPaymentLabel } from '../src/utils/orderPayment'
import {
  hasAssignedTrackingNumber,
  isActiveRtoStatus,
  isNotShippedStatus,
  isReadyForPickupStatus,
  isShiprocketDeliveredStatus,
  isShiprocketInTransitStatus,
  normalizeShipmentStatus,
  toIstDateKey,
} from '../src/utils/orderTimeline'
import {
  hasCodConfirmation,
  resolveCodConfirmationKind,
  type CareOrderTagEntry,
} from '../src/utils/careOrderTags'

const CACHE_PATH = path.join(process.cwd(), '.orders-cache.json')
const TAGS_PATH = path.join(process.cwd(), '.care-order-tags.json')
const OUT_DIR = path.join(process.cwd(), 'exports')

function csvEscape(value: string | number | boolean | null | undefined): string {
  const s = value == null ? '' : String(value)
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`
  return s
}

function row(cols: (string | number | boolean | null | undefined)[]): string {
  return cols.map(csvEscape).join(',')
}

function loadOrders(): any[] {
  if (!fs.existsSync(CACHE_PATH)) {
    throw new Error('No .orders-cache.json — open Orders in the app so the cache is written first.')
  }
  const raw = JSON.parse(fs.readFileSync(CACHE_PATH, 'utf-8'))
  const orders = raw?.orders ?? raw?.data ?? raw
  if (!Array.isArray(orders)) throw new Error('Invalid orders cache format')
  return orders
}

function loadTags(): Record<string, CareOrderTagEntry> {
  if (!fs.existsSync(TAGS_PATH)) return {}
  try {
    return JSON.parse(fs.readFileSync(TAGS_PATH, 'utf-8')) as Record<string, CareOrderTagEntry>
  } catch {
    return {}
  }
}

function lookupTag(
  store: Record<string, CareOrderTagEntry>,
  orderId: string | number,
  orderName?: string | null,
): CareOrderTagEntry | null {
  const id = String(orderId || '').trim()
  if (id && store[id]) return store[id]
  const clean = String(orderName || '')
    .replace(/^#/, '')
    .trim()
    .toLowerCase()
  if (clean && store[`name:${clean}`]) return store[`name:${clean}`]
  return null
}

function isCancelled(order: any): boolean {
  return (
    !!order.cancelled_at ||
    ['voided', 'cancelled', 'refunded'].includes(String(order.financial_status || '').toLowerCase()) ||
    order.fulfillments?.[0]?.shipment_status === 'cancelled' ||
    String(order.shiprocket_meta?.status || '').toUpperCase().includes('CANCEL')
  )
}

function isRtoDelivered(order: any): boolean {
  if (normalizeShipmentStatus(order) === 'rto_delivered') return true
  const shipStatus = String(order?.fulfillments?.[0]?.shipment_status || '').toLowerCase()
  if (shipStatus === 'rto_delivered' || shipStatus === 'returned') return true
  const meta = String(order?.shiprocket_meta?.status || '').toUpperCase()
  if (meta.includes('RTO') && (meta.includes('DELIVERED') || meta.includes('ACKNOWLEDG'))) return true
  const reason = String(order?.fulfillments?.[0]?.shipment_status_reason || '').toUpperCase()
  return reason.includes('RTO') && reason.includes('DELIVERED')
}

function deliveryBucket(order: any): string {
  if (isCancelled(order)) return 'Cancelled'
  if (isRtoDelivered(order)) return 'RTO Delivered'
  if (isActiveRtoStatus(order) || normalizeShipmentStatus(order) === 'rto') return 'RTO'
  if (isShiprocketDeliveredStatus(order)) return 'Delivered'
  const status = normalizeShipmentStatus(order)
  if (status === 'out_for_delivery') return 'Out for Delivery'
  if (isShiprocketInTransitStatus(order) || status === 'in_transit') return 'In Transit'
  if (status === 'attempted_delivery') return 'Attempted Delivery'
  if (status === 'failed' || status === 'failure') return 'Lost / Failed'
  if (isReadyForPickupStatus(order)) return 'Ready for Pickup'
  if (isNotShippedStatus(order) || !order.fulfillment_status) return 'Not Shipped'
  if (status === 'confirmed') return 'Confirmed / Awaiting Ship'
  return status ? status.replace(/_/g, ' ') : 'Unknown'
}

function utmFromUrl(url: string | null | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  if (!url) return out
  try {
    const u = new URL(url, 'https://placeholder.local')
    for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) {
      const v = u.searchParams.get(key)
      if (v) out[key] = v
    }
  } catch {
    // ignore malformed landing urls
  }
  return out
}

function noteAttr(order: any, name: string): string {
  const list = Array.isArray(order.note_attributes) ? order.note_attributes : []
  const hit = list.find((a: any) => String(a?.name || '').toLowerCase() === name.toLowerCase())
  return hit?.value != null ? String(hit.value) : ''
}

function phoneOf(order: any): string {
  return (
    String(order.phone || '').trim() ||
    String(order.shipping_address?.phone || '').trim() ||
    String(order.customer?.phone || '').trim() ||
    String(order.billing_address?.phone || '').trim() ||
    noteAttr(order, 'user_phone')
  )
}

function customerName(order: any): string {
  const c = order.customer
  const fromCustomer = `${c?.first_name || ''} ${c?.last_name || ''}`.trim()
  if (fromCustomer) return fromCustomer
  const s = order.shipping_address
  return `${s?.first_name || ''} ${s?.last_name || ''}`.trim()
}

function lineSummary(order: any): { titles: string; skus: string; qty: number } {
  const items = Array.isArray(order.line_items) ? order.line_items : []
  const titles = items
    .map((li: any) => {
      const title = li.title || li.name || ''
      const variant = li.variant_title && li.variant_title !== 'Default Title' ? ` (${li.variant_title})` : ''
      const q = li.quantity != null ? ` x${li.quantity}` : ''
      return `${title}${variant}${q}`.trim()
    })
    .filter(Boolean)
    .join(' | ')
  const skus = items
    .map((li: any) => String(li.sku || '').trim())
    .filter(Boolean)
    .join(' | ')
  const qty = items.reduce((n: number, li: any) => n + (Number(li.quantity) || 0), 0)
  return { titles, skus, qty }
}

function money(value: unknown): string {
  if (value == null || value === '') return ''
  const n = Number(value)
  return Number.isFinite(n) ? n.toFixed(2) : String(value)
}

function codFields(order: any, tag: CareOrderTagEntry | null): {
  cod_status: string
  source: string
  by: string
  at: string
} {
  if (!isCodOrder(order)) {
    return { cod_status: 'Not Applicable', source: '', by: '', at: '' }
  }
  if (isCancelled(order)) {
    return { cod_status: 'Cancelled', source: tag?.kind || '', by: tag?.byName || tag?.byEmail || '', at: tag?.updatedAt || '' }
  }
  const tagged = { ...order, care_tag: tag }
  const kind = resolveCodConfirmationKind(tagged)
  if (kind === 'care_confirmed') {
    return {
      cod_status: 'Confirmed',
      source: 'Care',
      by: tag?.byName || tag?.byEmail || '',
      at: tag?.updatedAt || '',
    }
  }
  if (kind === 'aisensy_confirmed') {
    return { cod_status: 'Confirmed', source: 'AiSensy', by: tag?.byName || tag?.byEmail || '', at: tag?.updatedAt || '' }
  }
  if (hasCodConfirmation(tagged)) {
    return { cod_status: 'Confirmed', source: tag?.label || 'Confirmed', by: tag?.byName || '', at: tag?.updatedAt || '' }
  }
  if (hasAssignedTrackingNumber(order)) {
    return { cod_status: 'Confirmed', source: 'Shipped (AWB assigned)', by: '', at: '' }
  }
  return { cod_status: 'Not Confirmed', source: '', by: '', at: '' }
}

function main() {
  const orders = loadOrders()
  const tags = loadTags()
  const sorted = [...orders].sort(
    (a, b) => new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime(),
  )

  const headers = [
    'order_name',
    'shopify_order_id',
    'order_number',
    'created_at',
    'created_date_ist',
    'updated_at',
    'is_test_order',
    'is_clone',
    'customer_name',
    'email',
    'phone',
    'address1',
    'address2',
    'city',
    'state',
    'pincode',
    'country',
    'payment_type',
    'payment_method',
    'financial_status',
    'payment_gateway',
    'cod_confirmation',
    'cod_confirmation_source',
    'cod_confirmed_by',
    'cod_confirmed_at',
    'logistics_platform',
    'delivery_status',
    'shipment_status',
    'courier_status',
    'fulfillment_status',
    'courier',
    'awb',
    'tracking_url',
    'shiprocket_order_id',
    'pickup_location',
    'shipping_method',
    'picked_up_at',
    'out_for_delivery_at',
    'delivered_at',
    'etd_date',
    'delivery_delayed',
    'delay_reason',
    'rto_reason',
    'cancelled_at',
    'cancel_reason',
    'currency',
    'subtotal_inr',
    'discount_inr',
    'shipping_inr',
    'tax_inr',
    'total_inr',
    'total_outstanding_inr',
    'discount_codes',
    'item_count',
    'skus',
    'products',
    'tags',
    'source_name',
    'referring_site',
    'landing_site',
    'utm_source',
    'utm_medium',
    'utm_campaign',
    'utm_content',
    'utm_term',
    'note',
  ]

  const lines = [row(headers)]
  const byDelivery: Record<string, number> = {}
  const byCod: Record<string, number> = {}

  for (const order of sorted) {
    const ship = order.shipping_address || {}
    const f = order.fulfillments?.[0] || {}
    const meta = order.shiprocket_meta || {}
    const tag = order.care_tag || lookupTag(tags, order.id, order.name)
    const cod = codFields(order, tag)
    const items = lineSummary(order)
    const utm = utmFromUrl(order.landing_site)
    const bucket = deliveryBucket(order)
    const name = String(order.name || '')
    const clean = name.replace(/^#/, '').trim().toLowerCase()

    byDelivery[bucket] = (byDelivery[bucket] || 0) + 1
    const codKey = `${getPaymentLabel(order)} — ${cod.cod_status}${cod.source ? ` (${cod.source})` : ''}`
    byCod[codKey] = (byCod[codKey] || 0) + 1

    lines.push(
      row([
        name,
        order.id ?? '',
        order.order_number ?? '',
        order.created_at ?? '',
        order.created_at ? toIstDateKey(order.created_at) : '',
        order.updated_at ?? '',
        order.is_test_order || order.test ? 'yes' : 'no',
        clean.endsWith('-c') ? 'yes' : 'no',
        customerName(order),
        order.email || order.contact_email || order.customer?.email || '',
        phoneOf(order),
        ship.address1 || '',
        ship.address2 || '',
        ship.city || '',
        ship.province || '',
        ship.zip || '',
        ship.country || '',
        getPaymentLabel(order),
        order.payment_method || '',
        order.financial_status || '',
        Array.isArray(order.payment_gateway_names)
          ? order.payment_gateway_names.join('; ')
          : order.gateway || '',
        cod.cod_status,
        cod.source,
        cod.by,
        cod.at,
        order.logistics === 'air_express'
          ? 'Air Express'
          : order.logistics === 'shipway'
            ? 'Shipway'
            : order.shiprocket_order_id
              ? 'Shiprocket'
              : '',
        bucket,
        f.shipment_status || '',
        meta.status || '',
        order.fulfillment_status || '',
        f.tracking_company || '',
        f.tracking_number || meta.awb || order.awb || '',
        f.tracking_url || '',
        order.shiprocket_order_id || '',
        meta.pickup_location || '',
        meta.shipping_method || '',
        meta.picked_up_date || f.dispatch_date || '',
        meta.out_for_delivery_date || '',
        meta.delivered_date || f.delivery_date || '',
        meta.etd_date || '',
        meta.delivery_delayed ? 'yes' : 'no',
        meta.delay_reason || '',
        meta.rto_reason || '',
        order.cancelled_at || '',
        order.cancel_reason || '',
        order.currency || '',
        money(order.subtotal_price),
        money(order.total_discounts),
        money(order.total_shipping_price_set?.shop_money?.amount),
        money(order.total_tax),
        money(order.total_price),
        money(order.total_outstanding),
        Array.isArray(order.discount_codes)
          ? order.discount_codes.map((d: any) => d.code || d).filter(Boolean).join('; ')
          : '',
        items.qty,
        items.skus,
        items.titles,
        order.tags || '',
        order.source_name || order.source || '',
        order.referring_site || '',
        order.landing_site || '',
        utm.utm_source || '',
        utm.utm_medium || '',
        utm.utm_campaign || '',
        utm.utm_content || '',
        utm.utm_term || '',
        order.note || '',
      ]),
    )
  }

  const first = sorted.find((o) => o.created_at)
  const last = [...sorted].reverse().find((o) => o.created_at)
  const start = first?.created_at ? toIstDateKey(first.created_at) : 'start'
  const end = last?.created_at ? toIstDateKey(last.created_at) : 'end'

  fs.mkdirSync(OUT_DIR, { recursive: true })
  const detailPath = path.join(OUT_DIR, `all_orders_status_${start}_to_${end}.csv`)
  const summaryPath = path.join(OUT_DIR, `all_orders_status_summary_${start}_to_${end}.csv`)
  fs.writeFileSync(detailPath, lines.join('\n') + '\n', 'utf-8')

  const summary: string[] = [row(['group', 'label', 'orders'])]
  summary.push(row(['total', 'All orders', orders.length]))
  for (const [label, n] of Object.entries(byDelivery).sort((a, b) => b[1] - a[1])) {
    summary.push(row(['delivery_status', label, n]))
  }
  for (const [label, n] of Object.entries(byCod).sort((a, b) => b[1] - a[1])) {
    summary.push(row(['payment_confirmation', label, n]))
  }
  fs.writeFileSync(summaryPath, summary.join('\n') + '\n', 'utf-8')

  console.log(`Orders: ${orders.length}`)
  console.log(`Range (IST): ${start} → ${end}`)
  console.log('Delivery status:')
  for (const [label, n] of Object.entries(byDelivery).sort((a, b) => b[1] - a[1])) {
    console.log(`  ${label}: ${n}`)
  }
  console.log('Payment / COD confirmation:')
  for (const [label, n] of Object.entries(byCod).sort((a, b) => b[1] - a[1])) {
    console.log(`  ${label}: ${n}`)
  }
  console.log(detailPath)
  console.log(summaryPath)
}

main()
