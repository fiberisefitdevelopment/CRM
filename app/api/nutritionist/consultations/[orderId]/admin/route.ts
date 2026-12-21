export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import { authErrorResponse, requireAuth } from '@/src/services/auth'
import { canViewConsultations } from '@/src/utils/accessControl'
import { ConsultationUpdateError, adminAction } from '@/src/services/consultations/consultations.service'

/**
 * Body: { action: 'resend_invite' }
 *     | { action: 'slots', date?: 'YYYY-MM-DD' }
 *     | { action: 'book', start: number, language: 'english' | 'hindi' }
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ orderId: string }> }) {
  try {
    const user = await requireAuth(req)
    if (!canViewConsultations(user.role)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
    const { orderId } = await params
    const body = await req.json().catch(() => ({}))
    if (body.action === 'resend_invite') return NextResponse.json(await adminAction(orderId, 'resend_invite'))
    if (body.action === 'slots') {
      return NextResponse.json(await adminAction(orderId, 'slots', typeof body.date === 'string' ? { date: body.date } : {}))
    }
    if (body.action === 'book') {
      const start = Number(body.start)
      if (!Number.isFinite(start)) return NextResponse.json({ error: 'Pick a slot' }, { status: 400 })
      return NextResponse.json(
        await adminAction(orderId, 'book', { start, language: body.language === 'hindi' ? 'hindi' : 'english' }),
      )
    }
    return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
  } catch (error) {
    if (error instanceof ConsultationUpdateError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    return authErrorResponse(error)
  }
}
