import { NextResponse } from 'next/server'
import {
  getConsultationSchedulerStatus,
  runConsultationReminders,
} from '@/src/jobs/consultationScheduler'

// Logged-in CRM users only (not under /api/cron/, which is public).
//   GET  → scheduler status and the last run's report
//   POST → run the consultation reminders / feedback job now

export const dynamic = 'force-dynamic'
export const maxDuration = 120

export async function GET() {
  return NextResponse.json(getConsultationSchedulerStatus())
}

export async function POST() {
  const result = await runConsultationReminders()
  return NextResponse.json(result, { status: result.ok ? 200 : 502 })
}
