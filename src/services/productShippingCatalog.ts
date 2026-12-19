export type ShippingCatalogEntry = {
  key: string
  matchName: string
  variantId: number | null
  sku: string
  productTitle: string
  variantTitle: string
  weightKg: number | null
  lengthCm: number | null
  breadthCm: number | null
  heightCm: number | null
  updatedAt: string | null
}

export const SHIPPING_CATALOG_SEEDS: ShippingCatalogEntry[] = [
  {
    key: 'name:starter pack',
    matchName: 'starter pack',
    variantId: null,
    sku: '',
    productTitle: 'Starter pack',
    variantTitle: '',
    weightKg: 0.11,
    lengthCm: 12,
    breadthCm: 12,
    heightCm: 6,
    updatedAt: null,
  },
  {
    key: 'name:transformation pack',
    matchName: 'transformation pack',
    variantId: null,
    sku: '',
    productTitle: 'Transformation pack',
    variantTitle: '',
    weightKg: 0.606,
    lengthCm: 24,
    breadthCm: 24,
    heightCm: 6,
    updatedAt: null,
  },
  {
    key: 'name:ultimate pack',
    matchName: 'ultimate pack',
    variantId: null,
    sku: '',
    productTitle: 'Ultimate pack',
    variantTitle: '',
    weightKg: 1.6,
    lengthCm: null,
    breadthCm: null,
    heightCm: null,
    updatedAt: null,
  },
  {
    key: 'name:elite pack',
    matchName: 'elite pack',
    variantId: null,
    sku: '',
    productTitle: 'Elite pack',
    variantTitle: '',
    weightKg: 1.6,
    lengthCm: null,
    breadthCm: null,
    heightCm: null,
    updatedAt: null,
  },
]

export function normalizeCatalogName(value: unknown): string {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

export function parseCatalogMeasure(value: unknown): number | null {
  if (value == null || value === '') return null
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0) return null
  return Math.round(n * 1000) / 1000
}

export function matchNameForProduct(productTitle: string, variantTitle = ''): string {
  const hay = normalizeCatalogName(`${productTitle} ${variantTitle}`)
  const seed = SHIPPING_CATALOG_SEEDS.map((entry) => entry.matchName)
    .sort((a, b) => b.length - a.length)
    .find((name) => hay.includes(name))
  return seed || normalizeCatalogName(productTitle) || hay
}

export function mergeShippingCatalog(saved: ShippingCatalogEntry[]): ShippingCatalogEntry[] {
  const byKey = new Map<string, ShippingCatalogEntry>()
  for (const entry of SHIPPING_CATALOG_SEEDS) byKey.set(entry.key, entry)
  for (const entry of saved) {
    if (!entry?.key) continue
    byKey.set(entry.key, entry)
  }
  return [...byKey.values()]
}

export function matchShippingEntry(
  line: { title?: string; name?: string; sku?: string; variant_id?: number | string; variantId?: number | string },
  entries: ShippingCatalogEntry[],
): ShippingCatalogEntry | null {
  if (!entries.length) return null
  const variantId = Number(line.variant_id || line.variantId || 0)
  if (variantId) {
    const byVariant = entries.find((entry) => entry.variantId === variantId)
    if (byVariant) return byVariant
  }
  const sku = normalizeCatalogName(line.sku)
  if (sku) {
    const bySku = entries.find((entry) => entry.sku && normalizeCatalogName(entry.sku) === sku)
    if (bySku) return bySku
  }
  const title = normalizeCatalogName(`${line.title || ''} ${line.name || ''}`)
  const named = entries
    .filter((entry) => entry.matchName && title.includes(entry.matchName))
    .sort((a, b) => {
      const lengthDelta = b.matchName.length - a.matchName.length
      if (lengthDelta !== 0) return lengthDelta
      return (b.updatedAt ? 1 : 0) - (a.updatedAt ? 1 : 0)
    })
  return named[0] || null
}

export function catalogEntryComplete(entry: {
  weightKg: number | null
  lengthCm: number | null
  breadthCm: number | null
  heightCm: number | null
}): boolean {
  return (
    entry.weightKg != null &&
    entry.weightKg > 0 &&
    entry.lengthCm != null &&
    entry.lengthCm > 0 &&
    entry.breadthCm != null &&
    entry.breadthCm > 0 &&
    entry.heightCm != null &&
    entry.heightCm > 0
  )
}
