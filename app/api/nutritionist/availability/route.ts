export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import { authErrorResponse, requireAuth } from '@/src/services/auth'
import { canViewConsultations } from '@/src/utils/accessControl'
import {
  ConsultationUpdateError,
  getAvailability,
  saveAvailability,
} from '@/src/services/consultations/consultations.service'

/** Working days, hours and leave for consultation slots, plus booked sessions they clash with. */
export async function GET(req: NextRequest) {
  try {
    const user = await requireAuth(req)
    if (!canViewConsultations(user.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    return NextResponse.json(await getAvailability(), { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return authErrorResponse(error)
  }
}

/** Body: { workingDays: number[], openTime: 'HH:MM', closeTime: 'HH:MM', blocked: [{ date, from?, to?, reason? }] } */
export async function PUT(req: NextRequest) {
  try {
    const user = await requireAuth(req)
    if (!canViewConsultations(user.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    const body = await req.json().catch(() => ({}))
    return NextResponse.json(await saveAvailability(body, user.email))
  } catch (error) {
    if (error instanceof ConsultationUpdateError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    return authErrorResponse(error)
  }
}
