import fs from 'fs'
import path from 'path'
import {
  matchNameForProduct,
  mergeShippingCatalog,
  parseCatalogMeasure,
  type ShippingCatalogEntry,
} from '@/src/services/productShippingCatalog'

const STORE_PATH = path.join(process.cwd(), '.product-shipping-catalog.json')

function readSaved(): ShippingCatalogEntry[] {
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf-8')
    const parsed = JSON.parse(raw) as { entries?: ShippingCatalogEntry[] }
    return Array.isArray(parsed.entries) ? parsed.entries : []
  } catch {
    return []
  }
}

function writeSaved(entries: ShippingCatalogEntry[]) {
  fs.writeFileSync(STORE_PATH, JSON.stringify({ entries }, null, 2), 'utf-8')
}

export function listShippingCatalogEntries(): ShippingCatalogEntry[] {
  return mergeShippingCatalog(readSaved())
}

export function saveShippingCatalogEntry(input: {
  variantId: number
  productTitle: string
  variantTitle?: string
  sku?: string
  weightKg: unknown
  lengthCm: unknown
  breadthCm: unknown
  heightCm: unknown
}): ShippingCatalogEntry {
  const variantId = Number(input.variantId)
  if (!Number.isFinite(variantId) || variantId <= 0) {
    throw new Error('A Shopify product is required.')
  }
  const productTitle = String(input.productTitle || '').trim()
  if (!productTitle) throw new Error('Product name is required.')

  const entry: ShippingCatalogEntry = {
    key: `variant:${variantId}`,
    matchName: matchNameForProduct(productTitle, input.variantTitle || ''),
    variantId,
    sku: String(input.sku || '').trim(),
    productTitle,
    variantTitle: String(input.variantTitle || '').trim(),
    weightKg: parseCatalogMeasure(input.weightKg),
    lengthCm: parseCatalogMeasure(input.lengthCm),
    breadthCm: parseCatalogMeasure(input.breadthCm),
    heightCm: parseCatalogMeasure(input.heightCm),
    updatedAt: new Date().toISOString(),
  }
  if (entry.weightKg != null && entry.weightKg <= 0) {
    throw new Error('Weight must be greater than 0.')
  }

  const saved = readSaved().filter((row) => row.key !== entry.key && row.variantId !== variantId)
  saved.push(entry)
  writeSaved(saved)
  return entry
}
