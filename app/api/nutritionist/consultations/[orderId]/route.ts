export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import { authErrorResponse, requireAuth } from '@/src/services/auth'
import { canViewConsultations } from '@/src/utils/accessControl'
import {
  ConsultationUpdateError,
  updateSession,
} from '@/src/services/consultations/consultations.service'

/** Body: { bookingId, outcome?: 'completed' | 'no_show' | 'scheduled', notes?: string } */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ orderId: string }> }) {
  try {
    const user = await requireAuth(req)
    if (!canViewConsultations(user.role)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
    const { orderId } = await params
    const body = await req.json().catch(() => ({}))
    const bookingId = String(body.bookingId || '')
    if (!bookingId) return NextResponse.json({ error: 'bookingId is required' }, { status: 400 })
    const outcome = ['completed', 'no_show', 'scheduled'].includes(body.outcome) ? body.outcome : undefined
    const notes = typeof body.notes === 'string' ? body.notes : undefined
    if (!outcome && notes === undefined) {
      return NextResponse.json({ error: 'Send an outcome or notes' }, { status: 400 })
    }
    const consultation = await updateSession(orderId, { bookingId, outcome, notes }, user.email)
    return NextResponse.json({ consultation })
  } catch (error) {
    if (error instanceof ConsultationUpdateError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    return authErrorResponse(error)
  }
}
