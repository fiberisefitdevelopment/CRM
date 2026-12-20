/**
 * Nutritionist consultations — read + outcome updates.
 *
 * The records are written by the website (fiberisefit-webApp,
 * lib/consultation/service.ts) in the same Firestore project:
 *   consultations/{shopifyOrderId}  one per eligible order, bookings in an array
 * Keep these types in step with that file.
 *
 * The CRM only adds, per booking: an outcome (completed / no_show) and
 * nutritionist notes. Booking, rescheduling and cancelling stay on the website.
 */

import admin from 'firebase-admin'
import { getFirebaseAdmin } from '@/src/firebase/firebase.config'

const COLLECTION = 'consultations'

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
  nutritionistNotes?: string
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
export type CustomerState = 'invite_not_sent' | 'pending_booking' | 'booked' | 'completed' | 'order_cancelled'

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
  else state = 'pending_booking'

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
  }
}

export interface ConsultationStats {
  customers: number
  pendingBooking: number
  inviteNotSent: number
  booked: number
  completed: number
  orderCancelled: number
  todaySessions: number
  upcomingSessions: number
  needsOutcome: number
  completedSessions: number
  noShows: number
}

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
    inviteNotSent: rows.filter((r) => r.state === 'invite_not_sent').length,
    booked: rows.filter((r) => r.state === 'booked').length,
    completed: rows.filter((r) => r.state === 'completed').length,
    orderCancelled: rows.filter((r) => r.state === 'order_cancelled').length,
    todaySessions: allSessions.filter((s) => s.state !== 'cancelled' && istDay(s.start) === today).length,
    upcomingSessions: allSessions.filter((s) => s.state === 'upcoming' || s.state === 'in_progress').length,
    needsOutcome: allSessions.filter((s) => s.state === 'needs_outcome').length,
    completedSessions: allSessions.filter((s) => s.state === 'completed').length,
    noShows: allSessions.filter((s) => s.state === 'no_show').length,
  }
}

export type AppointmentFilter = 'today' | 'upcoming' | 'needs_outcome' | 'past' | 'all'
export type CustomerFilter = 'all' | CustomerState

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
    const list = filter === 'all' ? matched : matched.filter((c) => c.state === filter)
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
  input: { bookingId: string; outcome?: 'completed' | 'no_show' | 'scheduled'; notes?: string },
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

    const bookings = c.bookings.map((b) => (b.id === booking.id ? { ...b, ...patch } : b))
    tx.update(ref, { bookings, status: storedStatus(c, bookings, now), updatedAt: now })
  })
  cache = null
  const fresh = await ref.get()
  return toRow({ ...(fresh.data() as StoredConsultation), orderId }, Date.now())
}
