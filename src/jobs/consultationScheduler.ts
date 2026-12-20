/**
 * Consultation Scheduler — every 15 minutes
 *
 * The nutritionist-consultation logic lives in the website (fiberisefit-webApp).
 * This job only calls its endpoint, which sends:
 *  - the 24-hour and 1-hour WhatsApp reminders before a booked call
 *  - the feedback request after a call
 *
 * The website endpoint is protected by CRON_SECRET, so the same value must be
 * set here as CONSULT_CRON_SECRET.
 *
 * Runs only when CONSULT_SCHEDULER_ENABLED=1, so local `next dev` and extra
 * server processes (e.g. PM2 cluster mode) do not send reminders twice:
 * set it on exactly one CRM process.
 */

import cron, { ScheduledTask } from 'node-cron'

const SCHEDULE = '*/15 * * * *'
const DEFAULT_URL = 'https://fiberisefit.com/api/cron/consultation-reminders'
const TIMEOUT_MS = 110_000

let task: ScheduledTask | null = null
let running = false
let lastRunAt: string | null = null
let lastResult: unknown = null

export function consultationSchedulerEnabled() {
  return process.env.CONSULT_SCHEDULER_ENABLED === '1'
}

/** Calls the website once. Used by the schedule and by the manual trigger route. */
export async function runConsultationReminders() {
  if (running) return { ok: false, error: 'A run is already in progress' }
  const secret = process.env.CONSULT_CRON_SECRET
  if (!secret) return { ok: false, error: 'CONSULT_CRON_SECRET is not set' }

  running = true
  const started = Date.now()
  try {
    const response = await fetch(process.env.CONSULT_CRON_URL || DEFAULT_URL, {
      headers: { Authorization: `Bearer ${secret}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    const body = await response.json().catch(() => ({}))
    const result = response.ok
      ? { ok: true, durationMs: Date.now() - started, report: body }
      : { ok: false, status: response.status, error: body?.error || `HTTP ${response.status}` }
    if (result.ok) console.log('🥗 [Consultation cron]', JSON.stringify(body))
    else console.error('❌ [Consultation cron] failed:', result)
    lastResult = result
    return result
  } catch (error) {
    const result = { ok: false, error: error instanceof Error ? error.message : 'request failed' }
    console.error('❌ [Consultation cron] request error:', result.error)
    lastResult = result
    return result
  } finally {
    running = false
    lastRunAt = new Date().toISOString()
  }
}

export function startConsultationScheduler() {
  if (task) return
  task = cron.schedule(SCHEDULE, () => {
    void runConsultationReminders()
  })
  console.log('✅ Consultation scheduler started — every 15 minutes')
}

export function getConsultationSchedulerStatus() {
  return {
    enabled: consultationSchedulerEnabled(),
    started: Boolean(task),
    running,
    schedule: SCHEDULE,
    target: process.env.CONSULT_CRON_URL || DEFAULT_URL,
    lastRunAt,
    lastResult,
  }
}
