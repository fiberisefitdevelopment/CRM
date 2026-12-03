/**
 * Pull Air Express + Shipway statuses and write them onto .orders-cache.json.
 * The Shopify/Shiprocket sync only stored Shiprocket, so Air Express orders
 * stayed Not Shipped in the cache.
 *
 *   npx tsx scripts/sync-courier-status-into-cache.ts
 */
import dotenv from 'dotenv'
import path from 'path'

dotenv.config({ path: path.join(process.cwd(), '.env') })
dotenv.config({ path: path.join(process.cwd(), '.env.local') })

async function main() {
  const { CACHE_TTL_MS, getCachedOrders, setCachedOrders, stampLiveLogisticsOntoOrders } =
    await import('../src/services/ordersCache')
  const { normalizeShipmentStatus } = await import('../src/utils/orderTimeline')

  const orders = getCachedOrders() || []
  if (!orders.length) throw new Error('Orders cache is empty')

  const before: Record<string, number> = {}
  for (const order of orders) {
    const status = normalizeShipmentStatus(order)
    before[status] = (before[status] || 0) + 1
  }

  const stamped = await stampLiveLogisticsOntoOrders(orders)
  setCachedOrders(stamped, Date.now() + CACHE_TTL_MS)

  const after: Record<string, number> = {}
  let airExpress = 0
  let shipway = 0
  for (const order of stamped) {
    const status = normalizeShipmentStatus(order)
    after[status] = (after[status] || 0) + 1
    if (order.logistics === 'air_express' || order.airExpressOrderId) airExpress++
    if (order.logistics === 'shipway' || order.shipwayOrderId) shipway++
  }

  console.log(`Orders: ${stamped.length}`)
  console.log(`Linked Air Express: ${airExpress}`)
  console.log(`Linked Shipway: ${shipway}`)
  console.log('Status before:', before)
  console.log('Status after:', after)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
