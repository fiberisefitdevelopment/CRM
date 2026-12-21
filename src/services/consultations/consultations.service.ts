/**
 * Nutritionist consultations — read + outcome updates.
 *
 * The records are written by the website (fiberisefit-webApp,
 * lib/consultation/service.ts) in the same Firestore project:
 *   consultations/{shopifyOrderId}  one per eligible order, bookings in an array
 * Keep these types in step with that file.
 *
 * The CRM writes, per booking: outcome (completed / no_show), private notes,
 * the diet-plan draft and the weight; plus the follow-up start and the
 * availability settings. Anything that sends WhatsApp or touches Google
 * Calendar (send plan, booking links, booking for the customer) is done by
 * the website through callWebsite().
 */

import admin from 'firebase-admin'
import { getFirebaseAdmin } from '@/src/firebase/firebase.config'
import { PlanData, cleanPlanData } from './planSections'

const COLLECTION = 'consultations'

export const PACK_DAYS: Record<string, number> = { transformation: 30, ultimate: 90, elite: 120 }

export const PACK_LABELS: Record<string, string> = {
  transformation: '30-day Transformation Pack',
  ultimate: '90-day Ultimate Pack',
  elite: '120-day Elite Pack',
}

type BookingStatus = 'scheduled' | 'cancelled' | 'completed' | 'no_show'

interface StoredBooking {
  id: string
  sessionNumber: number
  start: number
  end: number
  status: BookingStatus
  calendarEventId: string | null
  callPhone: string
  language: 'hindi' | 'english'
  rescheduleCount: number
  reminder24hSent: boolean
  reminder1hSent: boolean
  feedbackSentAt?: number | null
  feedback?: { rating: number; helpful: string; comments: string; submittedAt: number } | null
  nutritionistNotes?: string // private
  dietPlan?: string // draft plan for the customer
  sharedPlan?: string | null // what the customer sees (set by the website when sent)
  planData?: PlanData | null // structured draft: breakfast, lunch, … (see planSections.ts)
  sharedPlanData?: PlanData | null // structured plan the customer sees
  planSentAt?: number | null
  weightKg?: number | null // recorded by the nutritionist during the call
  outcomeAt?: number | null
  outcomeBy?: string | null
  createdAt: number
  updatedAt: number
}

interface StoredConsultation {
  orderId: string
  orderName: string
  customerName: string
  phone: string
  email: string | null
  pack: string
  sessionsAllowed: number
  status: 'not_booked' | 'booked' | 'completed' | 'void'
  paymentType: 'prepaid' | 'cod'
  mode: 'test' | 'live'
  inviteSentAt: number | null
  inviteError: string | null
  intake: {
    goal: string
    age: number
    heightCm: number
    weightKg: number
    diet: string
    conditions: string
  } | null
  bookings: StoredBooking[]
  // Next-session follow-up, see the website's runNextSessionInvites().
  followUpFrom?: number | null
  nextSessionDueAt?: number | null
  nextSessionSentAt?: number | null
  nextSessionReminderSentAt?: number | null
  createdAt: number
  updatedAt: number
}

/** What the screen shows for one session. */
export type SessionState =
  | 'upcoming' // booked, not started
  | 'in_progress' // happening now
  | 'needs_outcome' // time has passed, not yet marked completed / no-show
  | 'completed'
  | 'no_show'
  | 'cancelled'

/** What the screen shows for one customer. */
export type CustomerState =
  | 'invite_not_sent'
  | 'pending_booking'
  | 'follow_up_due' // had a completed session, has sessions left, nothing booked
  | 'booked'
  | 'completed'
  | 'order_cancelled'

export interface SessionRow extends StoredBooking {
  state: SessionState
}

export interface ConsultationRow extends Omit<StoredConsultation, 'bookings'> {
  packLabel: string
  sessionsUsed: number
  sessionsLeft: number
  state: CustomerState
  sessions: SessionRow[]
  nextSession: SessionRow | null
  packEndsAt: number // order date + pack length (approximate)
  packEndingSoon: boolean // ends within 7 days, or ended in the last 7 days
}

function db() {
  return admin.firestore(getFirebaseAdmin())
}

function sessionState(b: StoredBooking, now: number): SessionState {
  if (b.status === 'cancelled' || b.status === 'completed' || b.status === 'no_show') return b.status
  if (now < b.start) return 'upcoming'
  if (now < b.end) return 'in_progress'
  return 'needs_outcome'
}

function sessionsUsed(bookings: StoredBooking[]) {
  return bookings.filter((b) => b.status !== 'cancelled').length
}

/** Same rule as the website's statusFor(). */
function storedStatus(c: StoredConsultation, bookings: StoredBooking[], now: number): StoredConsultation['status'] {
  if (c.status === 'void') return 'void'
  if (bookings.some((b) => b.status === 'scheduled' && b.end > now)) return 'booked'
  return sessionsUsed(bookings) >= c.sessionsAllowed ? 'completed' : 'not_booked'
}

function toRow(c: StoredConsultation, now: number): ConsultationRow {
  const bookings = Array.isArray(c.bookings) ? c.bookings : []
  const sessions = bookings
    .map((b) => ({ ...b, state: sessionState(b, now) }))
    .sort((a, b) => a.start - b.start)
  const used = sessionsUsed(bookings)
  const nextSession = sessions.find((s) => s.state === 'upcoming' || s.state === 'in_progress') || null

  let state: CustomerState
  if (c.status === 'void') state = 'order_cancelled'
  else if (nextSession) state = 'booked'
  else if (used >= c.sessionsAllowed) state = 'completed'
  else if (!c.inviteSentAt && used === 0) state = 'invite_not_sent'
  else if (bookings.some((b) => b.status === 'completed')) state = 'follow_up_due'
  else state = 'pending_booking'

  const packEndsAt = c.createdAt + (PACK_DAYS[c.pack] || 30) * DAY
  const { bookings: _omit, ...rest } = c
  void _omit
  return {
    ...rest,
    packLabel: PACK_LABELS[c.pack] || c.pack,
    sessionsUsed: used,
    sessionsLeft: Math.max(0, c.sessionsAllowed - used),
    state,
    sessions,
    nextSession,
    packEndsAt,
    packEndingSoon: c.status !== 'void' && packEndsAt - now <= 7 * DAY && now - packEndsAt <= 7 * DAY,
  }
}

export interface ConsultationStats {
  customers: number
  pendingBooking: number
  followUpDue: number
  inviteNotSent: number
  booked: number
  completed: number
  orderCancelled: number
  todaySessions: number
  upcomingSessions: number
  needsOutcome: number
  completedSessions: number
  noShows: number
  packEndingSoon: number
  // Insights
  completedThisMonth: number
  noShowRate: number // % of sessions with an outcome
  avgRating: number | null
  ratingCount: number
  veryHelpfulPct: number | null
  plansSent: number
}

const DAY = 24 * 60 * 60 * 1000

function istDay(ms: number) {
  return new Date(ms + 330 * 60 * 1000).toISOString().slice(0, 10)
}

// Short cache of the collection so paging / filtering does not re-read Firestore
// on every click. Cleared after an update.
const CACHE_MS = 20_000
let cache: { at: number; docs: StoredConsultation[] } | null = null

async function loadAll(): Promise<StoredConsultation[]> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.docs
  const snap = await db().collection(COLLECTION).get()
  const docs = snap.docs.map((doc) => ({ ...(doc.data() as StoredConsultation), orderId: doc.id }))
  cache = { at: Date.now(), docs }
  return docs
}

function computeStats(rows: ConsultationRow[], now: number): ConsultationStats {
  const today = istDay(now)
  const allSessions = rows.flatMap((r) => r.sessions)
  return {
    customers: rows.length,
    pendingBooking: rows.filter((r) => r.state === 'pending_booking').length,
    followUpDue: rows.filter((r) => r.state === 'follow_up_due').length,
    inviteNotSent: rows.filter((r) => r.state === 'invite_not_sent').length,
    booked: rows.filter((r) => r.state === 'booked').length,
    completed: rows.filter((r) => r.state === 'completed').length,
    orderCancelled: rows.filter((r) => r.state === 'order_cancelled').length,
    todaySessions: allSessions.filter((s) => s.state !== 'cancelled' && istDay(s.start) === today).length,
    upcomingSessions: allSessions.filter((s) => s.state === 'upcoming' || s.state === 'in_progress').length,
    needsOutcome: allSessions.filter((s) => s.state === 'needs_outcome').length,
    completedSessions: allSessions.filter((s) => s.state === 'completed').length,
    noShows: allSessions.filter((s) => s.state === 'no_show').length,
    packEndingSoon: rows.filter((r) => r.packEndingSoon).length,
    ...insights(allSessions, now),
  }
}

function insights(sessions: SessionRow[], now: number) {
  const month = istDay(now).slice(0, 7)
  const completed = sessions.filter((s) => s.state === 'completed')
  const noShows = sessions.filter((s) => s.state === 'no_show').length
  const withOutcome = completed.length + noShows
  const rated = sessions.filter((s) => s.feedback && s.feedback.rating)
  const avg = rated.length ? rated.reduce((sum, s) => sum + (s.feedback?.rating || 0), 0) / rated.length : null
  const helpfulAnswers = rated.filter((s) => s.feedback?.helpful)
  return {
    completedThisMonth: completed.filter((s) => istDay(s.start).slice(0, 7) === month).length,
    noShowRate: withOutcome ? Math.round((noShows / withOutcome) * 100) : 0,
    avgRating: avg === null ? null : Math.round(avg * 10) / 10,
    ratingCount: rated.length,
    veryHelpfulPct: helpfulAnswers.length
      ? Math.round((helpfulAnswers.filter((s) => s.feedback?.helpful === 'Very helpful').length / helpfulAnswers.length) * 100)
      : null,
    plansSent: sessions.filter((s) => s.planSentAt).length,
  }
}

export type AppointmentFilter = 'today' | 'upcoming' | 'needs_outcome' | 'past' | 'all'
export type CustomerFilter = 'all' | 'pack_ending' | CustomerState

export interface AppointmentItem {
  session: SessionRow
  customer: ConsultationRow
}

export interface ConsultationQuery {
  mode?: 'all' | 'live' | 'test'
  view?: 'appointments' | 'customers'
  filter?: string
  search?: string
  page?: number
  pageSize?: number
}

export interface ConsultationPage<T> {
  stats: ConsultationStats
  items: T[]
  total: number
  page: number
  pageSize: number
  totalPages: number
  generatedAt: number
}

const PAGE_SIZES = [10, 20, 25, 50, 100]

function paginate<T>(list: T[], page: number, pageSize: number) {
  const size = PAGE_SIZES.includes(pageSize) ? pageSize : 20
  const totalPages = Math.max(1, Math.ceil(list.length / size))
  const current = Math.min(Math.max(1, Math.floor(page) || 1), totalPages)
  return { items: list.slice((current - 1) * size, current * size), page: current, pageSize: size, totalPages }
}

/** One page of appointments or customers, plus counts for the whole (live/test) set. */
export async function queryConsultations(
  q: ConsultationQuery,
): Promise<ConsultationPage<AppointmentItem> | ConsultationPage<ConsultationRow>> {
  const now = Date.now()
  const mode = q.mode || 'all'
  const rows = (await loadAll())
    .map((c) => toRow(c, now))
    .filter((row) => mode === 'all' || row.mode === mode)
    .sort((a, b) => b.createdAt - a.createdAt)
  const stats = computeStats(rows, now)

  const term = (q.search || '').trim().toLowerCase()
  const digits = term.replace(/\D/g, '')
  const matched = term
    ? rows.filter(
        (c) =>
          [c.customerName, c.orderName, c.email || ''].some((v) => String(v).toLowerCase().includes(term)) ||
          (digits.length >= 3 && c.phone.includes(digits)),
      )
    : rows

  if (q.view === 'customers') {
    const filter = (q.filter || 'all') as CustomerFilter
    const list =
      filter === 'all'
        ? matched
        : filter === 'pack_ending'
          ? matched.filter((c) => c.packEndingSoon).sort((a, b) => a.packEndsAt - b.packEndsAt)
          : matched.filter((c) => c.state === filter)
    return { stats, total: list.length, generatedAt: now, ...paginate(list, q.page || 1, q.pageSize || 20) }
  }

  const filter = (q.filter || 'today') as AppointmentFilter
  const today = istDay(now)
  const list = matched
    .flatMap((customer) => customer.sessions.map((session) => ({ session, customer })))
    .filter(({ session: s }) => {
      if (filter === 'today') return istDay(s.start) === today && s.state !== 'cancelled'
      if (filter === 'upcoming') return s.state === 'upcoming' || s.state === 'in_progress'
      if (filter === 'needs_outcome') return s.state === 'needs_outcome'
      if (filter === 'past') return s.end <= now
      return true
    })
  const desc = filter === 'past' || filter === 'all'
  list.sort((a, b) => (desc ? b.session.start - a.session.start : a.session.start - b.session.start))
  return { stats, total: list.length, generatedAt: now, ...paginate(list, q.page || 1, q.pageSize || 20) }
}

export class ConsultationUpdateError extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}

/**
 * Marks a session completed / no-show (or back to scheduled to undo), and/or
 * saves the nutritionist's notes. Only for sessions whose start time has passed.
 */
export async function updateSession(
  orderId: string,
  input: { bookingId: string; outcome?: 'completed' | 'no_show' | 'scheduled'; notes?: string; plan?: string; planData?: unknown; weightKg?: number | null },
  by: string,
) {
  const ref = db().collection(COLLECTION).doc(orderId)
  const now = Date.now()
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref)
    if (!snap.exists) throw new ConsultationUpdateError('Consultation not found', 404)
    const c = snap.data() as StoredConsultation
    const booking = (c.bookings || []).find((b) => b.id === input.bookingId)
    if (!booking) throw new ConsultationUpdateError('Session not found', 404)
    if (booking.status === 'cancelled') throw new ConsultationUpdateError('This session was cancelled')

    const patch: Partial<StoredBooking> = { updatedAt: now }
    if (input.outcome) {
      if (booking.start > now) {
        throw new ConsultationUpdateError('You can mark the outcome once the session time has started')
      }
      patch.status = input.outcome
      patch.outcomeAt = input.outcome === 'scheduled' ? null : now
      patch.outcomeBy = input.outcome === 'scheduled' ? null : by
    }
    if (typeof input.notes === 'string') patch.nutritionistNotes = input.notes.trim().slice(0, 2000)
    if (typeof input.plan === 'string') patch.dietPlan = input.plan.trim().slice(0, PLAN_MAX)
    if (input.weightKg !== undefined) patch.weightKg = input.weightKg
    if (input.planData !== undefined) patch.planData = cleanPlanData(input.planData)

    const bookings = c.bookings.map((b) => (b.id === booking.id ? { ...b, ...patch } : b))
    const update: Record<string, unknown> = { bookings, status: storedStatus(c, bookings, now), updatedAt: now }
    if (input.outcome) {
      // Completed with sessions left → the website sends "book your next session"
      // later (CONSULT_NEXT_SESSION_DELAY_DAYS). Undo / no-show cancels that.
      const sessionsLeft = c.sessionsAllowed - sessionsUsed(bookings)
      const hasUpcoming = bookings.some((b) => b.status === 'scheduled' && b.end > now)
      const followUp = input.outcome === 'completed' && sessionsLeft > 0 && !hasUpcoming && c.status !== 'void'
      Object.assign(update, {
        followUpFrom: followUp ? now : null,
        nextSessionDueAt: null,
        nextSessionSentAt: null,
        nextSessionReminderSentAt: null,
      })
    }
    tx.update(ref, update)
  })
  cache = null
  const fresh = await ref.get()
  return toRow({ ...(fresh.data() as StoredConsultation), orderId }, Date.now())
}

// ─── Diet plan for the customer ──────────────────────────────────────────────

export const PLAN_MAX = 6000

function websiteOrigin() {
  const url = process.env.CONSULT_CRON_URL || 'https://fiberisefit.com/api/cron/consultation-reminders'
  try {
    return new URL(url).origin
  } catch {
    return 'https://fiberisefit.com'
  }
}

/** Calls a protected website endpoint (CONSULT_CRON_SECRET) and returns the refreshed row. */
async function callWebsite(orderId: string, path: string, body: Record<string, unknown>) {
  const secret = process.env.CONSULT_CRON_SECRET
  if (!secret) throw new ConsultationUpdateError('CONSULT_CRON_SECRET is not set on the CRM server', 503)
  let response: Response
  try {
    response = await fetch(`${websiteOrigin()}${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId, ...body }),
      cache: 'no-store',
      signal: AbortSignal.timeout(45_000),
    })
  } catch {
    throw new ConsultationUpdateError('Could not reach the website', 502)
  }
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new ConsultationUpdateError(data?.error || `Website error (HTTP ${response.status})`, response.status)
  return data as Record<string, unknown>
}

async function freshRow(orderId: string) {
  cache = null
  const fresh = await db().collection(COLLECTION).doc(orderId).get()
  return toRow({ ...(fresh.data() as StoredConsultation), orderId }, Date.now())
}

/**
 * Sends the saved plan to the customer on WhatsApp. The website does the
 * sending (it owns the AiSensy campaigns and the customer's plan page) and
 * records sharedPlan / planSentAt on the booking.
 */
export async function sendPlan(orderId: string, bookingId: string) {
  const data = await callWebsite(orderId, '/api/consultation/send-plan', { bookingId })
  return { consultation: await freshRow(orderId), dryRun: !!data.dryRun }
}

/** "Send booking link now": the website sends consultation_next_session right away. */
export async function sendNextSessionLink(orderId: string) {
  const data = await callWebsite(orderId, '/api/consultation/send-next-session', {})
  return { consultation: await freshRow(orderId), dryRun: !!data.dryRun }
}

/** Resend invite, list free slots, or book for the customer (website /api/consultation/admin). */
export async function adminAction(orderId: string, action: 'resend_invite' | 'slots' | 'book', body: Record<string, unknown> = {}) {
  const data = await callWebsite(orderId, '/api/consultation/admin', { ...body, action })
  if (action === 'slots') return data
  return { consultation: await freshRow(orderId), dryRun: !!data.dryRun }
}

// ─── Availability (read by the website's slot logic) ─────────────────────────

export interface BlockedRange { date: string; from?: string; to?: string; reason?: string }
export interface Availability { workingDays: number[]; openTime: string; closeTime: string; blocked: BlockedRange[] }

const DEFAULT_AVAILABILITY: Availability = { workingDays: [1, 2, 3, 4, 5, 6], openTime: '12:00', closeTime: '20:00', blocked: [] }
const availabilityRef = () => db().collection('consultation_settings').doc('availability')
const TIME = /^([01]\d|2[0-4]):[0-5]\d$/

export async function getAvailability() {
  const data = (await availabilityRef().get()).data() as Partial<Availability> | undefined
  const availability: Availability = { ...DEFAULT_AVAILABILITY, ...(data || {}) }
  const today = istDay(Date.now())
  availability.blocked = (availability.blocked || []).filter((b) => b.date >= today).sort((a, b) => a.date.localeCompare(b.date))
  return { availability, conflicts: await conflictsWith(availability) }
}

export async function saveAvailability(input: Partial<Availability>, by: string) {
  const workingDays = [...new Set((input.workingDays || []).map(Number))].filter((d) => d >= 0 && d <= 6).sort()
  if (!workingDays.length) throw new ConsultationUpdateError('Choose at least one working day')
  const openTime = String(input.openTime || '')
  const closeTime = String(input.closeTime || '')
  if (!TIME.test(openTime) || !TIME.test(closeTime) || openTime >= closeTime) {
    throw new ConsultationUpdateError('Opening time must be before closing time (HH:MM)')
  }
  const blocked: BlockedRange[] = []
  for (const b of input.blocked || []) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b?.date))) throw new ConsultationUpdateError('Each leave entry needs a date')
    const from = b.from ? String(b.from) : ''
    const to = b.to ? String(b.to) : ''
    if ((from || to) && (!TIME.test(from) || !TIME.test(to) || from >= to)) {
      throw new ConsultationUpdateError(`Leave on ${b.date}: give both times (from before to), or neither for the whole day`)
    }
    blocked.push({ date: b.date, ...(from ? { from, to } : {}), reason: String(b.reason || '').trim().slice(0, 80) })
  }
  const availability: Availability = { workingDays, openTime, closeTime, blocked }
  await availabilityRef().set({ ...availability, updatedAt: Date.now(), updatedBy: by })
  return { availability, conflicts: await conflictsWith(availability) }
}

const istMinutes = (ms: number) => {
  const d = new Date(ms + 330 * 60 * 1000)
  return d.getUTCHours() * 60 + d.getUTCMinutes()
}
const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))

/** Upcoming booked sessions that fall outside the new hours or inside leave: the nutritionist reschedules these. */
async function conflictsWith(a: Availability) {
  const now = Date.now()
  const rows = (await loadAll()).map((c) => toRow(c, now)).filter((r) => r.state !== 'order_cancelled')
  const out: { orderId: string; customerName: string; orderName: string; start: number; reason: string }[] = []
  for (const r of rows) {
    for (const s of r.sessions) {
      if (s.state !== 'upcoming') continue
      const day = istDay(s.start)
      const weekday = new Date(`${day}T00:00:00Z`).getUTCDay()
      const startMin = istMinutes(s.start)
      const endMin = startMin + Math.round((s.end - s.start) / 60000)
      let reason = ''
      if (!a.workingDays.includes(weekday)) reason = 'Not a working day'
      else if (startMin < toMinutes(a.openTime) || endMin > toMinutes(a.closeTime)) reason = 'Outside working hours'
      else {
        const leave = a.blocked.find(
          (b) => b.date === day && (!b.from || (toMinutes(b.from) < endMin && toMinutes(b.to || '24:00') > startMin)),
        )
        if (leave) reason = `Leave${leave.reason ? `: ${leave.reason}` : ''}`
      }
      if (reason) out.push({ orderId: r.orderId, customerName: r.customerName, orderName: r.orderName, start: s.start, reason })
    }
  }
  return out.sort((x, y) => x.start - y.start)
}

// ─── Calendar view ───────────────────────────────────────────────────────────

/** Every session between from and to (ms), plus leave, for the CRM calendar. No paging. */
export async function queryCalendar(q: { from: number; to: number; mode?: 'all' | 'live' | 'test'; includeCancelled?: boolean }) {
  const now = Date.now()
  const mode = q.mode || 'all'
  const rows = (await loadAll()).map((c) => toRow(c, now)).filter((row) => mode === 'all' || row.mode === mode)
  const items: AppointmentItem[] = rows
    .flatMap((customer) => customer.sessions.map((session) => ({ session, customer })))
    .filter(({ session: s }) => s.start < q.to && s.end > q.from && (q.includeCancelled || s.state !== 'cancelled'))
    .sort((a, b) => a.session.start - b.session.start)
  const { availability } = await getAvailability()
  return { items, availability, generatedAt: now }
}
