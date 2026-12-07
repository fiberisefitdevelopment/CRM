'use client'

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, Search } from 'lucide-react'
import type { ShopifyCatalogVariant } from '@/lib/careTasksApi'

type MenuPos = { top?: number; bottom?: number; left: number; width: number; maxHeight: number }

function flavor(v: ShopifyCatalogVariant) {
  return v.title && v.title !== 'Default Title' ? v.title : ''
}

function isUnlisted(v: ShopifyCatalogVariant) {
  return v.status === 'unlisted' || v.listed === false
}

function statusBadge(v: ShopifyCatalogVariant): { label: string; className: string } | null {
  if (v.status === 'draft') {
    return {
      label: 'Draft',
      className: 'bg-neutral-500/10 text-neutral-600 dark:text-neutral-300',
    }
  }
  if (isUnlisted(v)) {
    return {
      label: 'Unlisted',
      className: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
    }
  }
  return null
}

export function ProductCatalogSelect({
  variants,
  value,
  onChange,
  loading = false,
  disabled = false,
  className = '',
  placeholder = 'Select product…',
}: {
  variants: ShopifyCatalogVariant[]
  value: string
  onChange: (variantId: string) => void
  loading?: boolean
  disabled?: boolean
  className?: string
  placeholder?: string
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [highlight, setHighlight] = useState(0)
  const [pos, setPos] = useState<MenuPos | null>(null)
  const [mounted, setMounted] = useState(false)
  const btnRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const listId = useId()

  const selected = useMemo(
    () => variants.find((v) => String(v.id) === value) ?? null,
    [variants, value],
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return variants
    return variants.filter((v) => {
      const variantName = flavor(v).toLowerCase()
      return (
        v.productTitle.toLowerCase().includes(q) ||
        variantName.includes(q) ||
        v.sku.toLowerCase().includes(q) ||
        v.price.toLowerCase().includes(q) ||
        (v.status || '').toLowerCase().includes(q)
      )
    })
  }, [variants, query])

  useEffect(() => setMounted(true), [])

  const placeMenu = () => {
    const btn = btnRef.current
    if (!btn) return
    const rect = btn.getBoundingClientRect()
    const pad = 8
    const width = Math.min(440, Math.max(rect.width, window.innerWidth - pad * 2))
    let left = rect.right - width
    if (left < pad) left = pad
    if (left + width > window.innerWidth - pad) {
      left = Math.max(pad, window.innerWidth - pad - width)
    }
    const spaceBelow = window.innerHeight - rect.bottom - pad
    const spaceAbove = rect.top - pad
    const openUp = spaceBelow < 240 && spaceAbove > spaceBelow
    const maxHeight = Math.max(180, Math.min(360, openUp ? spaceAbove - 6 : spaceBelow - 6))
    setPos(
      openUp
        ? { bottom: window.innerHeight - rect.top + 4, left, width, maxHeight }
        : { top: rect.bottom + 4, left, width, maxHeight },
    )
  }

  useLayoutEffect(() => {
    if (!open) return
    placeMenu()
  }, [open, variants.length])

  useEffect(() => {
    if (!open) return
    const onWin = () => placeMenu()
    const onScroll = (event: Event) => {
      if (menuRef.current?.contains(event.target as Node)) return
      placeMenu()
    }
    window.addEventListener('resize', onWin)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('resize', onWin)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const onDoc = (event: MouseEvent) => {
      const target = event.target as Node
      if (btnRef.current?.contains(target) || menuRef.current?.contains(target)) return
      setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        event.stopImmediatePropagation()
        setOpen(false)
        btnRef.current?.focus()
        return
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        setHighlight((h) => (filtered.length ? (h + 1) % filtered.length : 0))
      } else if (event.key === 'ArrowUp') {
        event.preventDefault()
        setHighlight((h) => (filtered.length ? (h - 1 + filtered.length) % filtered.length : 0))
      } else if (event.key === 'Enter') {
        event.preventDefault()
        const next = filtered[highlight]
        if (!next) return
        onChange(String(next.id))
        setOpen(false)
        btnRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', onDoc)
    window.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [open, filtered, highlight, onChange])

  useEffect(() => {
    if (!open) {
      setQuery('')
      return
    }
    const idx = filtered.findIndex((v) => String(v.id) === value)
    setHighlight(idx < 0 ? 0 : idx)
    const t = window.setTimeout(() => searchRef.current?.focus(), 0)
    return () => window.clearTimeout(t)
    // Focus and initial highlight only when the menu opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => {
    setHighlight(0)
  }, [query])

  useEffect(() => {
    if (!open) return
    const el = menuRef.current?.querySelector<HTMLElement>(`[data-idx="${highlight}"]`)
    el?.scrollIntoView({ block: 'nearest' })
  }, [highlight, open])

  const closedLabel = loading
    ? 'Loading products…'
    : selected
      ? `${selected.productTitle}${flavor(selected) ? ` — ${flavor(selected)}` : ''}`
      : placeholder

  const menu =
    open && pos && mounted
      ? createPortal(
          <div
            ref={menuRef}
            id={listId}
            role="listbox"
            className="overflow-hidden rounded-xl border shadow-xl"
            style={{
              position: 'fixed',
              top: pos.top,
              bottom: pos.bottom,
              left: pos.left,
              width: pos.width,
              maxHeight: pos.maxHeight,
              zIndex: 120,
              background: 'var(--card)',
              borderColor: 'var(--border)',
              color: 'var(--foreground)',
            }}
          >
            <div className="border-b p-2" style={{ borderColor: 'var(--border)' }}>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
                  style={{ color: 'var(--foreground-muted)' }}
                />
                <input
                  ref={searchRef}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search products…"
                  className="w-full rounded-lg border py-1.5 pl-8 pr-2 text-sm outline-none focus:ring-2 focus:ring-purple-500/30"
                  style={{
                    background: 'var(--background)',
                    borderColor: 'var(--border)',
                    color: 'var(--foreground)',
                  }}
                />
              </div>
            </div>
            <div
              className="overflow-y-auto custom-dropdown-scroll py-1"
              style={{ maxHeight: Math.max(120, pos.maxHeight - 52) }}
            >
              {filtered.length === 0 ? (
                <p className="px-3 py-3 text-sm" style={{ color: 'var(--foreground-muted)' }}>
                  {loading ? 'Loading products…' : query.trim() ? 'No matching products' : 'No products'}
                </p>
              ) : (
                filtered.map((v, idx) => {
                  const active = String(v.id) === value
                  const hovered = idx === highlight
                  const badge = statusBadge(v)
                  const variantName = flavor(v)
                  return (
                    <button
                      key={v.id}
                      type="button"
                      role="option"
                      aria-selected={active}
                      data-idx={idx}
                      onMouseEnter={() => setHighlight(idx)}
                      onClick={() => {
                        onChange(String(v.id))
                        setOpen(false)
                        btnRef.current?.focus()
                      }}
                      className={`flex w-full items-start gap-2 px-3 py-2 text-left transition-colors ${
                        hovered ? 'bg-purple-500/10' : ''
                      }`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">
                          {v.productTitle}
                          {variantName ? (
                            <span style={{ color: 'var(--foreground-muted)' }}> — {variantName}</span>
                          ) : null}
                        </span>
                        <span className="mt-0.5 flex flex-wrap items-center gap-1.5">
                          <span
                            className="text-xs font-semibold tabular-nums"
                            style={{ color: 'var(--foreground-muted)' }}
                          >
                            ₹{v.price}
                          </span>
                          {badge ? (
                            <span
                              className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${badge.className}`}
                            >
                              {badge.label}
                            </span>
                          ) : null}
                        </span>
                      </span>
                      {active ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-purple-600" /> : null}
                    </button>
                  )
                })
              )}
            </div>
          </div>,
          document.body,
        )
      : null

  return (
    <div className={`relative min-w-0 ${className}`}>
      <button
        ref={btnRef}
        type="button"
        disabled={disabled || loading}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            setOpen(true)
          }
        }}
        className="flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm outline-none transition-colors focus:ring-2 focus:ring-purple-500/30 disabled:cursor-not-allowed disabled:opacity-50"
        style={{
          background: 'var(--background)',
          borderColor: open ? 'rgb(147 51 234 / 0.45)' : 'var(--border)',
          color: selected ? 'var(--foreground)' : 'var(--foreground-muted)',
        }}
      >
        <span className="min-w-0 flex-1 truncate">{closedLabel}</span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
          style={{ color: 'var(--foreground-muted)' }}
        />
      </button>
      {menu}
    </div>
  )
}
