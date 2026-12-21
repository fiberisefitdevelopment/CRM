'use client'

// Calendar of nutritionist consultations (day / week / month), like Google Calendar.
// Reads the same bookings that create the Google Calendar events, so it always
// matches. Times are IST. Clicking a session opens the customer.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Loader2, RefreshCw } from 'lucide-react'
import { apiFetch } from '@/lib/auth'
import { cn } from '@/lib/utils'
import type { AppointmentItem, ConsultationRow, SessionState } from '@/src/services/consultations/consultations.service'

type View = 'day' | 'week' | 'month'
interface Blocked { date: string; from?: string; to?: string; reason?: string }
interface Availability { workingDays: number[]; openTime: string; closeTime: string; blocked: Blocked[] }

const IST_MS = 330 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000
const HOUR_PX = 56
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

const STATE_STYLE: Record<SessionState, string> = {
  upcoming: 'bg-blue-500/15 border-blue-500/50 text-blue-800 dark:text-blue-300',
  in_progress: 'bg-purple-500/20 border-purple-500/60 text-purple-800 dark:text-purple-300',
  needs_outcome: 'bg-amber-500/15 border-amber-500/50 text-amber-800 dark:text-amber-300',
  completed: 'bg-emerald-500/15 border-emerald-500/50 text-emerald-800 dark:text-emerald-300',
  no_show: 'bg-rose-500/15 border-rose-500/50 text-rose-800 dark:text-rose-300',
  cancelled: 'bg-zinc-500/10 border-zinc-500/40 text-zinc-600 dark:text-zinc-400 line-through',
}
const LEGEND: [SessionState, string][] = [
  ['upcoming', 'Upcoming'], ['in_progress', 'In progress'], ['needs_outcome', 'Mark outcome'], ['completed', 'Completed'], ['no_show', 'No-show'],
]

// ─── IST date helpers ("YYYY-MM-DD" keys) ────────────────────────────────────
const pad = (n: number) => String(n).padStart(2, '0')
const keyOf = (ms: number) => new Date(ms + IST_MS).toISOString().slice(0, 10)
const startOfKey = (key: string) => Date.parse(`${key}T00:00:00+05:30`)
const addDays = (key: string, n: number) => keyOf(startOfKey(key) + n * DAY_MS + 12 * 60 * 60 * 1000)
const weekdayOf = (key: string) => new Date(`${key}T00:00:00Z`).getUTCDay()
const minutesOfDay = (ms: number) => Math.round(((ms + IST_MS) % DAY_MS) / 60000)
const toMin = (t: string | undefined, fallback: number) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t || '')
  return m ? Number(m[1]) * 60 + Number(m[2]) : fallback
}
const timeLabel = (ms: number) =>
  new Date(ms).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true })
const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 || h === 24 ? 'AM' : 'PM'}`
const mondayOf = (key: string) => addDays(key, -((weekdayOf(key) + 6) % 7))

function rangeFor(view: View, anchor: string) {
  if (view === 'day') return { start: anchor, days: 1 }
  if (view === 'week') return { start: mondayOf(anchor), days: 7 }
  const first = `${anchor.slice(0, 8)}01`
  return { start: mondayOf(first), days: 42 } // 6 weeks covering the month
}

function title(view: View, anchor: string) {
  const [y, m, d] = anchor.split('-').map(Number)
  if (view === 'month') return `${MONTHS[m - 1]} ${y}`
  if (view === 'day') return `${WEEKDAYS[weekdayOf(anchor)]}, ${d} ${MONTHS[m - 1]} ${y}`
  const start = mondayOf(anchor)
  const end = addDays(start, 6)
  const [, sm, sd] = start.split('-').map(Number)
  const [ey, em, ed] = end.split('-').map(Number)
  return sm === em ? `${sd}–${ed} ${MONTHS[em - 1]} ${ey}` : `${sd} ${MONTHS[sm - 1].slice(0, 3)} – ${ed} ${MONTHS[em - 1].slice(0, 3)} ${ey}`
}

export function ConsultationCalendar({ mode, onOpen, refreshKey }: {
  mode: 'all' | 'live' | 'test'
  onOpen: (customer: ConsultationRow) => void
  refreshKey?: number
}) {
  const today = keyOf(Date.now())
  const [view, setView] = useState<View>('week')
  const [anchor, setAnchor] = useState(today)
  const [showCancelled, setShowCancelled] = useState(false)
  const [items, setItems] = useState<AppointmentItem[]>([])
  const [availability, setAvailability] = useState<Availability | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [now, setNow] = useState(Date.now())

  const range = useMemo(() => rangeFor(view, anchor), [view, anchor])
  const days = useMemo(() => Array.from({ length: range.days }, (_, i) => addDays(range.start, i)), [range])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const from = startOfKey(range.start)
      const to = from + range.days * DAY_MS
      const params = new URLSearchParams({ from: String(from), to: String(to), mode, ...(showCancelled ? { cancelled: '1' } : {}) })
      const res = await apiFetch(`/api/nutritionist/calendar?${params}`)
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not load the calendar')
      setItems(data.items || [])
      setAvailability(data.availability || null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the calendar')
    } finally {
      setLoading(false)
    }
  }, [range, mode, showCancelled])

  useEffect(() => { void load() }, [load, refreshKey])
  // Keep the "now" line moving and statuses fresh.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(t)
  }, [])

  const byDay = useMemo(() => {
    const map = new Map<string, AppointmentItem[]>()
    for (const item of items) {
      const k = keyOf(item.session.start)
      map.set(k, [...(map.get(k) || []), item])
    }
    return map
  }, [items])

  const move = (dir: -1 | 1) => {
    if (view === 'day') setAnchor(addDays(anchor, dir))
    else if (view === 'week') setAnchor(addDays(anchor, dir * 7))
    else {
      const [y, m] = anchor.split('-').map(Number)
      const dt = new Date(Date.UTC(y, m - 1 + dir, 1))
      setAnchor(`${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-01`)
    }
  }

  const leaveFor = (key: string) => (availability?.blocked || []).filter((b) => b.date === key)
  const isOffDay = (key: string) => Boolean(availability && !availability.workingDays.includes(weekdayOf(key)))

  const btn = 'px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors hover:border-purple-500/50'
  const btnStyle = { backgroundColor: 'var(--background)', borderColor: 'var(--border)', color: 'var(--foreground)' }

  return (
    <div className="crm-card overflow-hidden">
      {/* Toolbar */}
      <div className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b" style={{ borderColor: 'var(--border)' }}>
        <div className="flex items-center gap-2">
          <button type="button" className={btn} style={btnStyle} onClick={() => setAnchor(today)}>Today</button>
          <button type="button" aria-label="Previous" className="p-1.5 rounded-lg hover:bg-purple-500/10" onClick={() => move(-1)}>
            <ChevronLeft className="w-4 h-4" style={{ color: 'var(--foreground)' }} />
          </button>
          <button type="button" aria-label="Next" className="p-1.5 rounded-lg hover:bg-purple-500/10" onClick={() => move(1)}>
            <ChevronRight className="w-4 h-4" style={{ color: 'var(--foreground)' }} />
          </button>
          <h2 className="text-lg font-semibold ml-1" style={{ color: 'var(--foreground)' }}>{title(view, anchor)}</h2>
          {loading && <Loader2 className="w-4 h-4 animate-spin text-purple-500" />}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs cursor-pointer" style={{ color: 'var(--foreground-muted)' }}>
            <input type="checkbox" checked={showCancelled} onChange={(e) => setShowCancelled(e.target.checked)} className="accent-purple-600" />
            Show cancelled
          </label>
          <button type="button" aria-label="Refresh" className={btn} style={btnStyle} onClick={() => void load()}>
            <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />
          </button>
          <div className="flex rounded-lg border overflow-hidden" style={{ borderColor: 'var(--border)' }}>
            {(['day', 'week', 'month'] as View[]).map((v) => (
              <button key={v} type="button" onClick={() => setView(v)}
                className={cn('px-3 py-1.5 text-xs font-medium capitalize', view === v ? 'bg-purple-500/20 text-purple-700 dark:text-purple-300' : '')}
                style={view === v ? undefined : { color: 'var(--foreground-muted)' }}>
                {v}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error && <p className="px-4 py-3 text-sm text-rose-700 dark:text-rose-400">{error}</p>}

      {view === 'month' ? (
        <MonthGrid days={days} anchor={anchor} today={today} byDay={byDay} leaveFor={leaveFor} isOffDay={isOffDay} onOpen={onOpen}
          onDay={(k) => { setAnchor(k); setView('day') }} />
      ) : (
        <TimeGrid days={days} today={today} now={now} items={items} byDay={byDay} availability={availability}
          leaveFor={leaveFor} isOffDay={isOffDay} onOpen={onOpen} onDay={(k) => { setAnchor(k); setView('day') }} />
      )}

      <div className="px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-t text-xs" style={{ borderColor: 'var(--border)', color: 'var(--foreground-muted)' }}>
        {LEGEND.map(([state, label]) => (
          <span key={state} className="inline-flex items-center gap-1.5">
            <span className={cn('w-3 h-3 rounded border', STATE_STYLE[state])} /> {label}
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded border border-dashed border-zinc-400 bg-zinc-500/10" /> Leave / closed
        </span>
        <span className="ml-auto">{items.length} session{items.length === 1 ? '' : 's'} shown · times in IST</span>
      </div>
    </div>
  )
}

// ─── Day / week ──────────────────────────────────────────────────────────────

function TimeGrid({ days, today, now, items, byDay, availability, leaveFor, isOffDay, onOpen, onDay }: {
  days: string[]; today: string; now: number; items: AppointmentItem[]; byDay: Map<string, AppointmentItem[]>
  availability: Availability | null; leaveFor: (k: string) => Blocked[]; isOffDay: (k: string) => boolean
  onOpen: (c: ConsultationRow) => void; onDay: (k: string) => void
}) {
  // Hours shown: working hours, stretched to fit any session outside them.
  const open = toMin(availability?.openTime, 12 * 60)
  const close = toMin(availability?.closeTime, 20 * 60)
  let startMin = Math.floor(Math.min(open, ...items.map((i) => minutesOfDay(i.session.start))) / 60) * 60
  let endMin = Math.ceil(Math.max(close, ...items.map((i) => minutesOfDay(i.session.end) || 24 * 60)) / 60) * 60
  startMin = Math.max(0, startMin - 60)
  endMin = Math.min(24 * 60, endMin + 60)
  const hours = Array.from({ length: (endMin - startMin) / 60 }, (_, i) => startMin / 60 + i)
  const px = (min: number) => ((min - startMin) / 60) * HOUR_PX
  const height = px(endMin)

  return (
    <div className="overflow-x-auto">
      <div style={{ minWidth: days.length > 1 ? 760 : undefined }}>
        {/* Day headers */}
        <div className="grid border-b sticky top-0 z-10" style={{ gridTemplateColumns: `56px repeat(${days.length}, 1fr)`, borderColor: 'var(--border)', backgroundColor: 'var(--card)' }}>
          <div />
          {days.map((k) => {
            const isToday = k === today
            const count = (byDay.get(k) || []).length
            return (
              <button key={k} type="button" onClick={() => onDay(k)} className="py-2 text-center border-l hover:bg-purple-500/5" style={{ borderColor: 'var(--border)' }}>
                <div className="text-[11px] uppercase tracking-wider" style={{ color: 'var(--foreground-muted)' }}>{WEEKDAYS[weekdayOf(k)]}</div>
                <div className={cn('mx-auto mt-0.5 w-8 h-8 rounded-full flex items-center justify-center text-base font-semibold', isToday && 'bg-purple-600 text-white')}
                  style={isToday ? undefined : { color: 'var(--foreground)' }}>
                  {Number(k.slice(8))}
                </div>
                <div className="text-[10px] mt-0.5 h-3" style={{ color: 'var(--foreground-muted)' }}>{count ? `${count} session${count > 1 ? 's' : ''}` : ''}</div>
              </button>
            )
          })}
        </div>

        {/* Grid */}
        <div className="grid relative" style={{ gridTemplateColumns: `56px repeat(${days.length}, 1fr)`, height }}>
          <div className="relative">
            {hours.map((h) => (
              <div key={h} className="absolute right-2 text-[10px] -translate-y-1/2" style={{ top: px(h * 60), color: 'var(--foreground-muted)' }}>
                {h === startMin / 60 ? '' : hourLabel(h)}
              </div>
            ))}
          </div>
          {days.map((k) => {
            const off = isOffDay(k)
            const leave = leaveFor(k)
            const wholeDay = leave.find((b) => !b.from)
            const dayStart = startOfKey(k)
            return (
              <div key={k} className="relative border-l" style={{ borderColor: 'var(--border)' }}>
                {hours.map((h) => (
                  <div key={h} className="absolute inset-x-0 border-t" style={{ top: px(h * 60), borderColor: 'var(--border)', opacity: 0.6 }} />
                ))}
                {/* Outside working hours */}
                {!off && !wholeDay && (
                  <>
                    <div className="absolute inset-x-0 bg-zinc-500/[0.06]" style={{ top: 0, height: Math.max(0, px(open)) }} />
                    <div className="absolute inset-x-0 bg-zinc-500/[0.06]" style={{ top: px(close), height: Math.max(0, height - px(close)) }} />
                  </>
                )}
                {(off || wholeDay) && (
                  <div className="absolute inset-0 bg-zinc-500/10 flex items-start justify-center pt-3">
                    <span className="text-[11px] px-2 py-0.5 rounded border border-dashed border-zinc-400" style={{ color: 'var(--foreground-muted)' }}>
                      {wholeDay ? `Leave${wholeDay.reason ? ` · ${wholeDay.reason}` : ''}` : 'Closed'}
                    </span>
                  </div>
                )}
                {leave.filter((b) => b.from).map((b, i) => {
                  const top = px(toMin(b.from, 0))
                  const bottom = px(toMin(b.to, 24 * 60))
                  return (
                    <div key={i} className="absolute inset-x-1 rounded border border-dashed border-zinc-400 bg-zinc-500/10 px-1.5 py-0.5 overflow-hidden"
                      style={{ top, height: Math.max(14, bottom - top) }}>
                      <span className="text-[10px]" style={{ color: 'var(--foreground-muted)' }}>Leave {b.from}–{b.to}{b.reason ? ` · ${b.reason}` : ''}</span>
                    </div>
                  )
                })}
                {/* Sessions */}
                {(byDay.get(k) || []).map(({ session: s, customer: c }) => {
                  const top = px(minutesOfDay(s.start))
                  const h = Math.max(22, ((s.end - s.start) / 3_600_000) * HOUR_PX - 2)
                  return (
                    <button key={`${s.id}-${s.start}`} type="button" onClick={() => onOpen(c)}
                      title={`${c.customerName} · ${c.orderName} · Session ${s.sessionNumber}/${c.sessionsAllowed}`}
                      className={cn('absolute left-1 right-1 rounded-md border-l-4 border px-1.5 py-1 text-left overflow-hidden hover:shadow-md transition-shadow z-[1]', STATE_STYLE[s.state])}
                      style={{ top: top + 1, height: h }}>
                      <div className="text-[11px] font-semibold truncate">
                        {c.customerName}{c.mode === 'test' && <span className="ml-1 text-[9px] font-bold opacity-80">TEST</span>}
                      </div>
                      <div className="text-[10px] truncate opacity-90">
                        {timeLabel(s.start)} · {s.sessionNumber}/{c.sessionsAllowed} · {s.language === 'hindi' ? 'Hindi' : 'English'}
                      </div>
                    </button>
                  )
                })}
                {/* Now line */}
                {k === today && now >= dayStart && (() => {
                  const m = minutesOfDay(now)
                  if (m < startMin || m > endMin) return null
                  return (
                    <div className="absolute inset-x-0 z-[2] pointer-events-none" style={{ top: px(m) }}>
                      <div className="h-0.5 bg-rose-500" />
                      <div className="absolute -left-1 -top-1 w-2.5 h-2.5 rounded-full bg-rose-500" />
                    </div>
                  )
                })()}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

// ─── Month ───────────────────────────────────────────────────────────────────

function MonthGrid({ days, anchor, today, byDay, leaveFor, isOffDay, onOpen, onDay }: {
  days: string[]; anchor: string; today: string; byDay: Map<string, AppointmentItem[]>
  leaveFor: (k: string) => Blocked[]; isOffDay: (k: string) => boolean
  onOpen: (c: ConsultationRow) => void; onDay: (k: string) => void
}) {
  const month = anchor.slice(0, 7)
  return (
    <div className="overflow-x-auto">
      <div style={{ minWidth: 700 }}>
        <div className="grid grid-cols-7 border-b" style={{ borderColor: 'var(--border)' }}>
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
            <div key={d} className="py-2 text-center text-[11px] uppercase tracking-wider" style={{ color: 'var(--foreground-muted)' }}>{d}</div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {days.map((k) => {
            const list = byDay.get(k) || []
            const inMonth = k.startsWith(month)
            const leave = leaveFor(k)
            const closed = isOffDay(k) || leave.some((b) => !b.from)
            return (
              <div key={k} className={cn('min-h-28 border-b border-r p-1.5 space-y-1', closed && 'bg-zinc-500/[0.07]', !inMonth && 'opacity-45')}
                style={{ borderColor: 'var(--border)' }}>
                <button type="button" onClick={() => onDay(k)}
                  className={cn('w-7 h-7 rounded-full text-xs font-semibold flex items-center justify-center hover:bg-purple-500/15', k === today && 'bg-purple-600 text-white hover:bg-purple-600')}
                  style={k === today ? undefined : { color: 'var(--foreground)' }}>
                  {Number(k.slice(8))}
                </button>
                {leave.length > 0 && (
                  <div className="text-[10px] px-1.5 py-0.5 rounded border border-dashed border-zinc-400 truncate" style={{ color: 'var(--foreground-muted)' }}>
                    {leave.some((b) => !b.from) ? 'Leave' : `Leave ${leave[0].from}–${leave[0].to}`}{leave[0].reason ? ` · ${leave[0].reason}` : ''}
                  </div>
                )}
                {list.slice(0, 3).map(({ session: s, customer: c }) => (
                  <button key={`${s.id}-${s.start}`} type="button" onClick={() => onOpen(c)}
                    className={cn('w-full text-left text-[10px] px-1.5 py-0.5 rounded border-l-4 border truncate', STATE_STYLE[s.state])}>
                    <span className="font-semibold">{timeLabel(s.start)}</span> {c.customerName}
                  </button>
                ))}
                {list.length > 3 && (
                  <button type="button" onClick={() => onDay(k)} className="text-[10px] font-medium text-purple-700 dark:text-purple-400 hover:underline">
                    +{list.length - 3} more
                  </button>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
