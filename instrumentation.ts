/**
 * Next.js Instrumentation Hook
 *
 * This file is automatically loaded by Next.js on server startup.
 * It initializes the journey scheduler cron job.
 *
 * @see https://nextjs.org/docs/app/building-your-application/optimizing/instrumentation
 */

export async function register() {
  // Only run on the Node.js server runtime (not edge)
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    // const { initScheduler } = await import('@/src/jobs/initScheduler');
    // initScheduler();
    console.log('📌 Journey scheduler background cron job is disabled');

    // Consultation reminders + feedback (website endpoint), every 15 minutes.
    const { consultationSchedulerEnabled, startConsultationScheduler } = await import(
      '@/src/jobs/consultationScheduler'
    );
    if (consultationSchedulerEnabled()) startConsultationScheduler();
    else console.log('📌 Consultation scheduler is off (set CONSULT_SCHEDULER_ENABLED=1 to turn it on)');
  }
}
