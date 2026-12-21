export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import { authErrorResponse, requireAuth } from '@/src/services/auth'
import { canViewConsultations } from '@/src/utils/accessControl'
import { queryCalendar } from '@/src/services/consultations/consultations.service'

const MAX_RANGE_MS = 62 * 24 * 60 * 60 * 1000

/** Sessions in a time range for the calendar. ?from=<ms>&to=<ms>&mode=all|live|test&cancelled=1 */
export async function GET(req: NextRequest) {
  try {
    const user = await requireAuth(req)
    if (!canViewConsultations(user.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    const p = req.nextUrl.searchParams
    const from = Number(p.get('from'))
    const to = Number(p.get('to'))
    if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from || to - from > MAX_RANGE_MS) {
      return NextResponse.json({ error: 'Give from/to in milliseconds (at most about 2 months)' }, { status: 400 })
    }
    const mode = p.get('mode')
    const result = await queryCalendar({
      from,
      to,
      mode: mode === 'live' || mode === 'test' ? mode : 'all',
      includeCancelled: p.get('cancelled') === '1',
    })
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return authErrorResponse(error)
  }
}
