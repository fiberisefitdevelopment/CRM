'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import {
  Lock,
  Mail,
  Eye,
  EyeOff,
  Loader2,
  AlertCircle,
  CheckCircle2,
  ShieldAlert,
} from 'lucide-react'
import { homePathForUser } from '@/src/utils/accessControl'
import { useAuth } from '@/lib/auth'

export default function LoginPage() {
  const router = useRouter()
  const { user, loading: authLoading, login } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  useEffect(() => {
    if (!authLoading && user) {
      router.replace(homePathForUser(user.email, user.role))
    }
  }, [authLoading, user, router])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!email || !password) {
      setError('Please fill in all fields.')
      return
    }

    try {
      setLoading(true)
      setError(null)
      setSuccess(null)

      const nextUser = await login(email, password)
      setSuccess('Access verified. Redirecting to dashboard...')
      setTimeout(() => {
        router.replace(homePathForUser(nextUser.email, nextUser.role))
      }, 400)
    } catch (err: any) {
      setError(err.message || 'Failed to connect to authentication server.')
    } finally {
      setLoading(false)
    }
  }

  if (authLoading || user) {
    return (
      <div className="min-h-screen w-full bg-white flex items-center justify-center">
        <Loader2 className="w-6 h-6 text-neutral-900 animate-spin" />
      </div>
    )
  }

  return (
    <div className="min-h-screen w-full grid grid-cols-1 lg:grid-cols-2 bg-white text-neutral-900">
      <section className="relative flex flex-col justify-between bg-neutral-950 px-8 py-10 sm:px-12 lg:px-16 lg:py-14 min-h-[280px] lg:min-h-screen" style={{ color: '#ffffff' }}>
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-white text-neutral-950 flex items-center justify-center">
            <svg viewBox="0 0 32 32" className="w-6 h-6" fill="none" aria-hidden>
              <path d="M8 24 L16 8 L24 24" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
              <path d="M11 19 L21 19" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"/>
              <circle cx="16" cy="8" r="2.5" fill="currentColor"/>
            </svg>
          </div>
          <span className="text-sm font-semibold tracking-tight">Fiberise Fit</span>
        </div>

        <div className="max-w-md py-10 lg:py-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] mb-4" style={{ color: 'rgba(255,255,255,0.5)' }}>
            Operations
          </p>
          <h1 className="text-4xl sm:text-5xl font-semibold tracking-tight leading-[1.05]">
            Orders, shipping, and care in one place.
          </h1>
          <p className="mt-5 text-sm leading-relaxed max-w-sm" style={{ color: 'rgba(255,255,255,0.62)' }}>
            Sign in to manage fulfillment, confirm COD, and follow every shipment from booking to delivery.
          </p>
        </div>

        <p className="text-xs" style={{ color: 'rgba(255,255,255,0.4)' }}>Authorized personnel only</p>
      </section>

      <section className="flex items-center justify-center px-6 py-12 sm:px-10 bg-white">
        <div className="w-full max-w-[400px]">
          <h2 className="text-2xl font-semibold tracking-tight">Sign in</h2>
          <p className="mt-2 text-sm text-neutral-500">
            Use your administrator email and password.
          </p>

          {error && (
            <div className="mt-6 p-3.5 rounded-xl border border-red-200 bg-red-50 text-red-700 text-sm flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div className="mt-6 p-3.5 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 text-sm flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{success}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-8 space-y-5">
            <div className="flex flex-col gap-2">
              <label htmlFor="email" className="text-sm font-medium text-neutral-800">
                Email
              </label>
              <div className="relative">
                <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
                <input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@fiberisefit.com"
                  className="w-full h-12 pl-11 pr-4 rounded-xl border border-neutral-200 bg-neutral-50 text-sm text-neutral-900 placeholder:text-neutral-400 outline-none focus:border-neutral-900 focus:bg-white focus:ring-4 focus:ring-neutral-900/5"
                  required
                  disabled={loading}
                  autoComplete="email"
                />
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <label htmlFor="password" className="text-sm font-medium text-neutral-800">
                Password
              </label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full h-12 pl-11 pr-11 rounded-xl border border-neutral-200 bg-neutral-50 text-sm text-neutral-900 placeholder:text-neutral-400 outline-none focus:border-neutral-900 focus:bg-white focus:ring-4 focus:ring-neutral-900/5"
                  required
                  disabled={loading}
                  autoComplete="current-password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-900"
                  disabled={loading}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full h-12 rounded-xl bg-neutral-950 text-sm font-medium hover:bg-black disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2"
              style={{ color: '#ffffff' }}
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Verifying
                </>
              ) : (
                'Sign in'
              )}
            </button>
          </form>

          <p className="mt-8 flex items-center gap-2 text-xs text-neutral-400">
            <ShieldAlert className="w-3.5 h-3.5" />
            JWT secured session
          </p>
        </div>
      </section>
    </div>
  )
}
