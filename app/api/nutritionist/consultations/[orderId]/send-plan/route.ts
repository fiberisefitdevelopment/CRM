export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import { authErrorResponse, requireAuth } from '@/src/services/auth'
import { canViewConsultations } from '@/src/utils/accessControl'
import { ConsultationUpdateError, sendPlan } from '@/src/services/consultations/consultations.service'

/** Body: { bookingId }. Sends the saved diet plan to the customer on WhatsApp. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ orderId: string }> }) {
  try {
    const user = await requireAuth(req)
    if (!canViewConsultations(user.role)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
    const { orderId } = await params
    const body = await req.json().catch(() => ({}))
    const bookingId = String(body.bookingId || '')
    if (!bookingId) return NextResponse.json({ error: 'bookingId is required' }, { status: 400 })
    return NextResponse.json(await sendPlan(orderId, bookingId))
  } catch (error) {
    if (error instanceof ConsultationUpdateError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    return authErrorResponse(error)
  }
}
