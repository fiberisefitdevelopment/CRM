export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import { AuthError, requireAuth } from '@/src/services/auth'
import { listShopifyCatalogVariants } from '@/src/services/shopifyCareOrders'
import { matchShippingEntry } from '@/src/services/productShippingCatalog'
import {
  listShippingCatalogEntries,
  saveShippingCatalogEntry,
} from '@/src/services/productShippingCatalogStore'

function errorResponse(error: unknown, fallback: string) {
  const status = error instanceof AuthError ? error.status : 500
  const message = error instanceof Error ? error.message : fallback
  return NextResponse.json({ error: message }, { status })
}

export async function GET(req: NextRequest) {
  try {
    await requireAuth(req)
    const entries = listShippingCatalogEntries()
    if (req.nextUrl.searchParams.get('view') === 'entries') {
      return NextResponse.json({ entries })
    }

    const variants = await listShopifyCatalogVariants({ includeArchived: true })
    const q = (req.nextUrl.searchParams.get('q') || '').trim().toLowerCase()
    const products = variants
      .filter((variant) => {
        if (!q) return true
        return (
          variant.productTitle.toLowerCase().includes(q) ||
          variant.title.toLowerCase().includes(q) ||
          variant.sku.toLowerCase().includes(q)
        )
      })
      .map((variant) => {
        const spec = matchShippingEntry(
          {
            title: `${variant.productTitle} ${variant.title}`,
            sku: variant.sku,
            variant_id: variant.id,
          },
          entries,
        )
        return {
          variantId: variant.id,
          productId: variant.productId,
          productTitle: variant.productTitle,
          variantTitle: variant.title,
          sku: variant.sku,
          status: variant.status || (variant.listed === false ? 'unlisted' : 'active'),
          listed: variant.listed !== false,
          weightKg: spec?.weightKg ?? null,
          lengthCm: spec?.lengthCm ?? null,
          breadthCm: spec?.breadthCm ?? null,
          heightCm: spec?.heightCm ?? null,
          fromCatalog: Boolean(spec),
        }
      })

    return NextResponse.json({ entries, products, total: products.length })
  } catch (error) {
    return errorResponse(error, 'Failed to load the product catalog')
  }
}

export async function PUT(req: NextRequest) {
  try {
    await requireAuth(req)
    const body = await req.json().catch(() => ({}))
    const entry = saveShippingCatalogEntry(body)
    return NextResponse.json({ entry })
  } catch (error) {
    const status =
      error instanceof AuthError
        ? error.status
        : error instanceof Error && /required|greater than/i.test(error.message)
          ? 400
          : 500
    const message = error instanceof Error ? error.message : 'Failed to save product details'
    return NextResponse.json({ error: message }, { status })
  }
}
