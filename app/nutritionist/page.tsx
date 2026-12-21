'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Loader2,
  MessageCircle,
  RefreshCw,
  Repeat,
  Clock,
  CalendarPlus,
  MailPlus,
  Plus,
  Trash2,
  TrendingDown,
  Send,
  Search,
  Star,
  UserX,
  Users,
  X,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react'
import { apiFetch } from '@/lib/auth'
import { FilterSelect } from '@/components/ui/FilterSelect'
import { DatePicker } from '@/components/ui/DatePicker'
import { ConsultationCalendar } from '@/components/nutritionist/ConsultationCalendar'
import { PLAN_SECTIONS, type PlanData } from '@/src/services/consultations/planSections'
import type {
  AppointmentFilter,
  AppointmentItem,
  ConsultationRow,
  ConsultationStats,
  CustomerFilter,
  CustomerState,
  SessionRow,
  SessionState,
} from '@/src/services/consultations/consultations.service'

// ─── Formatting ──────────────────────────────────────────────────────────────

const TZ = 'Asia/Kolkata'
const fmtDate = (ms: number) =>
  new Date(ms).toLocaleDateString('en-IN', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
const fmtTime = (ms: number) =>
  new Date(ms).toLocaleTimeString('en-IN', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true })
const phoneLabel = (p: string) => (p?.length === 12 ? `+91 ${p.slice(2, 7)} ${p.slice(7)}` : p ? `+${p}` : '—')

const SESSION_BADGE: Record<SessionState, { label: string; cls: string }> = {
  upcoming: { label: 'Upcoming', cls: 'bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30' },
  in_progress: { label: 'In progress', cls: 'bg-purple-500/15 text-purple-700 dark:text-purple-400 border-purple-500/30' },
  needs_outcome: { label: 'Mark outcome', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30' },
  completed: { label: 'Completed', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30' },
  no_show: { label: 'No-show', cls: 'bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/30' },
  cancelled: { label: 'Cancelled', cls: 'bg-zinc-500/15 text-zinc-700 dark:text-zinc-400 border-zinc-500/30' },
}

const CUSTOMER_BADGE: Record<CustomerState, { label: string; cls: string }> = {
  invite_not_sent: { label: 'Invite not sent', cls: 'bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/30' },
  pending_booking: { label: 'Pending booking', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30' },
  follow_up_due: { label: 'Follow-up due', cls: 'bg-orange-500/15 text-orange-700 dark:text-orange-400 border-orange-500/30' },
  booked: { label: 'Booked', cls: 'bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30' },
  completed: { label: 'All sessions done', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30' },
  order_cancelled: { label: 'Order cancelled', cls: 'bg-zinc-500/15 text-zinc-700 dark:text-zinc-400 border-zinc-500/30' },
}

// Text fields in this page: padded, theme colours, purple focus ring (matches FilterSelect / DatePicker).
const FIELD_CLS =
  'w-full px-3 py-2.5 rounded-lg border text-sm leading-relaxed transition-colors resize-y ' +
  'placeholder:text-[var(--foreground-muted)] placeholder:opacity-80 ' +
  'focus:outline-none focus:border-purple-500/50 focus:ring-2 focus:ring-purple-500/15'
const FIELD_STYLE = { backgroundColor: 'var(--background)', borderColor: 'var(--border)', color: 'var(--foreground)' }

function Badge({ label, cls }: { label: string; cls: string }) {
  return <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border whitespace-nowrap ${cls}`}>{label}</span>
}

function TestTag({ mode }: { mode: string }) {
  if (mode !== 'test') return null
  return <span className="ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-bold bg-yellow-500/20 text-yellow-700 dark:text-yellow-400">TEST</span>
}

// ─── Page ────────────────────────────────────────────────────────────────────

type Tab = 'appointments' | 'customers'
type Mode = 'all' | 'live' | 'test'

interface PageData<T> {
  stats: ConsultationStats
  items: T[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

const MODE_OPTIONS = [
  { value: 'all', label: 'Live + test' },
  { value: 'live', label: 'Live only' },
  { value: 'test', label: 'Test only' },
]

const APPT_FILTERS: [AppointmentFilter, string][] = [
  ['today', 'Today'], ['upcoming', 'Upcoming'], ['needs_outcome', 'Needs outcome'], ['past', 'Past'], ['all', 'All'],
]
const CUST_FILTERS: [CustomerFilter, string][] = [
  ['all', 'All'], ['pending_booking', 'Pending booking'], ['follow_up_due', 'Follow-up due'], ['invite_not_sent', 'Invite not sent'], ['booked', 'Booked'],
  ['completed', 'All sessions done'], ['pack_ending', 'Pack ending soon'], ['order_cancelled', 'Order cancelled'],
]

export default function NutritionistPage() {
  const [mode, setMode] = useState<Mode>('all')
  const [tab, setTab] = useState<Tab>('appointments')
  const [apptFilter, setApptFilter] = useState<AppointmentFilter>('today')
  const [custFilter, setCustFilter] = useState<CustomerFilter>('all')
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)

  const [data, setData] = useState<PageData<AppointmentItem | ConsultationRow> | null>(null)
  const [dataTab, setDataTab] = useState<Tab>('appointments')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<ConsultationRow | null>(null)
  const [showAvailability, setShowAvailability] = useState(false)
  const [layout, setLayoutState] = useState<'list' | 'calendar'>('list')
  const [calendarKey, setCalendarKey] = useState(0)
  // Remember List / Calendar between visits (read after mount to keep SSR markup stable).
  useEffect(() => {
    if (window.localStorage.getItem('consult-layout') === 'calendar') setLayoutState('calendar')
  }, [])
  const setLayout = (next: 'list' | 'calendar') => {
    setLayoutState(next)
    window.localStorage.setItem('consult-layout', next)
  }
  const requestId = useRef(0)

  // Debounce typing so every keystroke is not a request.
  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput.trim()), 300)
    return () => clearTimeout(t)
  }, [searchInput])

  // Any change of what is shown starts again at page 1.
  useEffect(() => setPage(1), [mode, tab, apptFilter, custFilter, search, pageSize])

  const filter = tab === 'appointments' ? apptFilter : custFilter

  const load = useCallback(
    async (opts: { silent?: boolean } = {}) => {
      const id = ++requestId.current
      if (!opts.silent) setLoading(true)
      try {
        const params = new URLSearchParams({
          view: tab, filter, mode, page: String(page), pageSize: String(pageSize),
        })
        if (search) params.set('search', search)
        const res = await apiFetch(`/api/nutritionist/consultations?${params}`)
        const body = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`)
        if (id !== requestId.current) return // a newer request is on its way
        setData(body)
        setDataTab(tab)
        setError(null)
        if (body.page !== page) setPage(body.page)
      } catch (e) {
        if (id === requestId.current) setError(e instanceof Error ? e.message : 'Could not load consultations')
      } finally {
        if (id === requestId.current) setLoading(false)
      }
    },
    [tab, filter, mode, page, pageSize, search],
  )

  useEffect(() => {
    void load()
  }, [load])

  // Quiet refresh every minute; keeps what is on screen until new data arrives.
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void load({ silent: true })
    }, 60_000)
    return () => clearInterval(timer)
  }, [load])

  const stats = data?.stats || null
  const showingTab = data ? dataTab : tab
  const firstLoad = loading && !data

  const goTo = (nextTab: Tab, nextFilter: string) => {
    setTab(nextTab)
    if (nextTab === 'appointments') setApptFilter(nextFilter as AppointmentFilter)
    else setCustFilter(nextFilter as CustomerFilter)
  }

  const onUpdated = (row: ConsultationRow) => {
    setSelected(row)
    void load({ silent: true })
    setCalendarKey((k) => k + 1)
  }

  return (
    <main className="ml-0 lg:ml-64 p-4 lg:p-6">
      <div className="max-w-7xl mx-auto mt-20 space-y-6">
        {/* Header */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h1 className="text-2xl lg:text-3xl font-bold mb-1" style={{ color: 'var(--foreground)' }}>
              Nutritionist Consultations
            </h1>
            <p className="text-sm" style={{ color: 'var(--foreground-muted)' }}>
              Appointments, customer details and consultation status. All times in IST.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-lg border overflow-hidden" style={{ borderColor: 'var(--border)' }} role="tablist" aria-label="Layout">
              {(['list', 'calendar'] as const).map((l) => (
                <button key={l} type="button" role="tab" aria-selected={layout === l} onClick={() => setLayout(l)}
                  className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium capitalize ${layout === l ? 'bg-purple-500/20 text-purple-700 dark:text-purple-300' : ''}`}
                  style={layout === l ? undefined : { color: 'var(--foreground-muted)', backgroundColor: 'var(--background)' }}>
                  {l === 'list' ? <ClipboardList className="w-3.5 h-3.5" /> : <CalendarDays className="w-3.5 h-3.5" />} {l}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setShowAvailability(true)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors hover:border-purple-500/50"
              style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)', color: 'var(--foreground)' }}
            >
              <Clock className="w-3.5 h-3.5" /> Availability
            </button>
            <FilterSelect
              className="w-40"
              aria-label="Live or test records"
              value={mode}
              onChange={(v) => setMode(v as Mode)}
              options={MODE_OPTIONS}
            />
            <button
              type="button"
              onClick={() => void load()}
              disabled={loading}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors hover:border-purple-500/50 disabled:opacity-60"
              style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)', color: 'var(--foreground)' }}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </div>
        </div>

        {error && (
          <div className="crm-card p-4 flex items-center gap-2 text-rose-700 dark:text-rose-400 text-sm">
            <AlertTriangle className="w-4 h-4" /> {error}
          </div>
        )}

        {/* Stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3">
          <Stat icon={CalendarDays} label="Today's sessions" value={stats?.todaySessions} tone="text-purple-700 dark:text-purple-400" onClick={() => goTo('appointments', 'today')} />
          <Stat icon={CalendarClock} label="Upcoming" value={stats?.upcomingSessions} tone="text-blue-700 dark:text-blue-400" onClick={() => goTo('appointments', 'upcoming')} />
          <Stat icon={AlertTriangle} label="Needs outcome" value={stats?.needsOutcome} tone="text-amber-700 dark:text-amber-400" onClick={() => goTo('appointments', 'needs_outcome')} />
          <Stat icon={ClipboardList} label="Pending booking" value={stats ? stats.pendingBooking + stats.inviteNotSent : undefined} tone="text-amber-700 dark:text-amber-400" onClick={() => goTo('customers', 'pending_booking')} />
          <Stat icon={Repeat} label="Follow-up due" value={stats?.followUpDue} tone="text-orange-700 dark:text-orange-400" onClick={() => goTo('customers', 'follow_up_due')} />
          <Stat icon={CheckCircle2} label="Sessions done" value={stats?.completedSessions} tone="text-emerald-700 dark:text-emerald-400" onClick={() => goTo('appointments', 'past')} />
          <Stat icon={Users} label="Customers" value={stats?.customers} tone="text-zinc-700 dark:text-zinc-300" onClick={() => goTo('customers', 'all')} />
        </div>

        {stats && <Insights stats={stats} onPackEnding={() => goTo('customers', 'pack_ending')} />}

        {layout === 'calendar' && <ConsultationCalendar mode={mode} onOpen={setSelected} refreshKey={calendarKey} />}

        {/* Tabs + search + list */}
        <div className={`crm-card overflow-hidden ${layout === 'calendar' ? 'hidden' : ''}`}>
          <div className="p-4 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex gap-1">
                {(['appointments', 'customers'] as Tab[]).map((t) => (
                  <button key={t} type="button" onClick={() => setTab(t)}
                    className={`px-4 py-2 rounded-lg text-sm font-medium capitalize transition ${tab === t ? 'bg-purple-500/20 text-purple-700 dark:text-purple-300 border border-purple-500/40' : 'border border-transparent'}`}
                    style={tab === t ? undefined : { color: 'var(--foreground-muted)' }}>
                    {t}
                  </button>
                ))}
              </div>
              <div className="relative md:w-80">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--foreground-muted)' }} />
                <input value={searchInput} onChange={(e) => setSearchInput(e.target.value)} placeholder="Search name, order, phone, email"
                  className="crm-input w-full pl-9 pr-8 text-sm py-2" />
                {searchInput && (
                  <button type="button" aria-label="Clear search" onClick={() => setSearchInput('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded hover:bg-white/10">
                    <X className="w-3.5 h-3.5" style={{ color: 'var(--foreground-muted)' }} />
                  </button>
                )}
              </div>
            </div>

            {tab === 'appointments'
              ? <Chips value={apptFilter} onChange={setApptFilter} options={APPT_FILTERS} />
              : <Chips value={custFilter} onChange={setCustFilter} options={CUST_FILTERS} />}
          </div>

          <div className="relative">
            {loading && data && (
              <div className="absolute inset-x-0 top-0 h-0.5 overflow-hidden z-10">
                <div className="h-full w-1/3 bg-purple-500 animate-[consult-progress_1s_ease-in-out_infinite]" />
              </div>
            )}
            <div className={`transition-opacity duration-150 ${loading && data ? 'opacity-60' : 'opacity-100'}`}>
              {firstLoad ? (
                <SkeletonRows />
              ) : showingTab === 'appointments' ? (
                <AppointmentsTable items={(data?.items || []) as AppointmentItem[]} onOpen={setSelected} />
              ) : (
                <CustomersTable items={(data?.items || []) as ConsultationRow[]} onOpen={setSelected} />
              )}
            </div>
          </div>

          {data && data.total > 0 && (
            <div className="border-t" style={{ borderColor: 'var(--border)' }}>
              <Pager
                page={data.page}
                totalPages={data.totalPages}
                total={data.total}
                pageSize={pageSize}
                onPage={setPage}
                onPageSize={setPageSize}
                noun={showingTab === 'appointments' ? 'appointments' : 'customers'}
              />
            </div>
          )}
        </div>
      </div>

      <style>{`@keyframes consult-progress { 0% { transform: translateX(-100%) } 100% { transform: translateX(300%) } }`}</style>

      {showAvailability && <AvailabilityModal onClose={() => setShowAvailability(false)} onOpenCustomer={(orderName) => {
        setShowAvailability(false)
        setSearchInput(orderName)
        goTo('customers', 'all')
      }} />}
      {selected && <CustomerDrawer customer={selected} onClose={() => setSelected(null)} onUpdated={onUpdated} />}
    </main>
  )
}

// ─── Pieces ──────────────────────────────────────────────────────────────────

const PAGE_SIZES = [10, 20, 25, 50, 100]

function Pager({ page, totalPages, total, pageSize, onPage, onPageSize, noun }: {
  page: number; totalPages: number; total: number; pageSize: number
  onPage: (page: number) => void; onPageSize: (size: number) => void; noun: string
}) {
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1
  const end = Math.min(total, page * pageSize)
  const btn = 'h-9 w-9 rounded-lg border inline-flex items-center justify-center transition-colors hover:border-purple-500/50 disabled:opacity-30 disabled:hover:border-current'
  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-3 px-4 py-3 text-sm" style={{ color: 'var(--foreground-muted)' }}>
      <div className="flex items-center gap-2">
        <span>Rows</span>
        <FilterSelect
          className="w-[76px]"
          aria-label="Items per page"
          value={String(pageSize)}
          onChange={(v) => onPageSize(Number(v))}
          options={PAGE_SIZES.map((n) => ({ value: String(n), label: String(n) }))}
        />
      </div>
      <span className="sm:ml-auto">{start}–{end} of {total} {noun}</span>
      <div className="flex items-center gap-2">
        <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => onPage(Math.max(1, page - 1))}
          className={btn} style={{ borderColor: 'var(--border)' }}>
          <ChevronLeft className="w-4 h-4" />
        </button>
        <span className="tabular-nums">{page} / {Math.max(1, totalPages)}</span>
        <button type="button" aria-label="Next page" disabled={page >= totalPages} onClick={() => onPage(page + 1)}
          className={btn} style={{ borderColor: 'var(--border)' }}>
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  )
}

function Stat({ icon: Icon, label, value, tone, onClick }: {
  icon: typeof Users; label: string; value: number | undefined; tone: string; onClick: () => void
}) {
  return (
    <button onClick={onClick} className="crm-card p-4 text-left hover:border-purple-500/40 transition">
      <Icon className={`w-5 h-5 mb-2 ${tone}`} />
      <p className="text-2xl font-bold" style={{ color: 'var(--foreground)' }}>{value ?? '—'}</p>
      <p className="text-xs" style={{ color: 'var(--foreground-muted)' }}>{label}</p>
    </button>
  )
}

function Chips<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map(([key, label]) => (
        <button key={key} onClick={() => onChange(key)}
          className={`px-3 py-1 rounded-full text-xs border transition ${value === key ? 'bg-purple-500/20 text-purple-700 dark:text-purple-300 border-purple-500/40' : ''}`}
          style={value === key ? undefined : { color: 'var(--foreground-muted)', borderColor: 'var(--border)' }}>
          {label}
        </button>
      ))}
    </div>
  )
}

function Empty({ text }: { text: string }) {
  return (
    <div className="py-14 text-center text-sm" style={{ color: 'var(--foreground-muted)' }}>
      {text}
    </div>
  )
}

function SkeletonRows() {
  return (
    <div className="px-4 pb-4 space-y-2">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="h-12 rounded-lg animate-pulse" style={{ backgroundColor: 'var(--border)', opacity: 0.35 }} />
      ))}
    </div>
  )
}

function AppointmentsTable({ items, onOpen }: { items: AppointmentItem[]; onOpen: (row: ConsultationRow) => void }) {
  if (!items.length) return <Empty text="No appointments here." />
  return (
    <div className="overflow-x-auto px-4 pb-2">
      <table className="crm-table w-full text-sm">
        <thead>
          <tr><th>Date &amp; time</th><th>Customer</th><th>Session</th><th>Language</th><th>Call on WhatsApp</th><th>Goal</th><th>Status</th></tr>
        </thead>
        <tbody>
          {items.map(({ session: s, customer: c }) => (
            <tr key={s.id} className="cursor-pointer" onClick={() => onOpen(c)}>
              <td className="whitespace-nowrap"><div className="font-medium">{fmtTime(s.start)}</div><div className="text-xs opacity-70">{fmtDate(s.start)}</div></td>
              <td><div className="font-medium">{c.customerName}<TestTag mode={c.mode} /></div><div className="text-xs opacity-70">{c.orderName} · {c.packLabel}</div></td>
              <td>{s.sessionNumber} of {c.sessionsAllowed}</td>
              <td className="capitalize">{s.language}</td>
              <td onClick={(e) => e.stopPropagation()}>
                <a href={`https://wa.me/${s.callPhone}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap">
                  <MessageCircle className="w-3.5 h-3.5" /> {phoneLabel(s.callPhone)}
                </a>
              </td>
              <td className="max-w-[180px] truncate">{c.intake?.goal || '—'}</td>
              <td><Badge {...SESSION_BADGE[s.state]} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function CustomersTable({ items, onOpen }: { items: ConsultationRow[]; onOpen: (row: ConsultationRow) => void }) {
  if (!items.length) return <Empty text="No customers here." />
  return (
    <div className="overflow-x-auto px-4 pb-2">
      <table className="crm-table w-full text-sm">
        <thead>
          <tr><th>Customer</th><th>Order</th><th>Pack</th><th>Sessions</th><th>Next session</th><th>Payment</th><th>Status</th></tr>
        </thead>
        <tbody>
          {items.map((c) => (
            <tr key={c.orderId} className="cursor-pointer" onClick={() => onOpen(c)}>
              <td><div className="font-medium">{c.customerName}<TestTag mode={c.mode} /></div><div className="text-xs opacity-70">{phoneLabel(c.phone)}</div></td>
              <td>{c.orderName}</td>
              <td>{c.packLabel}</td>
              <td>{c.sessionsUsed} / {c.sessionsAllowed}</td>
              <td className="whitespace-nowrap">{c.nextSession ? `${fmtDate(c.nextSession.start)}, ${fmtTime(c.nextSession.start)}` : '—'}</td>
              <td className="uppercase text-xs">{c.paymentType}</td>
              <td><Badge {...CUSTOMER_BADGE[c.state]} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-[11px] uppercase tracking-wide mb-0.5" style={{ color: 'var(--foreground-muted)' }}>{label}</p>
      <div className="text-sm" style={{ color: 'var(--foreground)' }}>{children}</div>
    </div>
  )
}

function CustomerDrawer({ customer: c, onClose, onUpdated }: {
  customer: ConsultationRow; onClose: () => void; onUpdated: (row: ConsultationRow) => void
}) {
  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <aside className="relative w-full max-w-xl h-full overflow-y-auto p-6 space-y-6 border-l"
        style={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)' }}>
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold" style={{ color: 'var(--foreground)' }}>{c.customerName}<TestTag mode={c.mode} /></h2>
            <p className="text-sm" style={{ color: 'var(--foreground-muted)' }}>{c.orderName} · {c.packLabel}</p>
            <div className="mt-2"><Badge {...CUSTOMER_BADGE[c.state]} /></div>
          </div>
          <button onClick={onClose} aria-label="Close" className="p-1 rounded hover:bg-white/10"><X className="w-5 h-5" /></button>
        </div>

        <section className="grid grid-cols-2 gap-4">
          <Field label="Phone"><a href={`https://wa.me/${c.phone}`} target="_blank" rel="noreferrer" className="text-emerald-700 dark:text-emerald-400 hover:underline">{phoneLabel(c.phone)}</a></Field>
          <Field label="Email">{c.email || '—'}</Field>
          <Field label="Sessions">{c.sessionsUsed} used of {c.sessionsAllowed} · {c.sessionsLeft} left</Field>
          <Field label="Payment">{c.paymentType === 'cod' ? 'Cash on delivery' : 'Prepaid'}</Field>
          <Field label="Invite">{c.inviteSentAt ? `Sent ${fmtDate(c.inviteSentAt)}` : <span className="text-rose-700 dark:text-rose-400">Not sent{c.inviteError ? ` — ${c.inviteError}` : ''}</span>}</Field>
          <Field label="Order date">{fmtDate(c.createdAt)}</Field>
          <Field label="Pack ends (approx.)">
            <span className={c.packEndingSoon ? 'text-orange-700 dark:text-orange-400 font-medium' : undefined}>
              {fmtDate(c.packEndsAt)}{c.packEndingSoon ? ' · suggest a refill' : ''}
            </span>
          </Field>
        </section>

        <DrawerActions customer={c} onUpdated={onUpdated} />

        {c.state === 'follow_up_due' && <FollowUpPanel customer={c} onUpdated={onUpdated} />}

        <section>
          <h3 className="font-semibold mb-3" style={{ color: 'var(--foreground)' }}>Health details</h3>
          {c.intake ? (
            <div className="grid grid-cols-2 gap-4 crm-card p-4">
              <Field label="Goal">{c.intake.goal}</Field>
              <Field label="Diet">{c.intake.diet}</Field>
              <Field label="Age">{c.intake.age} years</Field>
              <Field label="Height / weight">{c.intake.heightCm} cm · {c.intake.weightKg} kg</Field>
              <div className="col-span-2"><Field label="Health conditions">{c.intake.conditions || 'None mentioned'}</Field></div>
            </div>
          ) : (
            <p className="text-sm" style={{ color: 'var(--foreground-muted)' }}>The customer fills this in when they book their first session.</p>
          )}
        </section>

        <WeightProgress customer={c} />

        <section>
          <h3 className="font-semibold mb-3" style={{ color: 'var(--foreground)' }}>Sessions</h3>
          {c.sessions.length ? (
            <div className="space-y-3">
              {c.sessions.map((s) => <SessionCard key={s.id} orderId={c.orderId} session={s} total={c.sessionsAllowed} onUpdated={onUpdated} />)}
            </div>
          ) : (
            <p className="text-sm" style={{ color: 'var(--foreground-muted)' }}>No session booked yet.</p>
          )}
        </section>
      </aside>
    </div>
  )
}

// ─── Insights, actions, progress, booking, availability ──────────────────────

function Insights({ stats, onPackEnding }: { stats: ConsultationStats; onPackEnding: () => void }) {
  const items: [string, string][] = [
    ['Sessions this month', String(stats.completedThisMonth)],
    ['Average rating', stats.avgRating === null ? '—' : `${stats.avgRating} ★ (${stats.ratingCount})`],
    ['Found it very helpful', stats.veryHelpfulPct === null ? '—' : `${stats.veryHelpfulPct}%`],
    ['No-show rate', `${stats.noShowRate}%`],
    ['Diet plans sent', String(stats.plansSent)],
  ]
  return (
    <div className="crm-card px-4 py-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
      {items.map(([label, value]) => (
        <div key={label}>
          <span style={{ color: 'var(--foreground-muted)' }}>{label}: </span>
          <span className="font-semibold" style={{ color: 'var(--foreground)' }}>{value}</span>
        </div>
      ))}
      {stats.packEndingSoon > 0 && (
        <button type="button" onClick={onPackEnding} className="ml-auto text-orange-700 dark:text-orange-400 font-medium hover:underline">
          {stats.packEndingSoon} pack{stats.packEndingSoon > 1 ? 's' : ''} ending soon →
        </button>
      )}
    </div>
  )
}

function DrawerActions({ customer: c, onUpdated }: { customer: ConsultationRow; onUpdated: (row: ConsultationRow) => void }) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [booking, setBooking] = useState(false)
  if (c.state === 'order_cancelled') return null

  const canInvite = c.sessionsLeft > 0 && c.state !== 'booked'
  const canBook = c.sessionsLeft > 0 || c.state === 'booked'

  const resend = async () => {
    if (!window.confirm(`Send the booking invitation to ${phoneLabel(c.phone)} on WhatsApp again?`)) return
    setBusy(true)
    setMsg(null)
    try {
      const res = await apiFetch(`/api/nutritionist/consultations/${c.orderId}/admin`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'resend_invite' }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not send the invite')
      onUpdated(data.consultation)
      setMsg({ ok: true, text: data.dryRun ? 'WhatsApp is in dry-run mode, so no message was sent.' : 'Invite sent on WhatsApp ✓' })
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not send the invite' })
    } finally {
      setBusy(false)
    }
  }

  if (!canInvite && !canBook) return null
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {canInvite && (
          <button disabled={busy} onClick={() => void resend()}
            className="px-3 py-1.5 rounded-lg text-xs font-medium border inline-flex items-center gap-1 disabled:opacity-40"
            style={{ color: 'var(--foreground)', borderColor: 'var(--border)' }}>
            <MailPlus className="w-3.5 h-3.5" /> Resend invite
          </button>
        )}
        {canBook && (
          <button disabled={busy} onClick={() => setBooking(true)}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-purple-500/20 text-purple-700 dark:text-purple-300 border border-purple-500/40 inline-flex items-center gap-1 disabled:opacity-40">
            <CalendarPlus className="w-3.5 h-3.5" /> {c.state === 'booked' ? 'Reschedule for customer' : 'Book for customer'}
          </button>
        )}
        {busy && <Loader2 className="w-4 h-4 animate-spin text-purple-500" />}
      </div>
      {msg && <p className={`text-xs ${msg.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>{msg.text}</p>}
      {booking && <BookForCustomer customer={c} onClose={() => setBooking(false)} onBooked={(row) => { onUpdated(row); setBooking(false); setMsg({ ok: true, text: 'Booked ✓ The customer gets the WhatsApp confirmation.' }) }} />}
    </section>
  )
}

function BookForCustomer({ customer: c, onClose, onBooked }: {
  customer: ConsultationRow; onClose: () => void; onBooked: (row: ConsultationRow) => void
}) {
  const [dates, setDates] = useState<{ date: string; label: string }[]>([])
  const [date, setDate] = useState('')
  const [slots, setSlots] = useState<{ start: number; label: string }[] | null>(null)
  const [start, setStart] = useState<number | null>(null)
  const [language, setLanguage] = useState<'english' | 'hindi'>(c.nextSession?.language || c.sessions[c.sessions.length - 1]?.language || 'english')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const rescheduling = c.state === 'booked'

  const call = useCallback(async (body: Record<string, unknown>) => {
    const res = await apiFetch(`/api/nutritionist/consultations/${c.orderId}/admin`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || 'Request failed')
    return data
  }, [c.orderId])

  useEffect(() => {
    call({ action: 'slots' })
      .then((d) => { setDates(d.dates || []); if (d.dates?.[0]) setDate(d.dates[0].date) })
      .catch((e) => setErr(e.message))
  }, [call])

  useEffect(() => {
    if (!date) return
    setSlots(null)
    setStart(null)
    call({ action: 'slots', date }).then((d) => setSlots(d.slots || [])).catch((e) => setErr(e.message))
  }, [date, call])

  const book = async () => {
    if (!start) return
    setBusy(true)
    setErr(null)
    try {
      const d = await call({ action: 'book', start, language })
      onBooked(d.consultation)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not book')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="crm-card p-4 space-y-3 border" style={{ borderColor: 'var(--border)' }}>
      <div className="flex items-center justify-between">
        <p className="font-medium" style={{ color: 'var(--foreground)' }}>
          {rescheduling ? `Move session ${c.nextSession?.sessionNumber}` : `Book session ${c.sessionsUsed + 1}`} for {c.customerName}
        </p>
        <button onClick={onClose} aria-label="Close" className="p-1 rounded hover:bg-white/10"><X className="w-4 h-4" /></button>
      </div>
      <div className="flex flex-wrap gap-2">
        <FilterSelect className="w-48" aria-label="Date" value={date} onChange={setDate}
          options={dates.map((d) => ({ value: d.date, label: d.label }))} />
        {!rescheduling && (
          <FilterSelect className="w-32" aria-label="Language" value={language} onChange={(v) => setLanguage(v as 'english' | 'hindi')}
            options={[{ value: 'english', label: 'English' }, { value: 'hindi', label: 'Hindi' }]} />
        )}
      </div>
      <div className="flex flex-wrap gap-1.5 min-h-8">
        {slots === null ? <Loader2 className="w-4 h-4 animate-spin text-purple-500" /> : slots.length === 0 ? (
          <p className="text-xs" style={{ color: 'var(--foreground-muted)' }}>No free slots on this day.</p>
        ) : slots.map((slot) => (
          <button key={slot.start} type="button" onClick={() => setStart(slot.start)}
            className={`px-2.5 py-1 rounded-lg text-xs border ${start === slot.start ? 'bg-purple-500/20 text-purple-700 dark:text-purple-300 border-purple-500/40' : ''}`}
            style={start === slot.start ? undefined : { color: 'var(--foreground)', borderColor: 'var(--border)' }}>
            {slot.label}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <button disabled={busy || !start} onClick={() => void book()}
          className="px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 disabled:opacity-40">
          {rescheduling ? 'Move session' : 'Book session'}
        </button>
        {busy && <Loader2 className="w-4 h-4 animate-spin text-purple-500" />}
        <span className="text-xs" style={{ color: 'var(--foreground-muted)' }}>Creates the calendar event and sends the WhatsApp confirmation.</span>
      </div>
      {err && <p className="text-xs text-rose-700 dark:text-rose-400">{err}</p>}
    </div>
  )
}

function WeightProgress({ customer: c }: { customer: ConsultationRow }) {
  const points: { label: string; kg: number }[] = []
  if (c.intake?.weightKg) points.push({ label: 'At booking', kg: c.intake.weightKg })
  for (const s of c.sessions) if (s.weightKg) points.push({ label: `Session ${s.sessionNumber}`, kg: s.weightKg })
  if (points.length < 2) return null
  const change = Math.round((points[points.length - 1].kg - points[0].kg) * 10) / 10
  return (
    <section>
      <h3 className="font-semibold mb-3 inline-flex items-center gap-1.5" style={{ color: 'var(--foreground)' }}>
        <TrendingDown className="w-4 h-4" /> Progress
        <span className={`text-sm font-medium ${change <= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>
          {change > 0 ? '+' : ''}{change} kg
        </span>
      </h3>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {points.map((p, i) => (
          <span key={p.label} className="inline-flex items-center gap-2">
            {i > 0 && <span style={{ color: 'var(--foreground-muted)' }}>→</span>}
            <span className="crm-card px-2.5 py-1">
              <span className="text-xs block" style={{ color: 'var(--foreground-muted)' }}>{p.label}</span>
              <span className="font-semibold" style={{ color: 'var(--foreground)' }}>{p.kg} kg</span>
            </span>
          </span>
        ))}
      </div>
    </section>
  )
}

interface Blocked { date: string; from?: string; to?: string; reason?: string }
interface AvailabilityData { workingDays: number[]; openTime: string; closeTime: string; blocked: Blocked[] }
interface Conflict { orderId: string; customerName: string; orderName: string; start: number; reason: string }
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const TIMES = Array.from({ length: 33 }, (_, i) => {
  const m = 8 * 60 + i * 30 // 08:00 – 24:00
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
})

function AvailabilityModal({ onClose, onOpenCustomer }: { onClose: () => void; onOpenCustomer: (orderName: string) => void }) {
  const [a, setA] = useState<AvailabilityData | null>(null)
  const [conflicts, setConflicts] = useState<Conflict[]>([])
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [draft, setDraft] = useState<Blocked>({ date: '', from: '', to: '', reason: '' })

  useEffect(() => {
    apiFetch('/api/nutritionist/availability')
      .then((r) => r.json())
      .then((d) => { if (d.availability) { setA(d.availability); setConflicts(d.conflicts || []) } else setMsg({ ok: false, text: d.error || 'Could not load' }) })
      .catch(() => setMsg({ ok: false, text: 'Could not load availability' }))
  }, [])

  const save = async (next: AvailabilityData) => {
    setBusy(true)
    setMsg(null)
    try {
      const res = await apiFetch('/api/nutritionist/availability', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(d.error || 'Could not save')
      setA(d.availability)
      setConflicts(d.conflicts || [])
      setMsg({ ok: true, text: 'Saved. Customers see the new slots within a minute.' })
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not save' })
    } finally {
      setBusy(false)
    }
  }

  const addLeave = () => {
    if (!a || !draft.date) return
    const entry: Blocked = { date: draft.date, reason: draft.reason?.trim() || '' }
    if (draft.from || draft.to) { entry.from = draft.from; entry.to = draft.to }
    void save({ ...a, blocked: [...a.blocked, entry] })
    setDraft({ date: '', from: '', to: '', reason: '' })
  }

  const timeOptions = TIMES.map((t) => ({ value: t, label: t }))
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="relative w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-xl p-6 space-y-5 border"
        style={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)' }}>
        <div className="flex items-start justify-between">
          <div>
            <h2 className="text-xl font-bold" style={{ color: 'var(--foreground)' }}>Availability</h2>
            <p className="text-sm" style={{ color: 'var(--foreground-muted)' }}>When customers can book. Times in IST, 30-minute slots.</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="p-1 rounded hover:bg-white/10"><X className="w-5 h-5" /></button>
        </div>

        {!a ? <Loader2 className="w-5 h-5 animate-spin text-purple-500" /> : (
          <>
            <section className="space-y-3">
              <h3 className="font-semibold" style={{ color: 'var(--foreground)' }}>Working days and hours</h3>
              <div className="flex flex-wrap gap-1.5">
                {WEEKDAYS.map((d, i) => {
                  const on = a.workingDays.includes(i)
                  return (
                    <button key={d} type="button" onClick={() => setA({ ...a, workingDays: on ? a.workingDays.filter((x) => x !== i) : [...a.workingDays, i] })}
                      className={`px-3 py-1 rounded-full text-xs border ${on ? 'bg-purple-500/20 text-purple-700 dark:text-purple-300 border-purple-500/40' : ''}`}
                      style={on ? undefined : { color: 'var(--foreground-muted)', borderColor: 'var(--border)' }}>
                      {d}
                    </button>
                  )
                })}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span style={{ color: 'var(--foreground-muted)' }}>From</span>
                <FilterSelect className="w-28" aria-label="Opening time" value={a.openTime} onChange={(v) => setA({ ...a, openTime: v })} options={timeOptions} />
                <span style={{ color: 'var(--foreground-muted)' }}>to</span>
                <FilterSelect className="w-28" aria-label="Closing time" value={a.closeTime} onChange={(v) => setA({ ...a, closeTime: v })} options={timeOptions} />
                <button disabled={busy} onClick={() => void save(a)}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-purple-500/20 text-purple-700 dark:text-purple-300 border border-purple-500/40 disabled:opacity-40">
                  Save hours
                </button>
              </div>
            </section>

            <section className="space-y-3">
              <h3 className="font-semibold" style={{ color: 'var(--foreground)' }}>Leave and blocked time</h3>
              {a.blocked.length === 0 ? (
                <p className="text-sm" style={{ color: 'var(--foreground-muted)' }}>No leave added.</p>
              ) : (
                <ul className="space-y-1.5">
                  {a.blocked.map((b, i) => (
                    <li key={`${b.date}-${i}`} className="flex items-center justify-between gap-2 text-sm crm-card px-3 py-2">
                      <span style={{ color: 'var(--foreground)' }}>
                        {fmtDate(new Date(`${b.date}T12:00:00+05:30`).getTime())} · {b.from ? `${b.from}–${b.to}` : 'Whole day'}
                        {b.reason ? <span style={{ color: 'var(--foreground-muted)' }}> · {b.reason}</span> : null}
                      </span>
                      <button disabled={busy} aria-label="Remove" onClick={() => void save({ ...a, blocked: a.blocked.filter((_, j) => j !== i) })}
                        className="p-1 rounded hover:bg-rose-500/10 text-rose-700 dark:text-rose-400 disabled:opacity-40">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <DatePicker className="w-48" aria-label="Leave date" placeholder="Pick leave date" value={draft.date}
                  min={new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10)}
                  onChange={(date) => setDraft({ ...draft, date })} />
                <FilterSelect className="w-28" aria-label="From" value={draft.from || ''} onChange={(v) => setDraft({ ...draft, from: v })}
                  options={[{ value: '', label: 'Whole day' }, ...timeOptions]} />
                {draft.from && (
                  <FilterSelect className="w-28" aria-label="To" value={draft.to || ''} onChange={(v) => setDraft({ ...draft, to: v })}
                    options={[{ value: '', label: 'Until' }, ...timeOptions]} />
                )}
                <input value={draft.reason} onChange={(e) => setDraft({ ...draft, reason: e.target.value })} placeholder="Reason (optional)" maxLength={80}
                  className="w-44 px-2.5 py-2 rounded-lg border text-xs transition-colors placeholder:text-[var(--foreground-muted)] focus:outline-none focus:border-purple-500/50 focus:ring-2 focus:ring-purple-500/15"
                  style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)', color: 'var(--foreground)' }} />
                <button disabled={busy || !draft.date || (!!draft.from && !draft.to)} onClick={addLeave}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium border inline-flex items-center gap-1 disabled:opacity-40"
                  style={{ color: 'var(--foreground)', borderColor: 'var(--border)' }}>
                  <Plus className="w-3.5 h-3.5" /> Add leave
                </button>
              </div>
            </section>

            {conflicts.length > 0 && (
              <section className="rounded-lg p-3 space-y-2 border border-amber-500/30 bg-amber-500/5">
                <p className="text-sm font-medium text-amber-700 dark:text-amber-400 inline-flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4" /> {conflicts.length} booked session{conflicts.length > 1 ? 's' : ''} clash with these settings. Reschedule them:
                </p>
                <ul className="space-y-1 text-sm">
                  {conflicts.map((x) => (
                    <li key={`${x.orderId}-${x.start}`}>
                      <button type="button" onClick={() => onOpenCustomer(x.orderName)} className="hover:underline text-left" style={{ color: 'var(--foreground)' }}>
                        {x.customerName} ({x.orderName}) · {fmtDate(x.start)}, {fmtTime(x.start)} · <span style={{ color: 'var(--foreground-muted)' }}>{x.reason}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {msg && <p className={`text-sm ${msg.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>{msg.text}</p>}
          </>
        )}
      </div>
    </div>
  )
}

/** Next-session follow-up for multi-session packs: when the automatic message goes, and a "send now" button. */
function FollowUpPanel({ customer: c, onUpdated }: { customer: ConsultationRow; onUpdated: (row: ConsultationRow) => void }) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const sendNow = async () => {
    const again = c.nextSessionSentAt ? ' again' : ''
    if (!window.confirm(`Send the "book your next session" message to ${phoneLabel(c.phone)} on WhatsApp${again}?`)) return
    setBusy(true)
    setMsg(null)
    try {
      const res = await apiFetch(`/api/nutritionist/consultations/${c.orderId}/send-next-session`, { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not send the message')
      onUpdated(data.consultation)
      setMsg({ ok: true, text: data.dryRun ? 'WhatsApp is in dry-run mode, so no message was sent.' : 'Booking link sent on WhatsApp ✓' })
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not send the message' })
    } finally {
      setBusy(false)
    }
  }

  const when = (ms: number) => `${fmtDate(ms)}, ${fmtTime(ms)}`
  let status: string
  if (c.nextSessionReminderSentAt) status = `Message sent ${when(c.nextSessionSentAt || c.nextSessionReminderSentAt)} · reminder sent ${when(c.nextSessionReminderSentAt)}. No more automatic messages.`
  else if (c.nextSessionSentAt) status = `Message sent ${when(c.nextSessionSentAt)}.${c.nextSessionDueAt ? ` Reminder goes ${when(c.nextSessionDueAt)} if they haven't booked.` : ''}`
  else if (c.nextSessionDueAt) status = `Booking message goes automatically on ${when(c.nextSessionDueAt)}.`
  else if (c.followUpFrom) status = 'Booking message is being scheduled (within 15 minutes).'
  else status = 'No automatic message scheduled. Use the button to send the booking link.'

  return (
    <section className="rounded-lg p-4 space-y-2 border border-orange-500/30 bg-orange-500/5">
      <p className="font-semibold text-orange-700 dark:text-orange-400 inline-flex items-center gap-1.5">
        <Repeat className="w-4 h-4" /> Session {c.sessionsUsed + 1} not booked yet · {c.sessionsLeft} left
      </p>
      <p className="text-sm" style={{ color: 'var(--foreground)' }}>{status}</p>
      <div className="flex flex-wrap items-center gap-2">
        <button disabled={busy} onClick={() => void sendNow()}
          className="px-3 py-1.5 rounded-lg text-xs font-medium bg-orange-500/15 text-orange-700 dark:text-orange-400 border border-orange-500/30 inline-flex items-center gap-1 disabled:opacity-40">
          <Send className="w-3.5 h-3.5" /> Send booking link now
        </button>
        {busy && <Loader2 className="w-4 h-4 animate-spin text-orange-500" />}
      </div>
      {msg && <p className={`text-xs ${msg.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>{msg.text}</p>}
    </section>
  )
}

// ─── Diet plan form ──────────────────────────────────────────────────────────

const normalisePlan = (data: PlanData | null | undefined): PlanData => {
  const out: PlanData = {}
  for (const { key } of PLAN_SECTIONS) if (data?.[key]?.trim()) out[key] = data[key].trim()
  return out
}
const samePlan = (a: PlanData, b: PlanData) => {
  const x = normalisePlan(a)
  const y = normalisePlan(b)
  return PLAN_SECTIONS.every(({ key }) => (x[key] || '') === (y[key] || ''))
}
const planFilled = (data: PlanData) => Object.values(normalisePlan(data)).length > 0
/** Saved draft, or the defaults (FYBER, water) for a new plan. */
function initialPlan(s: SessionRow): PlanData {
  if (s.planData && planFilled(s.planData)) return { ...s.planData }
  const out: PlanData = {}
  for (const sec of PLAN_SECTIONS) if (sec.defaultValue) out[sec.key] = sec.defaultValue
  return out
}

function AutoGrow({ value, onChange, placeholder, disabled, id }: {
  value: string; onChange: (v: string) => void; placeholder: string; disabled?: boolean; id: string
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight + 2}px`
  }, [value])
  return (
    <textarea id={id} ref={ref} rows={1} value={value} disabled={disabled} maxLength={500} placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      className="w-full px-3 py-2 rounded-lg border text-sm leading-relaxed resize-none overflow-hidden transition-colors placeholder:text-[var(--foreground-muted)] placeholder:opacity-70 focus:outline-none focus:border-purple-500/50 focus:ring-2 focus:ring-purple-500/15 disabled:opacity-60"
      style={FIELD_STYLE} />
  )
}

function PlanEditor({ value, onChange, disabled }: { value: PlanData; onChange: (v: PlanData) => void; disabled?: boolean }) {
  const groups: [string, typeof PLAN_SECTIONS][] = [
    ['Meals', PLAN_SECTIONS.filter((x) => x.group === 'meals')],
    ['Guidelines', PLAN_SECTIONS.filter((x) => x.group === 'guidelines')],
  ]
  return (
    <div className="space-y-4">
      {groups.map(([title, sections]) => (
        <div key={title}>
          <p className="text-[11px] font-semibold uppercase tracking-wider mb-2" style={{ color: 'var(--foreground-muted)' }}>{title}</p>
          <div className="space-y-2">
            {sections.map((sec) => (
              <div key={sec.key} className="grid grid-cols-1 sm:grid-cols-[132px_1fr] gap-1 sm:gap-3 items-start">
                <label htmlFor={`plan-${sec.key}`} className="sm:pt-2">
                  <span className="text-sm font-medium" style={{ color: 'var(--foreground)' }}>{sec.label}</span>
                  {sec.time && <span className="block text-[11px]" style={{ color: 'var(--foreground-muted)' }}>{sec.time}</span>}
                </label>
                <AutoGrow id={`plan-${sec.key}`} value={value[sec.key] || ''} placeholder={sec.placeholder} disabled={disabled}
                  onChange={(v) => onChange({ ...value, [sec.key]: v })} />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

function SessionCard({ orderId, session: s, total, onUpdated }: {
  orderId: string; session: SessionRow; total: number; onUpdated: (row: ConsultationRow) => void
}) {
  const [notes, setNotes] = useState(s.nutritionistNotes || '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => setNotes(s.nutritionistNotes || ''), [s.nutritionistNotes])
  const [weight, setWeight] = useState(s.weightKg ? String(s.weightKg) : '')
  useEffect(() => setWeight(s.weightKg ? String(s.weightKg) : ''), [s.weightKg])
  const savedPlan = useMemo(() => normalisePlan(s.planData), [s.planData])
  const [plan, setPlan] = useState<PlanData>(() => initialPlan(s))
  const [planMsg, setPlanMsg] = useState<string | null>(null)
  useEffect(() => setPlan(initialPlan(s)), [s.planData]) // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (body: { outcome?: string; notes?: string; planData?: PlanData; weightKg?: number | null }) => {
    setBusy(true)
    setErr(null)
    try {
      const res = await apiFetch(`/api/nutritionist/consultations/${orderId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookingId: s.id, ...body }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not save')
      onUpdated(data.consultation)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save')
    } finally {
      setBusy(false)
    }
  }

  const started = Date.now() >= s.start
  const canMark = started && s.state !== 'cancelled'

  // Saves the plan (if edited), then asks the website to send it on WhatsApp.
  const sendPlanToCustomer = async () => {
    if (!planFilled(plan)) return
    const again = s.planSentAt ? ' again' : ''
    if (!window.confirm(`Send this diet plan to ${phoneLabel(s.callPhone)} on WhatsApp${again}?`)) return
    setBusy(true)
    setErr(null)
    setPlanMsg(null)
    try {
      if (planChanged) {
        const saved = await apiFetch(`/api/nutritionist/consultations/${orderId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ bookingId: s.id, planData: plan }),
        })
        const savedData = await saved.json().catch(() => ({}))
        if (!saved.ok) throw new Error(savedData.error || 'Could not save the plan')
      }
      const res = await apiFetch(`/api/nutritionist/consultations/${orderId}/send-plan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookingId: s.id }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not send the plan')
      onUpdated(data.consultation)
      setPlanMsg(data.dryRun ? 'Saved — WhatsApp is in dry-run mode, so no message was sent.' : 'Plan sent on WhatsApp ✓')
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not send the plan')
    } finally {
      setBusy(false)
    }
  }
  const planChanged = !samePlan(plan, savedPlan)
  const planOutdated = !!s.planSentAt && (planChanged || !samePlan(savedPlan, normalisePlan(s.sharedPlanData)))

  return (
    <div className="crm-card p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-medium" style={{ color: 'var(--foreground)' }}>Session {s.sessionNumber} of {total}</p>
          <p className="text-sm" style={{ color: 'var(--foreground-muted)' }}>
            {fmtDate(s.start)}, {fmtTime(s.start)} · <span className="capitalize">{s.language}</span>
            {s.rescheduleCount > 0 && ` · rescheduled ${s.rescheduleCount}×`}
          </p>
          <a href={`https://wa.me/${s.callPhone}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-emerald-700 dark:text-emerald-400 hover:underline mt-1">
            <MessageCircle className="w-3.5 h-3.5" /> Video call on {phoneLabel(s.callPhone)}
          </a>
        </div>
        <Badge {...SESSION_BADGE[s.state]} />
      </div>

      {s.feedback && (
        <div className="text-sm rounded-lg p-3 bg-yellow-500/5 border border-yellow-500/20">
          <div className="flex items-center gap-1 text-yellow-700 dark:text-yellow-400">
            {Array.from({ length: 5 }, (_, i) => <Star key={i} className={`w-3.5 h-3.5 ${i < s.feedback!.rating ? 'fill-current' : 'opacity-30'}`} />)}
            {s.feedback.helpful && <span className="ml-2 text-xs" style={{ color: 'var(--foreground-muted)' }}>{s.feedback.helpful}</span>}
          </div>
          {s.feedback.comments && <p className="mt-1" style={{ color: 'var(--foreground)' }}>&ldquo;{s.feedback.comments}&rdquo;</p>}
        </div>
      )}

      {s.state !== 'cancelled' && (
        <>
          {started && (
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-xs" style={{ color: 'var(--foreground-muted)' }} htmlFor={`w-${s.id}`}>Weight today</label>
              <input id={`w-${s.id}`} type="number" inputMode="decimal" step="0.1" min={20} max={300} value={weight}
                onChange={(e) => setWeight(e.target.value)} placeholder="kg"
                className="w-24 px-2.5 py-1.5 rounded-lg border text-sm transition-colors placeholder:text-[var(--foreground-muted)] focus:outline-none focus:border-purple-500/50 focus:ring-2 focus:ring-purple-500/15"
                style={FIELD_STYLE} />
              <span className="text-xs" style={{ color: 'var(--foreground-muted)' }}>kg</span>
              <button disabled={busy || weight === (s.weightKg ? String(s.weightKg) : '')}
                onClick={() => void save({ weightKg: weight.trim() ? Number(weight) : null })}
                className="px-2.5 py-1 rounded-lg text-xs border disabled:opacity-40" style={{ color: 'var(--foreground)', borderColor: 'var(--border)' }}>
                Save weight
              </button>
            </div>
          )}
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} placeholder="Private notes (only you see these): observations, follow-up reminders…"
            className={FIELD_CLS} style={FIELD_STYLE} />
          <div className="flex flex-wrap items-center gap-2">
            <button disabled={busy || notes === (s.nutritionistNotes || '')} onClick={() => void save({ notes })}
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-purple-500/20 text-purple-700 dark:text-purple-300 border border-purple-500/40 disabled:opacity-40">
              Save notes
            </button>
            {s.state !== 'completed' && (
              <button disabled={busy || !canMark} title={canMark ? undefined : 'Available once the session starts'} onClick={() => void save({ outcome: 'completed', notes })}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 inline-flex items-center gap-1 disabled:opacity-40">
                <CheckCircle2 className="w-3.5 h-3.5" /> Mark completed
              </button>
            )}
            {s.state !== 'no_show' && (
              <button disabled={busy || !canMark} title={canMark ? undefined : 'Available once the session starts'} onClick={() => void save({ outcome: 'no_show', notes })}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-rose-500/15 text-rose-700 dark:text-rose-400 border border-rose-500/30 inline-flex items-center gap-1 disabled:opacity-40">
                <UserX className="w-3.5 h-3.5" /> Customer didn&apos;t join
              </button>
            )}
            {(s.state === 'completed' || s.state === 'no_show') && (
              <button disabled={busy} onClick={() => void save({ outcome: 'scheduled' })}
                className="px-3 py-1.5 rounded-lg text-xs border disabled:opacity-40" style={{ color: 'var(--foreground-muted)', borderColor: 'var(--border)' }}>
                Undo
              </button>
            )}
            {busy && <Loader2 className="w-4 h-4 animate-spin text-purple-500" />}
          </div>
          {s.state === 'completed' && (
            <div className="rounded-xl p-4 space-y-4 border" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--card)' }}>
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b" style={{ borderColor: 'var(--border)' }}>
                <p className="text-sm font-semibold inline-flex items-center gap-1.5" style={{ color: 'var(--foreground)' }}><ClipboardList className="w-4 h-4" /> Diet plan for the customer</p>
                <span className="text-xs" style={{ color: 'var(--foreground-muted)' }}>
                  {s.planSentAt ? `Sent ${fmtDate(s.planSentAt)}, ${fmtTime(s.planSentAt)}${planOutdated ? ' · edited since' : ''}` : 'Not sent yet'}
                </span>
              </div>
              <PlanEditor value={plan} onChange={setPlan} disabled={busy} />
              <div className="flex flex-wrap items-center gap-2">
                <button disabled={busy || !planChanged} onClick={() => void save({ planData: plan })}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium border disabled:opacity-40" style={{ color: 'var(--foreground)', borderColor: 'var(--border)' }}>
                  Save draft
                </button>
                <button disabled={busy || !planFilled(plan)} onClick={() => void sendPlanToCustomer()}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 inline-flex items-center gap-1 disabled:opacity-40">
                  <Send className="w-3.5 h-3.5" /> {s.planSentAt ? 'Send updated plan' : 'Send plan on WhatsApp'}
                </button>
              </div>
              <p className="text-xs" style={{ color: 'var(--foreground-muted)' }}>
                Fill in what applies and leave the rest empty; empty sections are not shown. The customer gets a WhatsApp message with a link to a designed plan page they can download as PDF.
              </p>
              {planMsg && <p className="text-xs text-emerald-700 dark:text-emerald-400">{planMsg}</p>}
            </div>
          )}
          {!started && <p className="text-xs" style={{ color: 'var(--foreground-muted)' }}>Mark completed / didn&apos;t join become available at {fmtTime(s.start)} on {fmtDate(s.start)}.</p>}
          {err && <p className="text-xs text-rose-700 dark:text-rose-400">{err}</p>}
        </>
      )}
    </div>
  )
}
