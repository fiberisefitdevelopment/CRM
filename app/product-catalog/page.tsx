'use client'

import { apiFetch } from '@/lib/auth'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Boxes, Loader2, RefreshCw, Search } from 'lucide-react'

type CatalogProduct = {
  variantId: number
  productTitle: string
  variantTitle: string
  sku: string
  status: string
  listed: boolean
  weightKg: number | null
  lengthCm: number | null
  breadthCm: number | null
  heightCm: number | null
  fromCatalog: boolean
}

type Draft = {
  weightKg: string
  lengthCm: string
  breadthCm: string
  heightCm: string
}

function toDraft(product: CatalogProduct): Draft {
  return {
    weightKg: product.weightKg == null ? '' : String(product.weightKg),
    lengthCm: product.lengthCm == null ? '' : String(product.lengthCm),
    breadthCm: product.breadthCm == null ? '' : String(product.breadthCm),
    heightCm: product.heightCm == null ? '' : String(product.heightCm),
  }
}

function isIncomplete(draft: Draft) {
  return !draft.weightKg || !draft.lengthCm || !draft.breadthCm || !draft.heightCm
}

type StatusFilter = 'all' | 'active' | 'unlisted' | 'drafted' | 'inactive'

const STATUS_FILTERS: Array<{ id: StatusFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'unlisted', label: 'Unlisted' },
  { id: 'drafted', label: 'Drafted' },
  { id: 'inactive', label: 'Inactive' },
]

function productStatus(product: CatalogProduct): Exclude<StatusFilter, 'all'> {
  const status = String(product.status || '').toLowerCase()
  if (status === 'archived') return 'inactive'
  if (status === 'draft') return 'drafted'
  if (status === 'unlisted' || product.listed === false) return 'unlisted'
  return 'active'
}

function statusLabel(status: Exclude<StatusFilter, 'all'>) {
  if (status === 'drafted') return 'Drafted'
  if (status === 'unlisted') return 'Unlisted'
  if (status === 'inactive') return 'Inactive'
  return 'Active'
}

function statusClass(status: Exclude<StatusFilter, 'all'>) {
  if (status === 'unlisted') return 'bg-amber-500/15 text-amber-700'
  if (status === 'drafted') return 'bg-neutral-500/10 text-neutral-600'
  if (status === 'inactive') return 'bg-red-500/10 text-red-700'
  return 'bg-emerald-500/15 text-emerald-700'
}

export default function ProductCatalogPage() {
  const [products, setProducts] = useState<CatalogProduct[]>([])
  const [drafts, setDrafts] = useState<Record<number, Draft>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [missingOnly, setMissingOnly] = useState(false)
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [savingId, setSavingId] = useState<number | null>(null)
  const [savedId, setSavedId] = useState<number | null>(null)
  const [rowError, setRowError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await apiFetch('/api/product-catalog')
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Failed to load products')
      const rows = (data.products || []) as CatalogProduct[]
      setProducts(rows)
      setDrafts(Object.fromEntries(rows.map((row) => [row.variantId, toDraft(row)])))
    } catch (err: any) {
      setError(err?.message || 'Failed to load products')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return products.filter((product) => {
      const draft = drafts[product.variantId] || toDraft(product)
      if (statusFilter !== 'all' && productStatus(product) !== statusFilter) return false
      if (missingOnly && !isIncomplete(draft)) return false
      if (!q) return true
      return (
        product.productTitle.toLowerCase().includes(q) ||
        product.variantTitle.toLowerCase().includes(q) ||
        product.sku.toLowerCase().includes(q)
      )
    })
  }, [products, drafts, query, missingOnly, statusFilter])

  const missingCount = products.filter((product) => isIncomplete(drafts[product.variantId] || toDraft(product))).length
  const statusCounts = products.reduce(
    (counts, product) => {
      counts[productStatus(product)] += 1
      return counts
    },
    { active: 0, unlisted: 0, drafted: 0, inactive: 0 },
  )

  const updateDraft = (variantId: number, key: keyof Draft, value: string) => {
    const next = value.replace(/[^\d.]/g, '')
    setDrafts((current) => ({
      ...current,
      [variantId]: { ...(current[variantId] || { weightKg: '', lengthCm: '', breadthCm: '', heightCm: '' }), [key]: next },
    }))
  }

  const save = async (product: CatalogProduct) => {
    const draft = drafts[product.variantId] || toDraft(product)
    setSavingId(product.variantId)
    setRowError(null)
    setSavedId(null)
    try {
      const res = await apiFetch('/api/product-catalog', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          variantId: product.variantId,
          productTitle: product.productTitle,
          variantTitle: product.variantTitle,
          sku: product.sku,
          weightKg: draft.weightKg,
          lengthCm: draft.lengthCm,
          breadthCm: draft.breadthCm,
          heightCm: draft.heightCm,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not save')
      setSavedId(product.variantId)
      setProducts((current) =>
        current.map((row) =>
          row.variantId === product.variantId
            ? {
                ...row,
                fromCatalog: true,
                weightKg: data.entry?.weightKg ?? null,
                lengthCm: data.entry?.lengthCm ?? null,
                breadthCm: data.entry?.breadthCm ?? null,
                heightCm: data.entry?.heightCm ?? null,
              }
            : row,
        ),
      )
    } catch (err: any) {
      setRowError(err?.message || 'Could not save')
    } finally {
      setSavingId(null)
    }
  }

  return (
    <main className="min-h-screen px-4 py-6 lg:px-8" style={{ backgroundColor: 'var(--background)' }}>
      <div className="mx-auto max-w-6xl">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-purple-600 mb-1">Shipping</p>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight" style={{ color: 'var(--foreground)' }}>
              Product catalog
            </h1>
            <p className="mt-1 text-sm" style={{ color: 'var(--foreground-muted)' }}>
              Shopify does not send parcel weight and size. Fill them here. Air Express uses these values when you review a shipment.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-sm font-medium"
            style={{ borderColor: 'var(--border)', color: 'var(--foreground)', backgroundColor: 'var(--card)' }}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>

        <div
          className="mt-5 rounded-xl border px-4 py-3 text-sm"
          style={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)', color: 'var(--foreground-muted)' }}
        >
          <p className="font-semibold" style={{ color: 'var(--foreground)' }}>Saved packs</p>
          <p className="mt-1 leading-5">
            Starter pack 0.11 kg, 12×12×6 cm. Transformation pack 0.606 kg, 24×24×6 cm. Ultimate pack and Elite pack 1.6 kg — length, breadth, and height still need to be filled.
          </p>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {STATUS_FILTERS.map((filter) => {
            const count = filter.id === 'all' ? products.length : statusCounts[filter.id]
            const selected = statusFilter === filter.id
            return (
              <button
                key={filter.id}
                type="button"
                onClick={() => setStatusFilter(filter.id)}
                className="h-9 rounded-lg border px-3 text-sm font-medium"
                style={{
                  backgroundColor: selected ? '#0F172A' : 'var(--card)',
                  borderColor: selected ? '#0F172A' : 'var(--border)',
                  color: selected ? '#fff' : 'var(--foreground)',
                }}
              >
                {filter.label} ({count})
              </button>
            )
          })}
        </div>

        <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center">
          <label className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: 'var(--foreground-muted)' }} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search product, variant, or SKU"
              className="h-10 w-full rounded-lg border pl-9 pr-3 text-sm outline-none"
              style={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)', color: 'var(--foreground)' }}
            />
          </label>
          <button
            type="button"
            onClick={() => setMissingOnly((current) => !current)}
            className="h-10 rounded-lg border px-3 text-sm font-medium"
            style={{
              backgroundColor: missingOnly ? '#0F172A' : 'var(--card)',
              borderColor: missingOnly ? '#0F172A' : 'var(--border)',
              color: missingOnly ? '#fff' : 'var(--foreground)',
            }}
          >
            Missing details ({missingCount})
          </button>
        </div>

        {error && (
          <p className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-600">{error}</p>
        )}
        {rowError && (
          <p className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-600">{rowError}</p>
        )}

        <div className="mt-4 overflow-hidden rounded-2xl border" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--card)' }}>
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm" style={{ color: 'var(--foreground-muted)' }}>
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading Shopify products…
            </div>
          ) : visible.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-16 text-sm" style={{ color: 'var(--foreground-muted)' }}>
              <Boxes className="h-5 w-5" />
              No products match this view.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wide" style={{ color: 'var(--foreground-muted)' }}>
                    <th className="px-4 py-3 font-semibold">Product</th>
                    <th className="px-3 py-3 font-semibold">Weight (kg)</th>
                    <th className="px-3 py-3 font-semibold">L (cm)</th>
                    <th className="px-3 py-3 font-semibold">B (cm)</th>
                    <th className="px-3 py-3 font-semibold">H (cm)</th>
                    <th className="px-4 py-3 font-semibold" />
                  </tr>
                </thead>
                <tbody>
                  {visible.map((product) => {
                    const draft = drafts[product.variantId] || toDraft(product)
                    const incomplete = isIncomplete(draft)
                    const status = productStatus(product)
                    return (
                      <tr key={product.variantId} className="border-t" style={{ borderColor: 'var(--border)' }}>
                        <td className="px-4 py-3 align-top">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-medium" style={{ color: 'var(--foreground)' }}>{product.productTitle}</p>
                            <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${statusClass(status)}`}>
                              {statusLabel(status)}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs" style={{ color: 'var(--foreground-muted)' }}>
                            {product.variantTitle && product.variantTitle !== 'Default Title' ? product.variantTitle : 'Default'}
                            {product.sku ? ` · ${product.sku}` : ''}
                          </p>
                          {incomplete && (
                            <p className="mt-1 text-[11px] font-medium text-amber-600">Needs weight or size</p>
                          )}
                        </td>
                        {(['weightKg', 'lengthCm', 'breadthCm', 'heightCm'] as const).map((key) => (
                          <td key={key} className="px-3 py-3 align-top">
                            <input
                              inputMode="decimal"
                              value={draft[key]}
                              onChange={(event) => updateDraft(product.variantId, key, event.target.value)}
                              className="h-9 w-24 rounded-lg border px-2 text-sm outline-none"
                              style={{
                                backgroundColor: 'var(--background)',
                                borderColor: 'var(--border)',
                                color: 'var(--foreground)',
                              }}
                            />
                          </td>
                        ))}
                        <td className="px-4 py-3 align-top">
                          <button
                            type="button"
                            onClick={() => void save(product)}
                            disabled={savingId === product.variantId}
                            className="h-9 rounded-lg bg-neutral-950 px-3 text-xs font-semibold text-white disabled:opacity-50"
                          >
                            {savingId === product.variantId ? 'Saving…' : savedId === product.variantId ? 'Saved' : 'Save'}
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </main>
  )
}
