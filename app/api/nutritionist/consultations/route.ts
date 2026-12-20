export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import { authErrorResponse, requireAuth } from '@/src/services/auth'
import { canViewConsultations } from '@/src/utils/accessControl'
import { queryConsultations } from '@/src/services/consultations/consultations.service'

/**
 * One page of appointments or customers, plus summary counts.
 * ?view=appointments|customers &filter= &search= &page= &pageSize= &mode=all|live|test
 */
export async function GET(req: NextRequest) {
  try {
    const user = await requireAuth(req)
    if (!canViewConsultations(user.role)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
    const p = req.nextUrl.searchParams
    const mode = p.get('mode')
    const result = await queryConsultations({
      mode: mode === 'live' || mode === 'test' ? mode : 'all',
      view: p.get('view') === 'customers' ? 'customers' : 'appointments',
      filter: p.get('filter') || undefined,
      search: p.get('search') || undefined,
      page: Number(p.get('page')) || 1,
      pageSize: Number(p.get('pageSize')) || 20,
    })
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return authErrorResponse(error)
  }
}
