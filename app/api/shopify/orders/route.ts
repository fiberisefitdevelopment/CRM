export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import { getAllShiprocketOrders, cancelShiprocketOrder } from '@/src/services/shiprocketClient'
import { OrderRepository } from '@/src/repositories/orderRepository'
import {
  buildCustomerNamePhoneIndex,
  buildNameZipPhoneIndex,
  enrichOrdersWithShiprocketPhones,
  resolveShiprocketOrderPhone,
} from '@/src/services/orders/shiprocketPhone'
import {
  buildShopifyOrderLookupMap,
  extractShiprocketLogistics,
  matchShiprocketToShopify,
} from '@/src/services/orders/shiprocketMergeHelpers'
import { parseShiprocketDate } from '@/src/utils/orderPayment'
import {
  pullLiveShopifyOrdersIntoSnapshot,
  triggerLiveShopifyPull,
} from '@/src/services/orders/liveOrderSync'

const SHOP_DOMAIN = process.env.NEXT_PUBLIC_SHOPIFY_SHOP_DOMAIN
const API_VERSION = process.env.NEXT_PUBLIC_SHOPIFY_API_VERSION || '2024-01'
const ADMIN_TOKEN = process.env.SHOPIFY_ADMIN_ACCESS_TOKEN

// Reusable helper to fetch all Shopify orders (handles pagination loop)
async function fetchAllShopifyOrders(limit: number | null = null): Promise<any[]> {
  let shopifyOrders: any[] = []
  const fetchLimit = limit ? Math.min(limit, 250) : 250
  let nextUrl: string | null = `https://${SHOP_DOMAIN}/admin/api/${API_VERSION}/orders.json?limit=${fetchLimit}&status=any`

  while (nextUrl) {
    const res: Response = await fetch(nextUrl, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        'X-Shopify-Access-Token': ADMIN_TOKEN!,
      },
      cache: 'no-store',
    })

    const text = await res.text().catch(() => '')
    if (!res.ok) {
      throw new Error(`Shopify API error: ${res.status} ${res.statusText}. ${text}`)
    }
    let data: any = {}
    try {
      data = text.trim() ? JSON.parse(text) : {}
    } catch {
      throw new Error('Shopify API returned empty or invalid JSON')
    }
    if (Array.isArray(data.orders)) {
      shopifyOrders = shopifyOrders.concat(data.orders)
    }

    // If we have a limit and we've reached or exceeded it, we stop!
    if (limit && shopifyOrders.length >= limit) {
      break
    }

    const linkHeader: string | null = res.headers.get('Link') || res.headers.get('link')
    nextUrl = null
    if (linkHeader) {
      const match: RegExpMatchArray | null = linkHeader.match(/<([^>]+)>;\s*rel="next"/)
      if (match) {
        nextUrl = match[1]
      }
    }
  }
  return limit ? shopifyOrders.slice(0, limit) : shopifyOrders
}

export async function GET(_req: NextRequest) {
  try {
    if (!SHOP_DOMAIN || !ADMIN_TOKEN) {
      return NextResponse.json(
        {
          error:
            'Shopify credentials are not configured. Please set NEXT_PUBLIC_SHOPIFY_SHOP_DOMAIN and SHOPIFY_ADMIN_ACCESS_TOKEN.',
        },
        { status: 500 },
      )
    }

    const { searchParams } = new URL(_req.url)
    const forceRefresh = searchParams.get('refresh') === 'true'
    const returnAll = searchParams.get('all') === 'true' // For analytics: return full list, no pagination
    const pageParam = searchParams.get('page')
    const perPageParam = searchParams.get('per_page')
    const page = pageParam ? Math.max(1, parseInt(pageParam)) : 1
    const perPage = perPageParam ? Math.max(1, Math.min(100, parseInt(perPageParam))) : 20

    // Parse all filtering query parameters
    const tab = searchParams.get('tab') || 'all'
    const search = searchParams.get('search') || undefined
    const financial = searchParams.get('financial') || undefined
    const paymentType = searchParams.get('payment') || undefined
    const channel = searchParams.get('channel') || undefined
    const courierValues = searchParams
      .getAll('courier')
      .flatMap((value) => value.split(','))
      .map((value) => value.trim())
      .filter((value) => value && value !== 'all')
    const courier = courierValues.length ? courierValues.join('\u001f') : undefined
    const pickupLocation = searchParams.get('pickup') || undefined
    const weightClass = searchParams.get('weight') || undefined
    const rtoRisk = searchParams.get('rto') || undefined
    const minPrice = searchParams.get('min_price') || undefined
    const maxPrice = searchParams.get('max_price') || undefined
    const datePreset = searchParams.get('date_preset') || undefined
    const startDate = searchParams.get('start_date') || undefined
    const endDate = searchParams.get('end_date') || undefined
    const fulfillmentValues = searchParams
      .getAll('fulfillment')
      .flatMap((value) => value.split(','))
      .map((value) => value.trim())
      .filter((value) => value && value !== 'all')
    const fulfillmentStatus = fulfillmentValues.length ? fulfillmentValues.join(',') : undefined
    const includeTest = searchParams.get('include_test') === 'true'
    const orderStatusView = searchParams.get('view') === 'order_status'
    const deliveryValues = searchParams
      .getAll('delivery')
      .flatMap((value) => value.split(','))
      .map((value) => value.trim())
      .filter((value) => value && value !== 'all')
    const deliveryStatus = deliveryValues.length ? deliveryValues.join(',') : 'all'
    const paymentValues = searchParams
      .getAll('payment_status')
      .flatMap((value) => value.split(','))
      .map((value) => value.trim())
      .filter((value) => value && value !== 'all')
    const paymentStatusUi = paymentValues.length ? paymentValues.join(',') : undefined
    const careConfirmRaw = searchParams.get('care_confirm') || searchParams.get('careConfirmSource') || 'all'
    const careConfirmSource: 'care_confirmed' | 'aisensy_confirmed' | 'all' =
      careConfirmRaw === 'care_confirmed' || careConfirmRaw === 'care'
        ? 'care_confirmed'
        : careConfirmRaw === 'aisensy_confirmed' || careConfirmRaw === 'aisensy'
          ? 'aisensy_confirmed'
          : 'all'
    const logisticsRaw = (searchParams.get('logistics') || 'all').toLowerCase()
    const logistics: 'all' | 'air_express' | 'shipway' =
      logisticsRaw === 'air_express'
        ? 'air_express'
        : logisticsRaw === 'shipway'
          ? 'shipway'
          : 'all'
    const utmFilter = (searchParams.get('utm') || 'all').toLowerCase()

    const filters = {
      tab,
      search,
      financial,
      paymentType,
      channel,
      courier,
      pickupLocation,
      weightClass,
      rtoRisk,
      minPrice,
      maxPrice,
      datePreset,
      startDate,
      endDate,
      fulfillmentStatus,
      includeTest,
      careConfirmSource,
      logistics,
    }

    // A. Serve from OrderRepository (cache or Firestore per flag)
    const now = Date.now()
    const readFromFs = OrderRepository.isOrdersReadFromFirestoreEnabled()
    const cached = await OrderRepository.getCachedOrders()
    const expiresAt = OrderRepository.getCacheExpiresAt()
    const cacheHasData = !!(cached && cached.length > 0)
    const cacheClockFresh = now < expiresAt
    // When reading Firestore, any non-empty snapshot is servable; still refresh cache in background if stale
    const sourceIsFresh = readFromFs ? cacheHasData : cacheHasData && cacheClockFresh

    // Never block list responses on Shopify — merge in background (TopBar / webhook also update cache).
    if (cacheHasData) {
      if (forceRefresh) {
        await pullLiveShopifyOrdersIntoSnapshot(50, { force: true })
      } else {
        triggerLiveShopifyPull(50)
      }
    }

    // Helper: build a paginated JSON response from current repository source
    async function serveCachedResponse(isOffline = false) {
      const { applyNotesToOrders } = require('@/src/services/orderNotesStore')
      const {
        applyCareTagsToOrders,
        hydrateCareTagsFromLocalSources,
        ensureCareTagsHydrated,
      } = require('@/src/services/careOrderTagStore') as {
        applyCareTagsToOrders: (list: any[]) => any[]
        hydrateCareTagsFromLocalSources: () => void
        ensureCareTagsHydrated: () => Promise<void>
      }
      const {
        applyCareAssignmentsToOrders,
        hydrateCareAssignmentsFromLocalSources,
        ensureCareAssignmentsHydrated,
      } = require('@/src/services/careAssignmentStore') as {
        applyCareAssignmentsToOrders: (list: any[]) => any[]
        hydrateCareAssignmentsFromLocalSources: () => void
        ensureCareAssignmentsHydrated: () => Promise<void>
      }
      // Instant: disk + memory. Firestore refresh in background (same as delivered-orders).
      hydrateCareTagsFromLocalSources()
      hydrateCareAssignmentsFromLocalSources()
      void ensureCareTagsHydrated()
      void ensureCareAssignmentsHydrated()
      const decorate = (list: any[]) =>
        applyCareAssignmentsToOrders(applyCareTagsToOrders(applyNotesToOrders(list)))

      const snapshot = (await OrderRepository.getCachedOrders()) || []
      const phoneEnrichedSource = enrichOrdersWithShiprocketPhones(snapshot)

      let airExpressIndex = null
      let shipwayIndex = null
      // Always overlay the live Aaysh docket so an admin edit shows on the orders list.
      const needAeIndex = true
      const needShipwayIndex = orderStatusView || logistics === 'shipway'
      if (needAeIndex || needShipwayIndex) {
        try {
          const loaders: Promise<void>[] = []
          if (needAeIndex) {
            loaders.push(
              import('@/src/services/orders/airExpressOrderMatch').then(async (m) => {
                airExpressIndex = await m.loadAirExpressMatchIndex()
              }),
            )
          }
          if (needShipwayIndex) {
            loaders.push(
              import('@/src/services/orders/shipwayOrderMatch').then(async (m) => {
                shipwayIndex = await m.loadShipwayMatchIndex()
              }),
            )
          }
          await Promise.all(loaders)
        } catch (e) {
          console.warn('⚠️ Logistics match index unavailable:', (e as Error)?.message || e)
        }
      }
      const shipwayKeyCount = (shipwayIndex as { keys?: Set<string> } | null)?.keys?.size ?? 0
      if (orderStatusView && needShipwayIndex && shipwayKeyCount === 0) {
        console.warn(
          '⚠️ Shipway index empty on Order Status — Not Shipped / RTO counts may be wrong. Verify SHIPWAY_EMAIL and SHIPWAY_LICENSE_KEY on this server.',
        )
      }
      const filtersWithAe = { ...filters, airExpressIndex, shipwayIndex }

      if (orderStatusView && !returnAll) {
        const statusFilters = {
          ...filtersWithAe,
          deliveryStatus: deliveryStatus as any,
          fulfillmentStatusUi: fulfillmentStatus,
          paymentStatusUi: paymentStatusUi || paymentType,
        }
        let utmOrderIds: Set<string> | undefined
        if (utmFilter !== 'all') {
          const candidates = await OrderRepository.getOrderStatusPaginated(
            1,
            0,
            statusFilters,
            phoneEnrichedSource,
          )
          const shopifyIds = candidates.orders
            .filter((order) => order?.source !== 'shiprocket')
            .map((order) => String(order.id))
          const { fetchOrderConversions } = await import(
            '@/src/services/orders/shopifyCustomerJourney'
          )
          const conversions = await fetchOrderConversions(shopifyIds)
          utmOrderIds = new Set()
          for (const [id, conversion] of Object.entries(conversions)) {
            if (!conversion || conversion.ready === false) continue
            const source = conversion.statusLabel.toLowerCase()
            const matches =
              (utmFilter === 'has_utm' && conversion.viaUtm) ||
              (utmFilter === 'no_utm' && !conversion.viaUtm) ||
              (utmFilter.startsWith('source:') &&
                conversion.viaUtm &&
                source === utmFilter.slice('source:'.length))
            if (matches) utmOrderIds.add(id)
          }
        }
        const result = await OrderRepository.getOrderStatusPaginated(page, perPage, {
          ...statusFilters,
          utmOrderIds,
        }, phoneEnrichedSource)
        return NextResponse.json(
          {
            orders: decorate(result.orders),
            pagination: {
              page: result.page,
              per_page: result.perPage,
              total: result.total,
              total_pages: result.totalPages,
            },
            summary: result.summary,
            couriers: result.couriers,
            channelBreakdown: result.channelBreakdown,
            isOffline,
            syncing: false,
          },
          { status: 200 },
        )
      }

      const tabCounts = await OrderRepository.computeTabCounts(filtersWithAe)

      if (returnAll) {
        // Analytics mode: return ALL matching orders, no pagination
        const allOrders = decorate(
          await OrderRepository.getCachedOrdersFiltered(filtersWithAe, phoneEnrichedSource),
        )
        const total = allOrders.length
        return NextResponse.json(
          {
            orders: allOrders,
            pagination: { page: 1, per_page: total, total, total_pages: 1 },
            tabCounts,
            isOffline,
            syncing: false,
          },
          { status: 200 },
        )
      }

      const { orders: pageOrders, total } = await OrderRepository.getCachedOrdersPage(
        page,
        perPage,
        filtersWithAe,
        phoneEnrichedSource,
      )
      const totalPages = Math.ceil(total / perPage) || 1
      const paginatedSlice = decorate(pageOrders)

      return NextResponse.json(
        {
          orders: paginatedSlice,
          pagination: { page, per_page: perPage, total, total_pages: totalPages },
          tabCounts,
          isOffline,
          syncing: false,
        },
        { status: 200 },
      )
    }

    // Helper: kick off background sync (fire-and-forget, never blocks response)
    function triggerBackgroundSync() {
      if (OrderRepository.getActiveFetchPromise()) return // Already syncing

      const syncPromise = (async () => {
        try {
          const shopifyPromise = fetchAllShopifyOrders()
          const shiprocketPromise = getAllShiprocketOrders()
          const testPromise = (async () => {
            try {
              const { getAllTestOrderIds } = require('@/src/services/firestore.service')
              return await getAllTestOrderIds()
            } catch {
              return new Set<string>()
            }
          })()

          // Seed cache as soon as Shopify returns so the UI is never stuck waiting on Shiprocket
          const shopifyOrders = await shopifyPromise
          const existing = await OrderRepository.getCachedOrders()
          if ((!existing || existing.length === 0) && shopifyOrders.length > 0) {
            OrderRepository.setCachedOrders(
              shopifyOrders.map((o: any) => ({ ...o, is_test_order: o.is_test_order === true })),
              Date.now() + 60 * 1000,
            )
            console.log(`⚡ Early cache seeded with ${shopifyOrders.length} Shopify orders (Shiprocket still loading)`)
          }

          const [shiprocketOrders, testOrderIds] = await Promise.all([shiprocketPromise, testPromise])

        if (!shiprocketOrders || shiprocketOrders.length === 0) {
          console.warn(
            '⚠️ Shiprocket returned 0 orders — Shopify cache will lack payment_method/status enrichment. Check date filters / Shiprocket API.',
          )
        }

        // Map Shopify orders for rapid deduplication lookup (shared helper)
        const shopifyMap = buildShopifyOrderLookupMap(shopifyOrders)

        // Match Shiprocket orders to enrich matched Shopify orders and extract custom ones
        const customOrders: any[] = []
        const existingCachedOrders = (await OrderRepository.getCachedOrders()) || []
        const existingById = new Map(existingCachedOrders.map((o: any) => [String(o.id), o]))
        const phoneIndexSource = [...shopifyOrders, ...existingCachedOrders]
        const nameZipIndex = buildNameZipPhoneIndex(phoneIndexSource)
        const nameOnlyIndex = buildCustomerNamePhoneIndex(phoneIndexSource)
        const shiprocketPhoneCtx = { shopifyMap, nameZipIndex, nameOnlyIndex, existingById }

        shiprocketOrders.forEach((srOrder) => {
          const matchedShopify = matchShiprocketToShopify(srOrder, shopifyMap)
          const logistics = extractShiprocketLogistics(srOrder)

          const tracking_number = logistics.tracking_number
          const shipment_status = logistics.shipment_status
          const shipment_status_reason = logistics.shipment_status_reason
          const srStatus = logistics.srStatus.toLowerCase()
          const srCreatedAt = logistics.srCreatedAt
          const srDeliveredAt = logistics.srDeliveredAt
          const srUpdatedAt = logistics.srUpdatedAt
          const isSrCancelled = logistics.isSrCancelled

          const srPaymentRaw = String(srOrder.payment_method || '').toLowerCase().trim()
          const srIsCod = srPaymentRaw.includes('cod')
          const srPaymentMethod = srIsCod ? 'cod' : (srPaymentRaw ? 'prepaid' : null)

          if (matchedShopify) {
            // Always stamp Shiprocket payment method — Shopify marks COD as "paid" after collection
            if (srPaymentMethod) {
              matchedShopify.payment_method = srPaymentMethod
            }

            if (isSrCancelled) {
              matchedShopify.cancelled_at =
                matchedShopify.cancelled_at || srUpdatedAt || new Date().toISOString()
              if (!matchedShopify.financial_status || matchedShopify.financial_status === 'paid') {
                matchedShopify.financial_status = 'voided'
              }
            }

            // Enrich logistics from Shiprocket whenever we have status and/or AWB
            if (logistics.enrichmentFulfillment) {
              const enrichmentFulfillment = {
                ...logistics.enrichmentFulfillment,
                created_at: srCreatedAt || matchedShopify.created_at,
              }
              if (shipment_status && shipment_status !== 'cancelled') {
                matchedShopify.fulfillment_status = 'fulfilled'
              }
              matchedShopify.fulfillments = [enrichmentFulfillment]
            }

            matchedShopify.source = matchedShopify.source || 'shopify'
            matchedShopify.shiprocket_order_id = logistics.shiprocket_order_id
            matchedShopify.shiprocket_meta = logistics.shiprocket_meta
          } else {
            const financial_status = isSrCancelled ? 'voided' : (srIsCod ? 'pending' : 'paid')
            const cancelled_at = isSrCancelled ? (srUpdatedAt || new Date().toISOString()) : null

            const enrichFulfillment = logistics.enrichmentFulfillment
              ? [{
                  ...logistics.enrichmentFulfillment,
                  shipment_status_reason: isSrCancelled ? null : shipment_status_reason,
                  created_at: srCreatedAt || new Date().toISOString(),
                }]
              : []

            const srPhone = resolveShiprocketOrderPhone(srOrder, shiprocketPhoneCtx)

            const formattedCustomOrder = {
              id: srOrder.id,
              name: srOrder.channel_order_id ? (srOrder.channel_order_id.startsWith('#') ? srOrder.channel_order_id : '#' + srOrder.channel_order_id) : `#SR-${srOrder.id}`,
              created_at: srCreatedAt || new Date().toISOString(),
              financial_status,
              payment_method: srPaymentMethod || (srIsCod ? 'cod' : 'prepaid'),
              cancelled_at,
              fulfillment_status: (shipment_status && shipment_status !== 'cancelled') || tracking_number ? 'fulfilled' : null,
              total_price: String(srOrder.total || '0'),
              currency: 'INR',
              customer: {
                first_name: srOrder.customer_name || srOrder.billing_customer_name || 'Manual Customer',
                last_name: srOrder.billing_last_name || '',
                email: srOrder.customer_email || srOrder.billing_email || '',
                phone: srPhone,
              },
              shipping_address: {
                first_name: srOrder.customer_name || srOrder.billing_customer_name || 'Manual Customer',
                last_name: srOrder.billing_last_name || '',
                address1: srOrder.customer_address || srOrder.billing_address || '',
                address2: srOrder.customer_address_2 || srOrder.billing_address_2 || '',
                city: srOrder.customer_city || srOrder.billing_city || '',
                province: srOrder.customer_state || srOrder.billing_state || '',
                country: srOrder.customer_country || srOrder.billing_country || 'India',
                zip: srOrder.customer_pincode || srOrder.billing_pincode || '',
                phone: srPhone,
              },
              line_items: (srOrder.products || []).map((p: any) => ({
                id: p.id || Math.floor(Math.random() * 100000),
                title: p.name || 'Custom Product',
                variant_title: null,
                sku: p.channel_sku || p.sku || '',
                quantity: p.quantity || 1,
                price: String(p.price || '0'),
                total_discount: String(p.discount || '0'),
                fulfillment_status: null,
              })),
              fulfillments: enrichFulfillment,
              source: 'shiprocket',
              shiprocket_order_id: logistics.shiprocket_order_id,
              shiprocket_meta: {
                ...logistics.shiprocket_meta,
                ...(srPhone ? { customer_phone_unmasked: srPhone } : {}),
              },
            }

            customOrders.push(formattedCustomOrder)
          }
        })

        const combinedOrders = shopifyOrders.concat(customOrders)

        // Preserve any orders that were manually injected (e.g. freshly cloned orders)
        // that Shiprocket hasn't propagated yet in its listing API
        const existingCache = existingCachedOrders
        if (Array.isArray(existingCache) && existingCache.length > 0) {
          const combinedIds = new Set(combinedOrders.map((o: any) => String(o.id)))
          const orphaned = existingCache.filter((o: any) => !combinedIds.has(String(o.id)))
          if (orphaned.length > 0) {
            console.log(`ℹ️ Preserving ${orphaned.length} injected order(s) not yet in Shiprocket sync`)
            combinedOrders.push(...orphaned)
          }

          // If Shiprocket returned nothing, keep prior payment_method + fulfillment enrichment
          if (shiprocketOrders.length === 0) {
            const prevById = new Map(existingCache.map((o: any) => [String(o.id), o]))
            const prevByName = new Map(
              existingCache.map((o: any) => [String(o.name || '').replace(/^#/, '').trim().toLowerCase(), o]),
            )
            for (const order of combinedOrders) {
              const prev =
                prevById.get(String(order.id)) ||
                prevByName.get(String(order.name || '').replace(/^#/, '').trim().toLowerCase())
              if (!prev) continue
              if (!order.payment_method && prev.payment_method) order.payment_method = prev.payment_method
              if ((!order.fulfillments || order.fulfillments.length === 0) && prev.fulfillments?.length) {
                order.fulfillments = prev.fulfillments
                order.fulfillment_status = prev.fulfillment_status || order.fulfillment_status
              }
            }
          }
        }

        const phoneEnriched = enrichOrdersWithShiprocketPhones(
          combinedOrders.map((o: any) => {
            const isTest = o.test === true || testOrderIds.has(String(o.id))
            return {
              ...o,
              is_test_order: isTest,
            }
          }),
        )
        const { stampLiveLogisticsOntoOrders } = await import('@/src/services/ordersCache')
        const enrichedOrders = await stampLiveLogisticsOntoOrders(phoneEnriched)

        // Short TTL if Shiprocket failed so the next request re-syncs quickly with a working fetch
        const ttl = shiprocketOrders.length === 0 ? 30 * 1000 : OrderRepository.CACHE_TTL_MS
        OrderRepository.setCachedOrders(enrichedOrders, Date.now() + ttl)

        // Proactively scan for delivered orders to trigger post-delivery WhatsApp journeys
        try {
          const { checkAndTriggerDeliveryJourneys } = require('@/src/services/customerJourney.service')
          checkAndTriggerDeliveryJourneys(enrichedOrders).catch((err: any) =>
            console.error('⚠️ Failed to check/trigger post-delivery journeys:', err)
          )
        } catch (e) {
          console.error('⚠️ Failed to load post-delivery journey trigger:', e)
        }

        // COD care-task generation (confirmation + delivered follow-ups).
        // RTO orders stay in the dashboard; they do not send email alerts.
        void (async () => {
          try {
            const { processOrdersForCareTasks } = require('@/src/services/careTasks/generator')
            await processOrdersForCareTasks(enrichedOrders)
          } catch (e: any) {
            console.error('⚠️ Failed to process care tasks:', e?.message || e)
          }
        })()

        console.log(`✅ Background sync complete: ${combinedOrders.length} orders cached`)
        } catch (err: any) {
          console.warn('Background sync failed:', err?.message || err)
        } finally {
          OrderRepository.setActiveFetchPromise(null)
        }
      })()

      OrderRepository.setActiveFetchPromise(syncPromise)
    }

    // ─── Force refresh: re-sync in background but never blank the UI if we have data ───
    if (forceRefresh) {
      OrderRepository.expireFirestoreOrdersSnapshot()
      triggerBackgroundSync()
      // Order Status summary cards need Shiprocket + Shipway enrichment — wait for merge.
      if (orderStatusView) {
        const active = OrderRepository.getActiveFetchPromise()
        if (active) {
          try {
            await active
          } catch {
            // serve best-effort snapshot below
          }
        }
      }
      if (cacheHasData) return serveCachedResponse()
      return NextResponse.json(
        {
          orders: [],
          pagination: { page, per_page: perPage, total: 0, total_pages: 0 },
          tabCounts: { new: 0, ready_to_ship: 0, pickups_manifests: 0, in_transit: 0, delivered: 0, rto: 0, cancelled: 0, all: 0 },
          isOffline: false,
          syncing: true,
        },
        { status: 200 },
      )
    }

    // ─── FAST PATH A: Source is fresh → serve instantly ───
    if (sourceIsFresh) {
      triggerLiveShopifyPull(50)
      // Keep rollback cache warm, but only occasionally (avoid Shiprocket stampede)
      if (readFromFs && !cacheClockFresh) {
        const lastBg = (globalThis as any).__ordersBgSyncAt || 0
        if (Date.now() - lastBg > 5 * 60 * 1000) {
          ;(globalThis as any).__ordersBgSyncAt = Date.now()
          triggerBackgroundSync()
        }
      }
      return serveCachedResponse()
    }

    // ─── FAST PATH B: Cache exists but is stale → serve stale immediately + refresh in background ───
    if (cacheHasData) {
      triggerLiveShopifyPull(50)
      triggerBackgroundSync() // Fire-and-forget, does NOT block
      return serveCachedResponse() // Serve stale data instantly
    }

    // ─── PATH C: Cache is completely empty (cold start / first boot) ───
    // Kick off background sync and return a "syncing" response so the frontend can retry in 2s
    triggerBackgroundSync()

    return NextResponse.json(
      {
        orders: [],
        pagination: { page, per_page: perPage, total: 0, total_pages: 0 },
        tabCounts: { new: 0, ready_to_ship: 0, pickups_manifests: 0, in_transit: 0, delivered: 0, rto: 0, cancelled: 0, all: 0 },
        isOffline: false,
        syncing: true,
      },
      { status: 200 },
    )
  } catch (error: any) {
    console.error('Error fetching Shopify orders:', error)
    return NextResponse.json(
      {
        error: error.message || 'Failed to fetch Shopify orders',
      },
      { status: 500 },
    )
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { ids } = await req.json()
    if (!Array.isArray(ids) || ids.length === 0) {
      return NextResponse.json({ error: 'No order IDs supplied' }, { status: 400 })
    }

    // Extract session for audit attribution
    let auditEmail = 'unknown'
    let auditRole = 'unknown'
    let auditUserId = 'unknown'
    try {
      const { optionalAuth } = require('@/src/services/auth')
      const session = await optionalAuth(req)
      if (session) {
        auditEmail = session.email || 'unknown'
        auditRole = session.role || 'unknown'
        auditUserId = session.id || 'unknown'
      }
    } catch { }

    const results = await Promise.allSettled(
      ids.map(async (id) => {
        const cachedOrder = await OrderRepository.getCachedOrderById(id)
        const isShiprocket = cachedOrder?.source === 'shiprocket'

        if (isShiprocket) {
          try {
            await cancelShiprocketOrder(Number(id))
          } catch (err: any) {
            console.warn(`Failed to cancel Shiprocket order ${id}:`, err)
          }
          OrderRepository.cancelOrderInCache(id)
          return { id, success: true, source: 'shiprocket' }
        }

        // Shopify order
        if (!SHOP_DOMAIN || !ADMIN_TOKEN) {
          throw new Error('Shopify credentials are not configured.')
        }

        // Cancel order on Shopify
        const cancelRes = await fetch(`https://${SHOP_DOMAIN}/admin/api/${API_VERSION}/orders/${id}/cancel.json`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Shopify-Access-Token': ADMIN_TOKEN,
          },
        })

        if (!cancelRes.ok) {
          const text = await cancelRes.text().catch(() => '')
          // 422 means already cancelled
          if (cancelRes.status !== 422) {
            throw new Error(`Shopify cancel failed: ${cancelRes.status} ${text}`)
          }
        }

        OrderRepository.cancelOrderInCache(id)
        return { id, success: true, source: 'shopify' }
      })
    )

    const summary = results.map((r, index) => {
      if (r.status === 'fulfilled') return r.value
      return { id: ids[index], success: false, error: r.reason?.message || 'Unknown error' }
    })

    // Fire-and-forget audit log for order cancellation(s)
    try {
      const { logAction } = require('@/src/services/auditLogService')
      const actionType = ids.length > 1 ? 'BULK_ORDER_CANCEL' : 'ORDER_CANCEL'
      const orderNames = await Promise.all(
        ids.map(async (id: any) => {
          const cached = await OrderRepository.getCachedOrderById(id)
          return cached?.name || `#${id}`
        }),
      )
      logAction({
        userId: auditUserId,
        userEmail: auditEmail,
        userRole: auditRole,
        actionType,
        description: `Cancelled ${ids.length} order(s): ${orderNames.join(', ')}`,
        module: 'orders',
        status: 'success',
        details: { orderIds: ids, results: summary },
        req,
      })
    } catch { }

    return NextResponse.json({ success: true, results: summary }, { status: 200 })
  } catch (error: any) {
    console.error('Error in bulk cancel orders:', error)
    return NextResponse.json(
      { error: error.message || 'Failed to bulk cancel orders' },
      { status: 500 },
    )
  }
}

