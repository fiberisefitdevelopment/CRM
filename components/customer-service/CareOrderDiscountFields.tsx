'use client'

import type { CSSProperties } from 'react'
import type { CareOrderDiscount } from '@/src/services/careOrderDiscount'

export type CareDiscountMode = 'none' | 'code' | 'custom'
export type CareDiscountValueType = 'percentage' | 'fixed_amount'

export type CareDiscountForm = {
  mode: CareDiscountMode
  code: string
  valueType: CareDiscountValueType
  value: string
}

export function emptyCareDiscount(): CareDiscountForm {
  return { mode: 'none', code: '', valueType: 'percentage', value: '' }
}

export function careDiscountRequest(form: CareDiscountForm): CareOrderDiscount | undefined {
  if (form.mode === 'none') return undefined
  if (form.mode === 'code') {
    const code = form.code.trim()
    if (!code) throw new Error('Enter a coupon code, or set discount to None')
    return { kind: 'code', code }
  }
  const n = Number(form.value)
  if (!form.value.trim() || !Number.isFinite(n) || n <= 0) {
    throw new Error('Enter a discount greater than 0')
  }
  if (form.valueType === 'percentage' && n > 100) {
    throw new Error('Percentage discount cannot be more than 100')
  }
  return { kind: 'custom', valueType: form.valueType, value: String(n) }
}

export function estimateCustomDiscount(subtotal: number, form: CareDiscountForm) {
  if (form.mode !== 'custom') return 0
  const n = Number(form.value)
  if (!Number.isFinite(n) || n <= 0) return 0
  if (form.valueType === 'percentage') {
    return Math.min(subtotal, (subtotal * Math.min(n, 100)) / 100)
  }
  return Math.min(subtotal, n)
}

export function CareOrderDiscountFields({
  form,
  onChange,
  inputClass,
  inputStyle,
}: {
  form: CareDiscountForm
  onChange: (next: CareDiscountForm) => void
  inputClass: string
  inputStyle: CSSProperties
}) {
  const modes = [
    ['none', 'None'],
    ['code', 'Coupon code'],
    ['custom', 'Custom amount'],
  ] as const

  return (
    <div className="space-y-2">
      <p className="text-[11px] font-semibold" style={{ color: 'var(--foreground-muted)' }}>
        Discount
      </p>
      <div className="flex flex-wrap gap-2">
        {modes.map(([key, label]) => {
          const active = form.mode === key
          return (
            <button
              key={key}
              type="button"
              onClick={() => onChange({ ...form, mode: key })}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                active ? 'bg-purple-600 text-white border-purple-500' : ''
              }`}
              style={
                active
                  ? undefined
                  : {
                      borderColor: 'var(--border)',
                      color: 'var(--foreground)',
                      background: 'var(--background)',
                    }
              }
            >
              {label}
            </button>
          )
        })}
      </div>
      {form.mode === 'code' ? (
        <input
          className={inputClass}
          style={inputStyle}
          value={form.code}
          onChange={(e) => onChange({ ...form, code: e.target.value.toUpperCase() })}
          placeholder="Coupon code"
          autoCapitalize="characters"
        />
      ) : null}
      {form.mode === 'custom' ? (
        <div className="flex gap-2">
          <div className="flex rounded-lg border overflow-hidden shrink-0" style={{ borderColor: 'var(--border)' }}>
            {(
              [
                ['percentage', '%'],
                ['fixed_amount', '₹'],
              ] as const
            ).map(([key, label]) => {
              const active = form.valueType === key
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onChange({ ...form, valueType: key })}
                  className={`px-3 py-2 text-xs font-semibold ${active ? 'bg-purple-600 text-white' : ''}`}
                  style={active ? undefined : { color: 'var(--foreground)', background: 'var(--background)' }}
                >
                  {label}
                </button>
              )
            })}
          </div>
          <input
            className={inputClass}
            style={inputStyle}
            value={form.value}
            onChange={(e) => onChange({ ...form, value: e.target.value })}
            inputMode="decimal"
            placeholder={form.valueType === 'percentage' ? '10' : '200'}
          />
        </div>
      ) : null}
      {form.mode !== 'none' ? (
        <p className="text-[11px]" style={{ color: 'var(--foreground-muted)' }}>
          {form.mode === 'code'
            ? 'Shopify checks this coupon when the order is created. If it does not apply, the order is not created.'
            : 'Taken off the order total. Percentage is of the product total.'}
        </p>
      ) : null}
    </div>
  )
}
