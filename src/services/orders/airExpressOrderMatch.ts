/**
 * Match CRM orders to Aaysh Air Express by channel order id / Shopify name.
 * Cache has no airExpressOrderId until logistics sync runs — this index fills the gap.
 * Also carries AWB / courier / status so Order Status can leave "Not Shipped".
 */

import { listAayshOrders, listAayshShipments } from '@/src/services/aayshExpressClient'
import {
  cleanOrderChannelKey,
  normalizeShiprocketShipmentStatus,
} from '@/src/services/orders/shiprocketMergeHelpers'

export type AirExpressLogistics = {
  aeOrderId: string
  awb: string | null
  courier: string | null
  shipmentId: string | null
  status: string | null
  pickupDate: string | null
}

export interface AirExpressMatchIndex {
  aeIdByKey: Map<string, string>
  logisticsByKey: Map<string, AirExpressLogistics>
  keys: Set<string>
  loadedAt: number
}

const CACHE_TTL_MS = 5 * 60_000
const STALE_OK_MS = 30 * 60_000

let revalidateScheduled = false

let cachedIndex: AirExpressMatchIndex | null = null
let loadPromise: Promise<AirExpressMatchIndex> | null = null

function normalizeAayshListResponse(data: unknown): any[] {
  const d = data as Record<string, unknown>
  if (Array.isArray(d?.data)) return d.data as any[]
  if (Array.isArray(d?.orders)) return d.orders as any[]
  if (Array.isArray(d?.shipments)) return d.shipments as any[]
  if (Array.isArray(data)) return data as any[]
  return []
}

function extractAeOrderId(row: any): string | null {
  const id =
    row?.order_id ??
    row?.orderId ??
    row?.externalOrderId ??
    row?.external_order_id ??
    row?.shipment_id ??
    row?.id
  if (id == null) return null
  const s = String(id).trim()
  return s || null
}

function firstText(...values: unknown[]): string | null {
  for (const value of values) {
    const text = String(value ?? '').trim()
    if (text) return text
  }
  return null
}

/** Aaysh admin edits the docket; list rows expose it under several names. */
export function extractAayshDocket(row: any): string | null {
  const shipment = row?.shipment
  const firstShipment = row?.shipments?.[0]
  return firstText(
    row?.docketNumber,
    row?.docket_number,
    row?.docketNo,
    row?.docket_no,
    row?.docket,
    shipment?.docketNumber,
    shipment?.docket_number,
    shipment?.docketNo,
    shipment?.docket_no,
    shipment?.docket,
    firstShipment?.docketNumber,
    firstShipment?.docket_number,
    firstShipment?.docket,
    row?.awbNumber,
    row?.awb_number,
    shipment?.awbNumber,
    shipment?.awb_number,
    firstShipment?.awbNumber,
    firstShipment?.awb_number,
    row?.awb,
    row?.awb_code,
    row?.last_mile_awb,
    shipment?.awb,
    shipment?.awb_code,
    firstShipment?.awb,
    firstShipment?.awb_code,
  )
}

function extractAwb(row: any): string | null {
  return extractAayshDocket(row)
}

function extractCourier(row: any): string | null {
  const c =
    row?.courierName ??
    row?.courier_name ??
    row?.courier ??
    row?.shipment?.courier ??
    row?.shipment?.courierName
  const s = String(c || '').trim()
  return s || null
}

function extractShipmentId(row: any): string | null {
  const id =
    row?.shipmentId ??
    row?.shipment_id ??
    row?.shipment?.shipment_id ??
    row?.shipment?.id
  const s = id != null ? String(id).trim() : ''
  return s || null
}

function extractStatus(row: any): string | null {
  const s = String(
    row?.shippingStatus ??
      row?.shipping_status ??
      row?.status ??
      row?.shipment?.status ??
      '',
  ).trim()
  return s || null
}

function extractPickupDate(row: any): string | null {
  const d = row?.pickupDate ?? row?.pickup_date ?? row?.shipment?.pickup_date
  const s = d != null ? String(d).trim() : ''
  return s || null
}

function channelKeysForRow(row: any): string[] {
  return [
    row?.order_id,
    row?.orderId,
    row?.externalOrderId,
    row?.external_order_id,
    row?.channel_order_id,
    row?.channelOrderId,
    row?.reference,
    row?.name,
  ]
    .map(cleanOrderChannelKey)
    .filter(Boolean)
}

/** Map Aaysh shipping status → CRM shipment_status used by Order Status cards. */
export function mapAayshStatusToShipmentStatus(status?: string | null, hasAwb?: boolean): string {
  const s = String(status || '')
    .toLowerCase()
    .trim()
  // RTO / undelivered must win over a plain "deliver" substring
  // ("RTO Delivered", "Undelivered").
  const mapped = normalizeShiprocketShipmentStatus(s)
  if (mapped) return mapped
  if (!s && hasAwb) return 'pickup_scheduled'
  if (s.includes('book') || s.includes('pickup') || s === 'pending') {
    return hasAwb ? 'pickup_scheduled' : 'processing'
  }
  return hasAwb ? 'pickup_scheduled' : 'processing'
}

function mergeLogistics(
  prev: AirExpressLogistics | undefined,
  next: AirExpressLogistics,
): AirExpressLogistics {
  if (!prev) return next
  // A later row with a docket replaces the one saved earlier. Shipment rows
  // are indexed after orders, so an admin docket edit on the shipment wins.
  const prevScore = (prev.awb ? 2 : 0) + (prev.courier ? 1 : 0) + (prev.shipmentId ? 1 : 0)
  const nextScore = (next.awb ? 2 : 0) + (next.courier ? 1 : 0) + (next.shipmentId ? 1 : 0)
  if (next.awb && next.awb !== prev.awb) {
    return { ...prev, ...next, awb: next.awb }
  }
  return nextScore >= prevScore ? { ...prev, ...next, awb: next.awb || prev.awb } : prev
}

function addRowToIndex(index: AirExpressMatchIndex, row: any) {
  const aeId = extractAeOrderId(row)
  const awb = extractAwb(row)
  const courier = extractCourier(row)
  const shipmentId = extractShipmentId(row)
  const status = extractStatus(row)
  const pickupDate = extractPickupDate(row)

  for (const cleaned of channelKeysForRow(row)) {
    index.keys.add(cleaned)
    if (aeId && !index.aeIdByKey.has(cleaned)) {
      index.aeIdByKey.set(cleaned, aeId)
    }
    if (aeId || awb) {
      const logistics: AirExpressLogistics = {
        aeOrderId: aeId || cleaned,
        awb,
        courier,
        shipmentId,
        status,
        pickupDate,
      }
      index.logisticsByKey.set(
        cleaned,
        mergeLogistics(index.logisticsByKey.get(cleaned), logistics),
      )
    }
  }
}

function listPageMeta(data: unknown): { totalPages: number; perPage: number } {
  const body = data as { meta?: { pagination?: Record<string, unknown> }; pagination?: Record<string, unknown> }
  const pagination = body?.meta?.pagination || body?.pagination || {}
  return {
    totalPages: Number(pagination.total_pages || pagination.totalPages || 0) || 0,
    perPage: Number(pagination.per_page || pagination.perPage || 0) || 0,
  }
}

async function fetchAllPages(
  fetchPage: (page: number) => Promise<unknown>,
  maxPages = 50,
): Promise<any[]> {
  const all: any[] = []
  for (let page = 1; page <= maxPages; page++) {
    const res = await fetchPage(page)
    const list = normalizeAayshListResponse(res)
    if (!list.length) break
    all.push(...list)
    const { totalPages, perPage } = listPageMeta(res)
    if (totalPages > 0 && page >= totalPages) break
    const pageSize = perPage || 100
    if (list.length < pageSize) break
  }
  return all
}

async function buildIndex(): Promise<AirExpressMatchIndex> {
  const index: AirExpressMatchIndex = {
    aeIdByKey: new Map(),
    logisticsByKey: new Map(),
    keys: new Set(),
    loadedAt: Date.now(),
  }

  const [orders, shipments] = await Promise.all([
    fetchAllPages((page) => listAayshOrders({ page, per_page: 100, sort: 'DESC' })).catch(
      () => [],
    ),
    fetchAllPages((page) => listAayshShipments({ page, per_page: 100, sort: 'DESC' })).catch(
      () => [],
    ),
  ])

  for (const row of [...orders, ...shipments]) {
    addRowToIndex(index, row)
  }

  const withAwb = [...index.logisticsByKey.values()].filter((l) => l.awb).length
  console.log(
    `✈️ Air Express match index: ${index.keys.size} keys, ${withAwb} with AWB (${orders.length} orders, ${shipments.length} shipments)`,
  )
  return index
}

/** In-memory index of Aaysh order ids keyed by Shopify order name / id. */
function scheduleAirExpressRevalidate() {
  if (revalidateScheduled || loadPromise) return
  revalidateScheduled = true
  void loadAirExpressMatchIndex({ force: true }).finally(() => {
    revalidateScheduled = false
  })
}

export async function loadAirExpressMatchIndex(options?: {
  force?: boolean
}): Promise<AirExpressMatchIndex> {
  const now = Date.now()
  if (!options?.force && cachedIndex) {
    const age = now - cachedIndex.loadedAt
    if (age < CACHE_TTL_MS) return cachedIndex
    if (age < STALE_OK_MS) {
      scheduleAirExpressRevalidate()
      return cachedIndex
    }
  }
  if (loadPromise) return loadPromise

  loadPromise = (async () => {
    try {
      cachedIndex = await buildIndex()
      return cachedIndex
    } catch (e) {
      console.warn('⚠️ Air Express index load failed:', (e as Error)?.message || e)
      if (cachedIndex) return cachedIndex
      return {
        aeIdByKey: new Map(),
        logisticsByKey: new Map(),
        keys: new Set(),
        loadedAt: Date.now(),
      }
    } finally {
      loadPromise = null
    }
  })()

  return loadPromise
}

export function crmOrderKeys(order: any): string[] {
  return [
    cleanOrderChannelKey(order?.name),
    order?.id != null ? String(order.id) : '',
    cleanOrderChannelKey(order?.order_id),
  ].filter(Boolean)
}

export function crmOrderMatchesAirExpress(
  order: any,
  index?: AirExpressMatchIndex | null,
): boolean {
  if (!order || !index?.keys.size) return false
  return crmOrderKeys(order).some((k) => index.keys.has(k))
}

export function resolveAirExpressIdForOrder(
  order: any,
  index?: AirExpressMatchIndex | null,
): string | null {
  if (!order || !index) return null
  for (const k of crmOrderKeys(order)) {
    if (index.keys.has(k)) {
      return index.aeIdByKey.get(k) || k
    }
  }
  return null
}

export function resolveAirExpressLogisticsForOrder(
  order: any,
  index?: AirExpressMatchIndex | null,
): AirExpressLogistics | null {
  if (!order || !index?.logisticsByKey.size) return null
  for (const k of crmOrderKeys(order)) {
    const hit = index.logisticsByKey.get(k)
    if (hit) return hit
  }
  return null
}

/**
 * Stamp airExpressOrderId + fulfillments/AWB from live Aaysh index so
 * Not Shipped / Ready for Pickup / In Transit cards bucket correctly.
 */
function isAirExpressTrail(order: any): boolean {
  if (!order) return false
  if (order.logistics === 'air_express' || order.airExpressOrderId || order.air_express_order_id) return true
  const company = String(order?.fulfillments?.[0]?.tracking_company || '').toLowerCase()
  return company.includes('air express') || company.includes('aaysh') || company.includes('trackon')
}

export function enrichOrderWithAirExpress(
  order: any,
  index?: AirExpressMatchIndex | null,
  prior?: any,
): any {
  if (!order) return order

  const logistics = resolveAirExpressLogisticsForOrder(order, index)
  const existingAe = String(order.airExpressOrderId ?? order.air_express_order_id ?? '').trim()
  const aeId = existingAe || logistics?.aeOrderId || resolveAirExpressIdForOrder(order, index)

  if (!aeId && !logistics) return order

  const existingAwb = String(
    order?.fulfillments?.[0]?.tracking_number ||
      order?.fulfillments?.[0]?.awb ||
      order?.awb ||
      '',
  ).trim()
  const priorAwb = String(
    prior?.fulfillments?.[0]?.tracking_number ||
      prior?.awb ||
      prior?.tracking_number ||
      '',
  ).trim()
  const rememberedPrevious = String(prior?.previousDocketNumber || order.previousDocketNumber || '').trim()
  const storedAwb = (isAirExpressTrail(prior) ? priorAwb : '') || existingAwb
  // Live Aaysh docket wins, including when an admin replaced the original number.
  const awb = logistics?.awb || existingAwb || null
  const previousDocketNumber =
    awb && storedAwb && awb !== storedAwb
      ? storedAwb
      : rememberedPrevious && awb && rememberedPrevious !== awb
        ? rememberedPrevious
        : ''
  const hasAwb = Boolean(awb)
  const shipmentStatus = mapAayshStatusToShipmentStatus(logistics?.status, hasAwb)
  const courier = logistics?.courier || order?.fulfillments?.[0]?.tracking_company || 'Air Express'

  let next = { ...order }
  if (previousDocketNumber) next.previousDocketNumber = previousDocketNumber
  if (aeId) next.airExpressOrderId = aeId
  if (logistics?.shipmentId) next.airExpressShipmentId = logistics.shipmentId

  // Only overwrite empty / AE-shaped fulfillments — don't clobber a real Shiprocket AWB.
  const existingCompany = String(order?.fulfillments?.[0]?.tracking_company || '').toLowerCase()
  const canStampFulfillment =
    !existingAwb ||
    existingCompany.includes('air express') ||
    existingCompany.includes('aaysh') ||
    existingCompany.includes('trackon') ||
    Boolean(order.airExpressOrderId || order.logistics === 'air_express')

  if (canStampFulfillment && (hasAwb || aeId || logistics)) {
    const nowIso = new Date().toISOString()
    // Booked on Air Express without AWB still left "Not Shipped" as `processing`.
    const effectiveStatus =
      shipmentStatus === 'processing' && (aeId || logistics) ? 'pickup_scheduled' : shipmentStatus
    next = {
      ...next,
      fulfillment_status: 'fulfilled',
      logistics: next.logistics || 'air_express',
      awb,
      tracking_number: awb,
      previousDocketNumber: previousDocketNumber || null,
      fulfillments: [
        {
          ...(order.fulfillments?.[0] || {}),
          id: Number(logistics?.shipmentId) || order.fulfillments?.[0]?.id || Date.now(),
          status: 'success',
          tracking_number: awb,
          awb,
          tracking_company: courier,
          shipment_status: effectiveStatus,
          shipment_status_reason:
            logistics?.status || (hasAwb ? 'AWB assigned' : 'Booked on Air Express'),
          created_at: order.fulfillments?.[0]?.created_at || nowIso,
          dispatch_date: logistics?.pickupDate || order.fulfillments?.[0]?.dispatch_date || nowIso,
          delivery_date: order.fulfillments?.[0]?.delivery_date || null,
        },
      ],
    }
  } else if (aeId && !order.airExpressOrderId) {
    next = { ...next, airExpressOrderId: aeId }
  }

  return next
}

/** Test helper — reset in-memory cache between tests. */
export function resetAirExpressMatchIndexCache() {
  cachedIndex = null
  loadPromise = null
}
