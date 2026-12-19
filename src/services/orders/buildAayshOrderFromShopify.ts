import type { AayshCreateOrderPayload } from '@/src/services/aayshExpressClient'
import { matchShippingEntry, type ShippingCatalogEntry } from '@/src/services/productShippingCatalog'
import { isCodOrder } from '@/src/utils/orderPayment'

function cleanOrderName(name?: string | null): string {
  return String(name || '')
    .replace(/^#/, '')
    .trim()
}

function resolveAddress(order: any) {
  const shipping = order.shipping_address || {}
  const billing = order.billing_address || {}
  const fallback = order.customer?.default_address || {}
  return {
    firstName:
      shipping.first_name ||
      order.customer?.first_name ||
      billing.first_name ||
      fallback.first_name ||
      'Guest',
    lastName:
      shipping.last_name ||
      order.customer?.last_name ||
      billing.last_name ||
      fallback.last_name ||
      '',
    address1: shipping.address1 || billing.address1 || fallback.address1 || 'N/A',
    address2: shipping.address2 || billing.address2 || fallback.address2 || '',
    city: shipping.city || billing.city || fallback.city || 'Mumbai',
    province: shipping.province || billing.province || fallback.province || 'Maharashtra',
    zip: String(shipping.zip || billing.zip || fallback.zip || '400001')
      .replace(/\D/g, '')
      .slice(0, 6) || '400001',
    country: shipping.country || billing.country || fallback.country || 'India',
    phone: String(
      order.customer?.phone || shipping.phone || billing.phone || fallback.phone || '',
    )
      .replace(/[^0-9]/g, '')
      .slice(-10) || '9999999999',
  }
}

export type AayshShipLine = {
  title: string
  sku: string
  quantity: number
  price: string
  /** Shopify grams for one unit. 0 when the product has no weight. */
  grams: number
  variantId?: number | null
  catalogNote?: string
}

export type AayshShipPackageInput = {
  weight: number
  length: number
  breadth: number
  height: number
  items: Array<Pick<AayshShipLine, 'title' | 'sku' | 'quantity' | 'price'>>
}

const DEFAULT_WEIGHT_KG = 0.45
const DEFAULT_LENGTH_CM = 15
const DEFAULT_BREADTH_CM = 10
const DEFAULT_HEIGHT_CM = 5

function lineQuantity(value: unknown): number {
  const qty = Math.floor(Number(value))
  return Number.isFinite(qty) && qty > 0 ? qty : 1
}

function measureText(weightKg: number | null, lengthCm: number | null, breadthCm: number | null, heightCm: number | null) {
  const weight = weightKg != null && weightKg > 0 ? `${weightKg} kg` : 'weight not set'
  const size =
    lengthCm && breadthCm && heightCm ? `${lengthCm}×${breadthCm}×${heightCm} cm` : 'size not set'
  return `Catalog · ${weight} · ${size}`
}

export function suggestAayshShipPackage(
  order: any,
  catalog?: ShippingCatalogEntry[] | null,
): {
  weightKg: number | null
  length: number | null
  breadth: number | null
  height: number | null
  weightFromProducts: boolean
  missingProductWeight: boolean
  missingDimensions: boolean
  packageSource: 'catalog' | 'shopify' | 'default'
  items: AayshShipLine[]
} {
  const raw = Array.isArray(order?.line_items) ? order.line_items : []
  const useCatalog = Array.isArray(catalog)
  const base = raw.length
    ? raw
    : [
        {
          title: 'Order items',
          sku: '',
          quantity: 1,
          price: String(order?.total_price ?? '0'),
          grams: 0,
        },
      ]

  let weight = 0
  let usedCatalog = false
  let usedShopify = false
  let missingProductWeight = false
  const boxes: Array<{ length: number; breadth: number; height: number }> = []
  let missingDimensions = false

  const items: AayshShipLine[] = base.map((item: any) => {
    const quantity = lineQuantity(item?.quantity)
    const grams = Math.max(0, Number(item?.grams) || 0)
    const spec = useCatalog
      ? matchShippingEntry(
          {
            title: `${item?.title || ''} ${item?.variant_title || ''} ${item?.name || ''}`,
            sku: item?.sku,
            variant_id: item?.variant_id || item?.variantId,
          },
          catalog,
        )
      : null
    if (spec?.weightKg != null && spec.weightKg > 0) {
      weight += spec.weightKg * quantity
      usedCatalog = true
    } else if (grams > 0) {
      weight += (grams * quantity) / 1000
      usedShopify = true
    } else {
      missingProductWeight = true
    }
    if (spec?.lengthCm && spec.breadthCm && spec.heightCm) {
      boxes.push({ length: spec.lengthCm, breadth: spec.breadthCm, height: spec.heightCm })
    } else if (useCatalog) {
      missingDimensions = true
    }
    return {
      title: String(item?.title || 'Product').trim() || 'Product',
      sku: String(item?.sku || '').trim(),
      quantity,
      price: String(item?.price ?? '0'),
      grams,
      variantId: Number(item?.variant_id || item?.variantId || 0) || null,
      catalogNote: spec
        ? measureText(spec.weightKg, spec.lengthCm, spec.breadthCm, spec.heightCm)
        : undefined,
    }
  })

  const weightFromProducts = usedCatalog || usedShopify
  const packageSource: 'catalog' | 'shopify' | 'default' = usedCatalog
    ? 'catalog'
    : usedShopify
      ? 'shopify'
      : 'default'
  const length = boxes.length && !missingDimensions ? Math.max(...boxes.map((box) => box.length)) : useCatalog ? null : DEFAULT_LENGTH_CM
  const breadth = boxes.length && !missingDimensions ? Math.max(...boxes.map((box) => box.breadth)) : useCatalog ? null : DEFAULT_BREADTH_CM
  const height = boxes.length && !missingDimensions ? Math.max(...boxes.map((box) => box.height)) : useCatalog ? null : DEFAULT_HEIGHT_CM

  return {
    weightKg: weightFromProducts ? Math.round(weight * 1000) / 1000 : useCatalog && missingProductWeight ? null : DEFAULT_WEIGHT_KG,
    length,
    breadth,
    height,
    weightFromProducts: weightFromProducts || (!useCatalog && weight > 0),
    missingProductWeight,
    missingDimensions: useCatalog ? length == null || breadth == null || height == null : false,
    packageSource: weightFromProducts || !useCatalog ? packageSource : 'default',
    items,
  }
}

/**
 * Build Aaysh create-order payload from a cached CRM order.
 * Sends both Shopify-shaped fields AND legacy snake_case so older Aaysh backends still map address.
 * `pkg` is the reviewed package from the ship dialog. Without it, weight comes from Shopify grams.
 */
export function buildAayshOrderFromShopify(
  order: any,
  pickupLocation?: string,
  pkg?: AayshShipPackageInput | null,
): AayshCreateOrderPayload & Record<string, unknown> {
  const channelOrderId = cleanOrderName(order.name)
  const addr = resolveAddress(order)
  const payment = isCodOrder(order) ? 'cod' : 'paid'
  const suggested = suggestAayshShipPackage(order)
  const sourceItems = pkg?.items?.length ? pkg.items : suggested.items

  const lineItems = sourceItems.map((item, index) => ({
    title: String(item.title || 'Product').trim() || 'Product',
    sku: String(item.sku || '').trim(),
    quantity: lineQuantity(item.quantity),
    price: String(item.price ?? suggested.items[index]?.price ?? '0'),
    discount: Number(order?.line_items?.[index]?.total_discount || 0),
    tax: 0,
    hsn: '',
  }))

  const fallbackItems = lineItems

  const pickup =
    pickupLocation ||
    process.env.AAYSH_EXPRESS_PICKUP_LOCATION?.trim() ||
    'Primary'

  return {
    // Shopify schema
    email: order.customer?.email || undefined,
    phone: addr.phone,
    note: `Shipped from CRM Orders · ${order.name || channelOrderId}`,
    tags: ['crm-ship', payment === 'cod' ? 'cod' : 'prepaid'],
    payment,
    shipping: {
      firstName: addr.firstName,
      lastName: addr.lastName,
      phone: addr.phone,
      address1: addr.address1,
      address2: addr.address2,
      city: addr.city,
      province: addr.province,
      zip: addr.zip,
      country: addr.country,
    },
    lineItems: fallbackItems,
    pickup_location: pickup,
    order_id: channelOrderId,
    order_date: (order.created_at || new Date().toISOString()).slice(0, 10),
    weight: pkg && Number(pkg.weight) > 0 ? Number(pkg.weight) : suggested.weightKg ?? DEFAULT_WEIGHT_KG,
    length: pkg && Number(pkg.length) > 0 ? Number(pkg.length) : suggested.length ?? DEFAULT_LENGTH_CM,
    breadth: pkg && Number(pkg.breadth) > 0 ? Number(pkg.breadth) : suggested.breadth ?? DEFAULT_BREADTH_CM,
    height: pkg && Number(pkg.height) > 0 ? Number(pkg.height) : suggested.height ?? DEFAULT_HEIGHT_CM,
    shipping_charges: 0,

    // Legacy Aaysh fields (production backends that ignore shipping.*)
    payment_method: payment === 'cod' ? 'COD' : 'Prepaid',
    billing_customer_name: addr.firstName,
    billing_last_name: addr.lastName,
    billing_address: addr.address1,
    billing_address_2: addr.address2,
    billing_city: addr.city,
    billing_state: addr.province,
    billing_pincode: addr.zip,
    billing_country: addr.country,
    billing_email: order.customer?.email || '',
    billing_phone: addr.phone,
    comment: `Shipped from CRM Orders · ${order.name || channelOrderId}`,
    order_items: fallbackItems.map((item: {
      title: string
      sku: string
      quantity: number
      price: string
      discount: number
      tax: number
      hsn: string
    }) => ({
      name: item.title,
      sku: item.sku,
      units: item.quantity,
      selling_price: Number(item.price) || 0,
      discount: item.discount || 0,
      tax: item.tax || 0,
      hsn: item.hsn || '',
    })),
  }
}

export function defaultAayshPickupSchedule() {
  const pickup = new Date()
  pickup.setDate(pickup.getDate() + 1)
  pickup.setHours(0, 0, 0, 0)
  return {
    pickupDate: pickup.toISOString(),
    pickupTime: '11:00 AM',
  }
}
