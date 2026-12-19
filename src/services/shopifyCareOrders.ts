/**
 * Shopify Admin helpers for care executives creating orders from the CRM.
 * Uses Draft Orders → complete (COD = payment pending).
 */

import {
  couponTag,
  customDraftDiscount,
  discountFromPriceRule,
  type CareOrderDiscount,
  type PricedCareLine,
  type ResolvedCareDiscount,
} from '@/src/services/careOrderDiscount'

const SHOP_DOMAIN = process.env.NEXT_PUBLIC_SHOPIFY_SHOP_DOMAIN
const ADMIN_TOKEN = process.env.SHOPIFY_ADMIN_ACCESS_TOKEN
const API_VERSION = process.env.NEXT_PUBLIC_SHOPIFY_API_VERSION || '2024-01'

export type ShopifyCatalogVariant = {
  id: number
  productId: number
  productTitle: string
  title: string
  sku: string
  price: string
  available: boolean
  /** Shopify product status: active | draft | archived | unlisted */
  status?: string
  listed?: boolean
}

export type CreateShopifyOrderLineItem = {
  variantId?: number | null
  title?: string
  quantity: number
  price?: string
}

export type CreateShopifyOrderAddress = {
  firstName: string
  lastName?: string
  phone: string
  address1: string
  address2?: string
  city: string
  province: string
  zip: string
  country?: string
}

export function parseShopifyTags(order: any): string[] {
  const raw = order?.tags
  if (Array.isArray(raw)) {
    return raw.map((t) => String(t || '').trim()).filter(Boolean)
  }
  return String(raw || '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
}

export function isCareCreatedShopifyOrder(order: any): boolean {
  const tags = parseShopifyTags(order).map((t) => t.toLowerCase())
  if (tags.includes('care-created')) return true
  if (tags.some((t) => t.startsWith('care:') && t !== 'care-created')) return true
  return /created by care:/i.test(String(order?.note || ''))
}

export function careCreatedByEmail(order: any): string | null {
  const tags = parseShopifyTags(order)
  const tagged = tags.find((t) => {
    const lower = t.toLowerCase()
    return lower.startsWith('care:') && lower !== 'care-created'
  })
  if (tagged) return tagged.slice(tagged.indexOf(':') + 1).trim().toLowerCase() || null
  const match = String(order?.note || '').match(/created by care:\s*(\S+)/i)
  return match?.[1]?.trim().toLowerCase() || null
}

export type CreateShopifyOrderInput = {
  email?: string | null
  phone: string
  note?: string | null
  tags?: string[]
  payment: 'cod' | 'paid'
  shipping: CreateShopifyOrderAddress
  billing?: CreateShopifyOrderAddress | null
  lineItems: CreateShopifyOrderLineItem[]
  createdByEmail?: string | null
  discount?: CareOrderDiscount | null
}

function assertShopifyConfigured() {
  if (!SHOP_DOMAIN || !ADMIN_TOKEN) {
    const err = new Error(
      'Shopify credentials are not configured. Set NEXT_PUBLIC_SHOPIFY_SHOP_DOMAIN and SHOPIFY_ADMIN_ACCESS_TOKEN.',
    ) as Error & { status: number }
    err.status = 500
    throw err
  }
}

async function shopifyFetch(path: string, init?: RequestInit) {
  assertShopifyConfigured()
  const url = `https://${SHOP_DOMAIN}/admin/api/${API_VERSION}${path}`
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      'X-Shopify-Access-Token': ADMIN_TOKEN!,
      ...(init?.headers || {}),
    },
  })
  const text = await res.text().catch(() => '')
  let json: any = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {
    json = null
  }
  if (!res.ok) {
    const msg =
      json?.errors
        ? typeof json.errors === 'string'
          ? json.errors
          : JSON.stringify(json.errors)
        : text || `Shopify request failed (${res.status})`
    const err = new Error(msg) as Error & { status: number }
    err.status = res.status >= 400 && res.status < 600 ? res.status : 502
    throw err
  }
  return json
}

export type ShopifyCancelFields = {
  cancelled_at: string | null
  cancel_reason: string | null
  financial_status: string | null
  fulfillment_status: string | null
}

/** Live cancel fields from Shopify — CRM cache often still shows pending after cancel. */
export async function getShopifyCancelFieldsByIds(
  ids: Array<string | number>,
): Promise<Map<string, ShopifyCancelFields>> {
  const unique = [...new Set(ids.map((id) => String(id)).filter(Boolean))]
  const byId = new Map<string, ShopifyCancelFields>()
  if (!unique.length) return byId

  for (let i = 0; i < unique.length; i += 50) {
    const chunk = unique.slice(i, i + 50)
    try {
      const json = await shopifyFetch(
        `/orders.json?ids=${chunk.join(',')}&status=any&fields=id,cancelled_at,cancel_reason,financial_status,fulfillment_status`,
      )
      for (const o of json?.orders || []) {
        if (!o?.id) continue
        byId.set(String(o.id), {
          cancelled_at: o.cancelled_at || null,
          cancel_reason: o.cancel_reason || null,
          financial_status: o.financial_status || null,
          fulfillment_status: o.fulfillment_status || null,
        })
      }
    } catch {
      // keep whatever we already have
    }
  }
  return byId
}

let productsCache: { at: number; variants: ShopifyCatalogVariant[] } | null = null
const PRODUCTS_TTL_MS = 2 * 60 * 1000
const GRAPHQL_VERSION = '2024-10'

function gidNum(gid: string | number | null | undefined): number {
  const raw = String(gid || '')
  const match = raw.match(/(\d+)\s*$/)
  return Number(match?.[1] || raw || 0)
}

function mapRestProduct(p: any, listedHint?: boolean): ShopifyCatalogVariant[] {
  const status = String(p.status || 'active').toLowerCase()
  const listed =
    listedHint ??
    (status !== 'unlisted' && status !== 'draft' && Boolean(p.published_at))
  return (p.variants || []).map((v: any) => ({
    id: Number(v.id),
    productId: Number(p.id),
    productTitle: String(p.title || ''),
    title: String(v.title || 'Default'),
    sku: String(v.sku || ''),
    price: String(v.price || '0'),
    available: v.inventory_management ? Number(v.inventory_quantity || 0) > 0 : true,
    status,
    listed,
  }))
}

async function fetchRestCatalog(status: string): Promise<ShopifyCatalogVariant[]> {
  const variants: ShopifyCatalogVariant[] = []
  let nextUrl: string | null =
    `https://${SHOP_DOMAIN}/admin/api/${API_VERSION}/products.json?limit=250&status=${encodeURIComponent(status)}&published_status=any`
  let pages = 0
  while (nextUrl && pages < 20) {
    pages += 1
    const res = await fetch(nextUrl, {
      headers: {
        'Content-Type': 'application/json',
        'X-Shopify-Access-Token': ADMIN_TOKEN!,
      },
      cache: 'no-store',
    })
    const text = await res.text().catch(() => '')
    if (!res.ok) {
      const err = new Error(text || `Failed to load products (${res.status})`) as Error & {
        status: number
      }
      err.status = res.status
      throw err
    }
    let json: any = { products: [] }
    try {
      json = text.trim() ? JSON.parse(text) : { products: [] }
    } catch {
      json = { products: [] }
    }
    for (const p of json.products || []) {
      variants.push(...mapRestProduct(p))
    }
    const linkHeader: string = res.headers.get('link') || res.headers.get('Link') || ''
    const match = linkHeader.match(/<([^>]+)>;\s*rel="next"/)
    nextUrl = match?.[1] || null
  }
  return variants
}

async function fetchGraphqlCatalog(includeArchived = false): Promise<ShopifyCatalogVariant[] | null> {
  const productQuery = includeArchived ? '' : '-status:archived'
  const query = `
    query CareCatalog($cursor: String, $query: String) {
      products(first: 100, after: $cursor, query: $query) {
        pageInfo { hasNextPage endCursor }
        nodes {
          id
          title
          status
          publishedAt
          onlineStoreUrl
          variants(first: 100) {
            nodes {
              id
              title
              sku
              price
              inventoryQuantity
              inventoryItem { tracked }
            }
          }
        }
      }
    }
  `
  const variants: ShopifyCatalogVariant[] = []
  let cursor: string | null = null
  let pages = 0

  while (pages < 30) {
    pages += 1
    const payload = JSON.stringify({ query, variables: { cursor, query: productQuery } })
    const res: Response = await fetch(
      `https://${SHOP_DOMAIN}/admin/api/${GRAPHQL_VERSION}/graphql.json`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Shopify-Access-Token': ADMIN_TOKEN!,
        },
        body: payload,
        cache: 'no-store',
      },
    )
    const json: any = await res.json().catch(() => null)
    if (!res.ok || json?.errors) return null
    const conn: any = json?.data?.products
    if (!conn) return null
    for (const p of conn.nodes || []) {
      const status = String(p.status || 'ACTIVE').toLowerCase()
      const listed =
        status !== 'unlisted' &&
        status !== 'draft' &&
        Boolean(p.onlineStoreUrl || p.publishedAt)
      for (const v of p.variants?.nodes || []) {
        const tracked = Boolean(v.inventoryItem?.tracked)
        variants.push({
          id: gidNum(v.id),
          productId: gidNum(p.id),
          productTitle: String(p.title || ''),
          title: String(v.title || 'Default'),
          sku: String(v.sku || ''),
          price: String(v.price || '0'),
          available: tracked ? Number(v.inventoryQuantity || 0) > 0 : true,
          status,
          listed,
        })
      }
    }
    if (!conn.pageInfo?.hasNextPage) break
    cursor = conn.pageInfo.endCursor || null
    if (!cursor) break
  }
  return variants
}

function dedupeVariants(list: ShopifyCatalogVariant[]) {
  const map = new Map<number, ShopifyCatalogVariant>()
  for (const item of list) {
    if (!item.id || map.has(item.id)) continue
    map.set(item.id, item)
  }
  return [...map.values()].sort((a, b) =>
    `${a.productTitle} ${a.title}`.localeCompare(`${b.productTitle} ${b.title}`),
  )
}

let fullCatalogCache: { at: number; variants: ShopifyCatalogVariant[] } | null = null

async function loadShopifyCatalog(includeArchived: boolean): Promise<ShopifyCatalogVariant[]> {
  assertShopifyConfigured()

  let variants: ShopifyCatalogVariant[] = []
  const fromGraphql = await fetchGraphqlCatalog(includeArchived).catch(() => null)
  if (fromGraphql && fromGraphql.length) {
    variants = fromGraphql
  } else {
    const [active, draft, unlisted, archived] = await Promise.all([
      fetchRestCatalog('active'),
      fetchRestCatalog('draft').catch(() => []),
      fetchRestCatalog('unlisted').catch(() => []),
      includeArchived ? fetchRestCatalog('archived').catch(() => []) : Promise.resolve([]),
    ])
    variants = [...active, ...draft, ...unlisted, ...archived]
  }

  return dedupeVariants(variants)
}

/** Active, unlisted, and draft product variants for the care create-order picker. */
export async function listShopifyCatalogVariants(
  options?: { includeArchived?: boolean },
): Promise<ShopifyCatalogVariant[]> {
  const includeArchived = Boolean(options?.includeArchived)
  const now = Date.now()
  const cache = includeArchived ? fullCatalogCache : productsCache
  if (cache && now - cache.at < PRODUCTS_TTL_MS) {
    return cache.variants
  }

  const unique = await loadShopifyCatalog(includeArchived)
  if (includeArchived) fullCatalogCache = { at: now, variants: unique }
  else productsCache = { at: now, variants: unique }
  return unique
}

function normalizePhone(phone: string): string {
  return String(phone || '').replace(/\s+/g, '').trim()
}

function discountError(message: string): never {
  const err = new Error(message) as Error & { status: number }
  err.status = 400
  throw err
}

async function pricedCareLines(items: CreateShopifyOrderLineItem[]): Promise<PricedCareLine[]> {
  const lines: PricedCareLine[] = []
  for (let index = 0; index < items.length; index += 1) {
    const li = items[index]
    const quantity = Math.max(1, Math.floor(Number(li.quantity) || 1))
    if (li.variantId) {
      const json = await shopifyFetch(`/variants/${Number(li.variantId)}.json`)
      const variant = json?.variant
      if (!variant?.id) discountError('A selected product variant no longer exists')
      lines.push({
        index,
        price: Number(variant.price || 0),
        quantity,
        productId: Number(variant.product_id || 0),
        variantId: Number(variant.id),
      })
      continue
    }
    lines.push({
      index,
      price: Number(li.price || 0),
      quantity,
      productId: 0,
      variantId: 0,
    })
  }
  return lines
}

async function lookupDiscountCode(code: string) {
  const lookupUrl = `https://${SHOP_DOMAIN}/admin/api/${API_VERSION}/discount_codes/lookup.json?code=${encodeURIComponent(code)}`
  const res = await fetch(lookupUrl, {
    headers: {
      'Content-Type': 'application/json',
      'X-Shopify-Access-Token': ADMIN_TOKEN!,
    },
    redirect: 'manual',
    cache: 'no-store',
  })
  if (res.status === 404) discountError(`Coupon ${code} was not found`)

  let discountCode: any = null
  let priceRuleFromLocation: string | null = null
  if (res.status >= 300 && res.status < 400) {
    const location = res.headers.get('location')
    if (!location) discountError(`Coupon ${code} was not found`)
    const next = new URL(location, `https://${SHOP_DOMAIN}`)
    priceRuleFromLocation = next.searchParams.get('price_rule_id')
    const pathMatch = next.pathname.match(/\/price_rules\/(\d+)/)
    if (!priceRuleFromLocation && pathMatch) priceRuleFromLocation = pathMatch[1]
    const path = `${next.pathname.replace(/^\/admin\/api\/[^/]+/, '')}${next.search}`
    discountCode = (await shopifyFetch(path))?.discount_code
  } else if (res.ok) {
    const json = await res.json().catch(() => null)
    discountCode = json?.discount_code
  } else {
    discountError(`Coupon ${code} was not found`)
  }

  const priceRuleId = discountCode?.price_rule_id || priceRuleFromLocation
  if (!priceRuleId) discountError(`Coupon ${code} was not found`)
  const rule = (await shopifyFetch(`/price_rules/${priceRuleId}.json`))?.price_rule
  if (!rule) discountError(`Coupon ${code} was not found`)
  return { discountCode, rule }
}

async function assertCouponStillAvailable(code: string, rule: any, email?: string | null) {
  const now = Date.now()
  if (rule.starts_at && Date.parse(rule.starts_at) > now) {
    discountError(`Coupon ${code} is not active yet`)
  }
  if (rule.ends_at && Date.parse(rule.ends_at) < now) {
    discountError(`Coupon ${code} has expired`)
  }
  if (!rule.once_per_customer) return
  const customerEmail = String(email || '').trim()
  if (!customerEmail) {
    discountError(`Coupon ${code} is once per customer. Enter the customer email so it can be checked.`)
  }
  const tag = couponTag(code).toLowerCase()
  const json = await shopifyFetch(
    `/orders.json?status=any&limit=50&fields=id,discount_codes,tags,email&email=${encodeURIComponent(customerEmail)}`,
  )
  const used = (json?.orders || []).some((order: any) => {
    const codes = (order.discount_codes || []).map((entry: any) =>
      String(entry?.code || '').toLowerCase(),
    )
    const tags = String(order.tags || '').toLowerCase()
    return codes.includes(code.toLowerCase()) || tags.includes(tag)
  })
  if (used) discountError(`This customer has already used coupon ${code}`)
}

async function resolveCareDiscount(
  discount: CareOrderDiscount,
  lineItems: CreateShopifyOrderLineItem[],
  email?: string | null,
): Promise<ResolvedCareDiscount> {
  if (discount.kind === 'custom') return customDraftDiscount(discount, lineItems.length)

  const code = discount.code.trim()
  if (!code) discountError('Enter a coupon code')
  const { discountCode, rule } = await lookupDiscountCode(code)
  if (
    rule.usage_limit != null &&
    Number(discountCode?.usage_count || 0) >= Number(rule.usage_limit)
  ) {
    discountError(`Coupon ${code} has reached its usage limit`)
  }
  await assertCouponStillAvailable(code, rule, email)

  const lines = await pricedCareLines(lineItems)
  const collections = new Map<number, number[]>()
  if (rule.target_selection === 'entitled' && (rule.entitled_collection_ids || []).length) {
    const productIds = [...new Set(lines.map((line) => line.productId).filter(Boolean))]
    for (const productId of productIds) {
      const json = await shopifyFetch(`/collects.json?product_id=${productId}&limit=250`)
      collections.set(
        productId,
        (json?.collects || []).map((collect: any) => Number(collect.collection_id)),
      )
    }
  }
  return discountFromPriceRule(rule, code, lines, collections)
}

function draftDiscountEntries(draft: any) {
  return [draft?.applied_discount, ...(draft?.line_items || []).map((line: any) => line?.applied_discount)]
}

function draftHasDiscount(draft: any) {
  return draftDiscountEntries(draft).some(
    (entry) => Number(entry?.amount || 0) > 0 || Number(entry?.value || 0) > 0,
  )
}

function draftDiscountAmount(draft: any) {
  return draftDiscountEntries(draft).reduce(
    (sum: number, entry: any) => sum + Number(entry?.amount || 0),
    0,
  )
}

async function deleteDraftOrder(id: number | string) {
  try {
    await shopifyFetch(`/draft_orders/${id}.json`, { method: 'DELETE' })
  } catch {
    // The create call still fails if the discount was not applied.
  }
}

function addressPayload(addr: CreateShopifyOrderAddress) {
  return {
    first_name: addr.firstName.trim(),
    last_name: (addr.lastName || '').trim() || undefined,
    phone: normalizePhone(addr.phone),
    address1: addr.address1.trim(),
    address2: (addr.address2 || '').trim() || undefined,
    city: addr.city.trim(),
    province: addr.province.trim(),
    zip: String(addr.zip || '').trim(),
    country: (addr.country || 'India').trim() || 'India',
  }
}

/**
 * Create a live Shopify order via Draft Order → complete.
 * COD → payment_pending: true; prepaid/paid → payment_pending: false.
 */
export async function createShopifyOrderFromCare(input: CreateShopifyOrderInput) {
  if (!input.lineItems?.length) {
    const err = new Error('At least one line item is required') as Error & { status: number }
    err.status = 400
    throw err
  }
  if (!input.shipping?.firstName || !input.shipping?.address1 || !input.shipping?.city) {
    const err = new Error('Shipping name, address, and city are required') as Error & {
      status: number
    }
    err.status = 400
    throw err
  }
  if (!normalizePhone(input.phone || input.shipping.phone)) {
    const err = new Error('Customer phone is required') as Error & { status: number }
    err.status = 400
    throw err
  }

  const tags = new Set<string>([
    'care-created',
    input.payment === 'cod' ? 'cod' : 'prepaid',
    ...(input.tags || []).map((t) => String(t).trim()).filter(Boolean),
  ])
  if (input.createdByEmail) tags.add(`care:${input.createdByEmail}`)

  const resolvedDiscount = input.discount
    ? await resolveCareDiscount(input.discount, input.lineItems, input.email)
    : null
  if (resolvedDiscount?.tag) tags.add(resolvedDiscount.tag)

  const line_items = input.lineItems.map((li, index) => {
    const quantity = Math.max(1, Math.floor(Number(li.quantity) || 1))
    const lineDiscount = resolvedDiscount?.lineDiscounts?.[index]
    if (li.variantId) {
      return {
        variant_id: Number(li.variantId),
        quantity,
        ...(lineDiscount ? { applied_discount: lineDiscount } : {}),
      }
    }
    const title = String(li.title || '').trim()
    const price = String(li.price || '').trim()
    if (!title || !price) {
      const err = new Error('Custom items need a title and price') as Error & { status: number }
      err.status = 400
      throw err
    }
    return {
      title,
      price,
      quantity,
      requires_shipping: true,
      ...(lineDiscount ? { applied_discount: lineDiscount } : {}),
    }
  })

  const shipping = addressPayload({
    ...input.shipping,
    phone: input.shipping.phone || input.phone,
  })
  const billing = addressPayload(
    input.billing
      ? { ...input.billing, phone: input.billing.phone || input.phone }
      : { ...input.shipping, phone: input.shipping.phone || input.phone },
  )

  const noteParts = [
    input.note?.trim() || '',
    resolvedDiscount?.summary || '',
    input.createdByEmail ? `Created by care: ${input.createdByEmail}` : '',
  ].filter(Boolean)

  const draftPayload = {
    draft_order: {
      line_items,
      email: input.email?.trim() || undefined,
      phone: normalizePhone(input.phone || input.shipping.phone),
      note: noteParts.join('\n') || undefined,
      tags: [...tags].join(', '),
      shipping_address: shipping,
      billing_address: billing,
      use_customer_default_address: false,
      ...(resolvedDiscount?.orderDiscount
        ? { applied_discount: resolvedDiscount.orderDiscount }
        : {}),
    },
  }

  const created = await shopifyFetch('/draft_orders.json', {
    method: 'POST',
    body: JSON.stringify(draftPayload),
  })
  const draft = created?.draft_order
  if (!draft?.id) {
    const err = new Error('Shopify did not return a draft order') as Error & { status: number }
    err.status = 502
    throw err
  }

  if (resolvedDiscount && !draftHasDiscount(draft)) {
    await deleteDraftOrder(draft.id)
    discountError('Shopify did not apply that discount. Check the coupon, or enter a custom amount.')
  }

  const paymentPending = input.payment === 'cod'
  const completed = await shopifyFetch(
    `/draft_orders/${draft.id}/complete.json?payment_pending=${paymentPending}`,
    { method: 'PUT' },
  )

  const order = completed?.draft_order?.order || completed?.order || null
  const orderId = order?.id || completed?.draft_order?.order_id || null
  const orderName = order?.name || null

  // Fetch full order when complete only returns id
  let fullOrder = order
  if (orderId && !order?.line_items) {
    try {
      const fetched = await shopifyFetch(`/orders/${orderId}.json`)
      fullOrder = fetched?.order || order
    } catch {
      // keep slim order
    }
  }

  return {
    draftId: draft.id,
    draftName: draft.name || null,
    orderId: fullOrder?.id || orderId,
    orderName: fullOrder?.name || orderName,
    order: fullOrder,
    payment: input.payment,
    invoiceUrl: draft.invoice_url || completed?.draft_order?.invoice_url || null,
    discountAmount:
      fullOrder?.total_discounts != null
        ? String(fullOrder.total_discounts)
        : resolvedDiscount
          ? String(draftDiscountAmount(draft))
          : null,
    discountSummary: resolvedDiscount?.summary || null,
  }
}
