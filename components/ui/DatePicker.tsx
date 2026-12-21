'use client'

// Single-date picker in the CRM theme (same look as DateRangePicker).
// value / onChange use "YYYY-MM-DD" (IST calendar day). Optional min / max.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { toIstDateKey } from '@/src/utils/orderTimeline'

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

type MenuPos = { top?: number; bottom?: number; left: number; width: number }

const pad = (n: number) => String(n).padStart(2, '0')
const toKey = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`

function parseKey(key: string): { y: number; m: number; d: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key)
  return match ? { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) } : null
}

function label(key: string) {
  const p = parseKey(key)
  if (!p) return ''
  const weekday = WEEKDAYS[new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay()]
  return `${weekday}, ${p.d} ${SHORT_MONTHS[p.m - 1]} ${p.y}`
}

function buildCells(year: number, month: number) {
  const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay()
  const daysThis = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const cells: { key: string; day: number; outside: boolean }[] = []
  for (let i = firstWeekday; i > 0; i--) {
    const dt = new Date(Date.UTC(year, month - 1, 1 - i))
    cells.push({ key: toKey(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()), day: dt.getUTCDate(), outside: true })
  }
  for (let d = 1; d <= daysThis; d++) cells.push({ key: toKey(year, month, d), day: d, outside: false })
  for (let next = 1; cells.length % 7 !== 0; next++) {
    const dt = new Date(Date.UTC(year, month, next))
    cells.push({ key: toKey(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()), day: next, outside: true })
  }
  return cells
}

export function DatePicker({
  value,
  onChange,
  min,
  max,
  placeholder = 'Pick a date',
  className,
  'aria-label': ariaLabel = 'Date',
}: {
  value: string
  onChange: (value: string) => void
  min?: string
  max?: string
  placeholder?: string
  className?: string
  'aria-label'?: string
}) {
  const today = toIstDateKey(new Date().toISOString())
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<MenuPos | null>(null)
  const [view, setView] = useState(() => parseKey(value) || parseKey(today) || { y: 2026, m: 1, d: 1 })
  const btnRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const cells = useMemo(() => buildCells(view.y, view.m), [view.y, view.m])
  const disabled = (key: string) => Boolean((min && key < min) || (max && key > max))

  const placeMenu = useCallback(() => {
    const btn = btnRef.current
    if (!btn) return
    const rect = btn.getBoundingClientRect()
    const width = Math.min(296, window.innerWidth - 16)
    const spaceBelow = window.innerHeight - rect.bottom - 8
    const openUp = spaceBelow < 340 && rect.top > spaceBelow
    let left = rect.left
    if (left + width > window.innerWidth - 8) left = Math.max(8, window.innerWidth - 8 - width)
    setPos(openUp ? { bottom: window.innerHeight - rect.top + 4, left, width } : { top: rect.bottom + 4, left, width })
  }, [])

  useLayoutEffect(() => {
    if (open) placeMenu()
  }, [open, placeMenu])

  useEffect(() => {
    if (!open) return
    const onWin = () => placeMenu()
    const onScroll = (event: Event) => {
      if (!menuRef.current?.contains(event.target as Node)) placeMenu()
    }
    const onDoc = (event: MouseEvent) => {
      const target = event.target as Node
      if (!btnRef.current?.contains(target) && !menuRef.current?.contains(target)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setOpen(false)
        btnRef.current?.focus()
      }
    }
    window.addEventListener('resize', onWin)
    window.addEventListener('scroll', onScroll, true)
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('resize', onWin)
      window.removeEventListener('scroll', onScroll, true)
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, placeMenu])

  const toggle = () => {
    const anchor = parseKey(value) || parseKey(min && min > today ? min : today)
    if (anchor) setView(anchor)
    setOpen((v) => !v)
  }

  const pick = (key: string) => {
    if (disabled(key)) return
    onChange(key)
    setOpen(false)
    btnRef.current?.focus()
  }

  const shiftMonth = (delta: number) =>
    setView((cur) => {
      const dt = new Date(Date.UTC(cur.y, cur.m - 1 + delta, 1))
      return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: 1 }
    })

  // Do not page back before the month of `min`.
  const minView = parseKey(min || '')
  const canGoBack = !minView || view.y > minView.y || (view.y === minView.y && view.m > minView.m)

  return (
    <div className={cn('relative min-w-0', className)}>
      <button
        ref={btnRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={toggle}
        className={cn(
          'w-full flex items-center gap-1.5 pl-2.5 pr-2 py-2 rounded-lg border text-xs text-left transition-colors',
          'focus:outline-none focus:border-purple-500/50 focus:ring-2 focus:ring-purple-500/15',
          open && 'border-purple-500/50 ring-2 ring-purple-500/15',
        )}
        style={{ backgroundColor: 'var(--background)', borderColor: open ? undefined : 'var(--border)', color: 'var(--foreground)' }}
      >
        <CalendarDays className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--foreground-muted)' }} />
        <span className={cn('flex-1 min-w-0 truncate', value ? 'font-medium' : '')} style={value ? undefined : { color: 'var(--foreground-muted)' }}>
          {value ? label(value) : placeholder}
        </span>
        <ChevronDown className={cn('w-3.5 h-3.5 shrink-0 transition-transform', open && 'rotate-180')} style={{ color: 'var(--foreground-muted)' }} />
      </button>

      {open && pos ? (
        <div
          ref={menuRef}
          role="dialog"
          aria-label={ariaLabel}
          className="rounded-xl border shadow-xl overflow-hidden p-3"
          style={{
            position: 'fixed',
            top: pos.top,
            bottom: pos.bottom,
            left: pos.left,
            width: pos.width,
            zIndex: 80,
            backgroundColor: 'var(--card)',
            borderColor: 'var(--border)',
          }}
        >
          <div className="flex items-center justify-between mb-2">
            <button type="button" onClick={() => shiftMonth(-1)} disabled={!canGoBack}
              className="p-1 rounded-md hover:bg-purple-500/10 disabled:opacity-30 disabled:hover:bg-transparent" aria-label="Previous month">
              <ChevronLeft className="w-4 h-4" style={{ color: 'var(--foreground-muted)' }} />
            </button>
            <p className="text-sm font-semibold" style={{ color: 'var(--foreground)' }}>
              {MONTHS[view.m - 1]} {view.y}
            </p>
            <button type="button" onClick={() => shiftMonth(1)} className="p-1 rounded-md hover:bg-purple-500/10" aria-label="Next month">
              <ChevronRight className="w-4 h-4" style={{ color: 'var(--foreground-muted)' }} />
            </button>
          </div>

          <div className="grid grid-cols-7 mb-1">
            {WEEKDAYS.map((day) => (
              <div key={day} className="h-7 text-[10px] font-bold uppercase tracking-wider flex items-center justify-center" style={{ color: 'var(--foreground-muted)' }}>
                {day}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7">
            {cells.map((cell) => {
              const selected = cell.key === value
              const off = disabled(cell.key)
              return (
                <button
                  key={cell.key}
                  type="button"
                  disabled={off}
                  onClick={() => pick(cell.key)}
                  className={cn('h-9 text-xs font-medium flex items-center justify-center', (cell.outside || off) && 'opacity-35', off && 'cursor-not-allowed')}
                  style={{ color: selected ? undefined : 'var(--foreground)' }}
                >
                  <span
                    className={cn(
                      'inline-flex w-8 h-8 items-center justify-center rounded-full transition-colors',
                      selected && 'bg-purple-600 text-white',
                      !selected && cell.key === today && 'ring-1 ring-purple-400',
                      !selected && !off && 'hover:bg-purple-500/15',
                    )}
                  >
                    {cell.day}
                  </span>
                </button>
              )
            })}
          </div>

          <div className="mt-2 flex items-center justify-between">
            {value ? (
              <button type="button" onClick={() => { onChange(''); setOpen(false) }} className="text-[11px] font-medium hover:underline" style={{ color: 'var(--foreground-muted)' }}>
                Clear
              </button>
            ) : <span />}
            {!disabled(today) && (
              <button type="button" onClick={() => pick(today)} className="text-[11px] font-medium text-purple-700 dark:text-purple-400 hover:underline">
                Today
              </button>
            )}
          </div>
        </div>
      ) : null}
    </div>
  )
}
