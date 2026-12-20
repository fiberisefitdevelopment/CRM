'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Loader2,
  MessageCircle,
  RefreshCw,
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
  upcoming: { label: 'Upcoming', cls: 'bg-blue-500/15 text-blue-400 border-blue-500/30' },
  in_progress: { label: 'In progress', cls: 'bg-purple-500/15 text-purple-400 border-purple-500/30' },
  needs_outcome: { label: 'Mark outcome', cls: 'bg-amber-500/15 text-amber-400 border-amber-500/30' },
  completed: { label: 'Completed', cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' },
  no_show: { label: 'No-show', cls: 'bg-rose-500/15 text-rose-400 border-rose-500/30' },
  cancelled: { label: 'Cancelled', cls: 'bg-zinc-500/15 text-zinc-400 border-zinc-500/30' },
}

const CUSTOMER_BADGE: Record<CustomerState, { label: string; cls: string }> = {
  invite_not_sent: { label: 'Invite not sent', cls: 'bg-rose-500/15 text-rose-400 border-rose-500/30' },
  pending_booking: { label: 'Pending booking', cls: 'bg-amber-500/15 text-amber-400 border-amber-500/30' },
  booked: { label: 'Booked', cls: 'bg-blue-500/15 text-blue-400 border-blue-500/30' },
  completed: { label: 'All sessions done', cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' },
  order_cancelled: { label: 'Order cancelled', cls: 'bg-zinc-500/15 text-zinc-400 border-zinc-500/30' },
}

function Badge({ label, cls }: { label: string; cls: string }) {
  return <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border whitespace-nowrap ${cls}`}>{label}</span>
}

function TestTag({ mode }: { mode: string }) {
  if (mode !== 'test') return null
  return <span className="ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-bold bg-yellow-500/20 text-yellow-400">TEST</span>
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
  ['all', 'All'], ['pending_booking', 'Pending booking'], ['invite_not_sent', 'Invite not sent'], ['booked', 'Booked'],
  ['completed', 'All sessions done'], ['order_cancelled', 'Order cancelled'],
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
          <div className="crm-card p-4 flex items-center gap-2 text-rose-400 text-sm">
            <AlertTriangle className="w-4 h-4" /> {error}
          </div>
        )}

        {/* Stats */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          <Stat icon={CalendarDays} label="Today's sessions" value={stats?.todaySessions} tone="text-purple-400" onClick={() => goTo('appointments', 'today')} />
          <Stat icon={CalendarClock} label="Upcoming" value={stats?.upcomingSessions} tone="text-blue-400" onClick={() => goTo('appointments', 'upcoming')} />
          <Stat icon={AlertTriangle} label="Needs outcome" value={stats?.needsOutcome} tone="text-amber-400" onClick={() => goTo('appointments', 'needs_outcome')} />
          <Stat icon={ClipboardList} label="Pending booking" value={stats ? stats.pendingBooking + stats.inviteNotSent : undefined} tone="text-amber-400" onClick={() => goTo('customers', 'pending_booking')} />
          <Stat icon={CheckCircle2} label="Sessions done" value={stats?.completedSessions} tone="text-emerald-400" onClick={() => goTo('appointments', 'past')} />
          <Stat icon={Users} label="Customers" value={stats?.customers} tone="text-zinc-300" onClick={() => goTo('customers', 'all')} />
        </div>

        {/* Tabs + search + list */}
        <div className="crm-card overflow-hidden">
          <div className="p-4 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex gap-1">
                {(['appointments', 'customers'] as Tab[]).map((t) => (
                  <button key={t} type="button" onClick={() => setTab(t)}
                    className={`px-4 py-2 rounded-lg text-sm font-medium capitalize transition ${tab === t ? 'bg-purple-500/20 text-purple-300 border border-purple-500/40' : 'border border-transparent'}`}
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
          className={`px-3 py-1 rounded-full text-xs border transition ${value === key ? 'bg-purple-500/20 text-purple-300 border-purple-500/40' : ''}`}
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
                <a href={`https://wa.me/${s.callPhone}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-emerald-400 hover:underline whitespace-nowrap">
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
          <Field label="Phone"><a href={`https://wa.me/${c.phone}`} target="_blank" rel="noreferrer" className="text-emerald-400 hover:underline">{phoneLabel(c.phone)}</a></Field>
          <Field label="Email">{c.email || '—'}</Field>
          <Field label="Sessions">{c.sessionsUsed} used of {c.sessionsAllowed} · {c.sessionsLeft} left</Field>
          <Field label="Payment">{c.paymentType === 'cod' ? 'Cash on delivery' : 'Prepaid'}</Field>
          <Field label="Invite">{c.inviteSentAt ? `Sent ${fmtDate(c.inviteSentAt)}` : <span className="text-rose-400">Not sent{c.inviteError ? ` — ${c.inviteError}` : ''}</span>}</Field>
          <Field label="Order date">{fmtDate(c.createdAt)}</Field>
        </section>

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

function SessionCard({ orderId, session: s, total, onUpdated }: {
  orderId: string; session: SessionRow; total: number; onUpdated: (row: ConsultationRow) => void
}) {
  const [notes, setNotes] = useState(s.nutritionistNotes || '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => setNotes(s.nutritionistNotes || ''), [s.nutritionistNotes])

  const save = async (body: { outcome?: string; notes?: string }) => {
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

  return (
    <div className="crm-card p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-medium" style={{ color: 'var(--foreground)' }}>Session {s.sessionNumber} of {total}</p>
          <p className="text-sm" style={{ color: 'var(--foreground-muted)' }}>
            {fmtDate(s.start)}, {fmtTime(s.start)} · <span className="capitalize">{s.language}</span>
            {s.rescheduleCount > 0 && ` · rescheduled ${s.rescheduleCount}×`}
          </p>
          <a href={`https://wa.me/${s.callPhone}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-emerald-400 hover:underline mt-1">
            <MessageCircle className="w-3.5 h-3.5" /> Video call on {phoneLabel(s.callPhone)}
          </a>
        </div>
        <Badge {...SESSION_BADGE[s.state]} />
      </div>

      {s.feedback && (
        <div className="text-sm rounded-lg p-3 bg-yellow-500/5 border border-yellow-500/20">
          <div className="flex items-center gap-1 text-yellow-400">
            {Array.from({ length: 5 }, (_, i) => <Star key={i} className={`w-3.5 h-3.5 ${i < s.feedback!.rating ? 'fill-current' : 'opacity-30'}`} />)}
            {s.feedback.helpful && <span className="ml-2 text-xs" style={{ color: 'var(--foreground-muted)' }}>{s.feedback.helpful}</span>}
          </div>
          {s.feedback.comments && <p className="mt-1" style={{ color: 'var(--foreground)' }}>&ldquo;{s.feedback.comments}&rdquo;</p>}
        </div>
      )}

      {s.state !== 'cancelled' && (
        <>
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} placeholder="Your notes for this session (diet plan, advice, follow-up)…"
            className="crm-input w-full text-sm" />
          <div className="flex flex-wrap items-center gap-2">
            <button disabled={busy || notes === (s.nutritionistNotes || '')} onClick={() => void save({ notes })}
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-purple-500/20 text-purple-300 border border-purple-500/40 disabled:opacity-40">
              Save notes
            </button>
            {s.state !== 'completed' && (
              <button disabled={busy || !canMark} title={canMark ? undefined : 'Available once the session starts'} onClick={() => void save({ outcome: 'completed', notes })}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 inline-flex items-center gap-1 disabled:opacity-40">
                <CheckCircle2 className="w-3.5 h-3.5" /> Mark completed
              </button>
            )}
            {s.state !== 'no_show' && (
              <button disabled={busy || !canMark} title={canMark ? undefined : 'Available once the session starts'} onClick={() => void save({ outcome: 'no_show', notes })}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-rose-500/15 text-rose-400 border border-rose-500/30 inline-flex items-center gap-1 disabled:opacity-40">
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
          {!started && <p className="text-xs" style={{ color: 'var(--foreground-muted)' }}>Mark completed / didn&apos;t join become available at {fmtTime(s.start)} on {fmtDate(s.start)}.</p>}
          {err && <p className="text-xs text-rose-400">{err}</p>}
        </>
      )}
    </div>
  )
}
