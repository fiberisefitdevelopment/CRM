'use client'

import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { AirExpressShell } from '@/components/air-express/AirExpressShell'
import {
  AirExpressBackLink,
  AirExpressErrorBanner,
  AirExpressLoading,
  AirExpressPrimaryButton,
  AirExpressSection,
  AirExpressStatusBadge,
  airExpressInputClass,
} from '@/components/air-express/ui'
import {
  cancelAirExpressOrders,
  fetchAirExpressOrder,
  updateAirExpressDelivery,
  updateAirExpressPickup,
} from '@/lib/airExpressApi'
import {
  airExpressAddress,
  airExpressAmount,
  airExpressAwb,
  airExpressCourier,
  airExpressCustomerName,
  airExpressEmail,
  airExpressPhone,
  airExpressProducts,
  airExpressRemark,
  airExpressShipment,
  airExpressStatus,
  formatAirExpressDate,
  formatAirExpressInr,
} from '@/lib/airExpressOrderView'

export default function AirExpressOrderDetailPage() {
  const params = useParams()
  const orderId = decodeURIComponent(String(params.orderId || ''))
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [order, setOrder] = useState<any>(null)
  const [pickupLocation, setPickupLocation] = useState('')
  const [deliveryForm, setDeliveryForm] = useState({
    shipping_customer_name: '',
    shipping_phone: '',
    shipping_address: '',
    shipping_address_2: '',
    shipping_city: '',
    shipping_state: '',
    shipping_country: 'India',
    shipping_pincode: '',
    shipping_email: '',
  })

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await fetchAirExpressOrder(orderId)
      const resolved = (data as any)?.data || data
      const address = airExpressAddress(resolved)
      setOrder(resolved)
      setPickupLocation(airExpressShipment(resolved)?.pickup_location || resolved?.pickup_location || '')
      setDeliveryForm({
        shipping_customer_name: airExpressCustomerName(resolved),
        shipping_phone: airExpressPhone(resolved),
        shipping_address: address.line1,
        shipping_address_2: address.line2,
        shipping_city: address.city,
        shipping_state: address.state,
        shipping_country: address.country || 'India',
        shipping_pincode: address.pincode,
        shipping_email: airExpressEmail(resolved),
      })
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load order')
    } finally {
      setLoading(false)
    }
  }, [orderId])

  useEffect(() => {
    load()
  }, [load])

  const handleCancel = async () => {
    if (!confirm(`Cancel order ${orderId}?`)) return
    try {
      await cancelAirExpressOrders([orderId])
      await load()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Cancel failed')
    }
  }

  const handlePickupUpdate = async () => {
    try {
      await updateAirExpressPickup({ order_id: [orderId], pickup_location: pickupLocation })
      await load()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Update failed')
    }
  }

  const handleDeliveryUpdate = async () => {
    try {
      await updateAirExpressDelivery({ order_id: orderId, ...deliveryForm })
      await load()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Update failed')
    }
  }

  const shipment = airExpressShipment(order)
  const address = order ? airExpressAddress(order) : null
  const products = order ? airExpressProducts(order) : []
  const remark = order ? airExpressRemark(order) : ''

  return (
    <AirExpressShell title="Order Details" subtitle={orderId}>
      <AirExpressBackLink href="/air-express/orders" label="Back to orders" />

      {loading ? (
        <AirExpressLoading label="Loading order…" />
      ) : error ? (
        <AirExpressErrorBanner message={error} />
      ) : (
        <div className="space-y-5">
          <AirExpressSection
            title={orderId}
            action={
              <button
                type="button"
                onClick={handleCancel}
                className="px-3 py-1.5 text-xs rounded-lg border border-red-500/30 text-red-600 hover:bg-red-500/8 font-semibold"
              >
                Cancel order
              </button>
            }
          >
            <div className="flex flex-wrap items-center gap-3">
              <AirExpressStatusBadge status={airExpressStatus(order)} />
              <span className="text-sm" style={{ color: 'var(--foreground-muted)' }}>
                Payment: {order?.payment_method || '—'} · {formatAirExpressInr(airExpressAmount(order))}
              </span>
              <span className="text-sm" style={{ color: 'var(--foreground-muted)' }}>
                Courier: {airExpressCourier(order) || '—'}
              </span>
              <span className="text-sm font-mono" style={{ color: 'var(--foreground-muted)' }}>
                AWB: {airExpressAwb(order) || '—'}
              </span>
              <span className="text-sm" style={{ color: 'var(--foreground-muted)' }}>
                Booked {formatAirExpressDate(order?.order_date || order?.created_at)}
              </span>
            </div>
            {remark ? (
              <p className="text-sm mt-3" style={{ color: 'var(--foreground-muted)' }}>
                {remark}
              </p>
            ) : null}
          </AirExpressSection>

          <AirExpressSection title="Customer">
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              {[
                ['Name', airExpressCustomerName(order)],
                ['Phone', airExpressPhone(order)],
                ['Email', airExpressEmail(order)],
                ['Address', [address?.line1, address?.line2].filter(Boolean).join(', ')],
                ['City', address?.city],
                ['State', address?.state],
                ['Pincode', address?.pincode],
                ['Pickup', shipment?.pickup_location],
              ].map(([label, value]) => (
                <div key={String(label)}>
                  <dt className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--foreground-muted)' }}>
                    {label}
                  </dt>
                  <dd style={{ color: 'var(--foreground)' }}>{value || '—'}</dd>
                </div>
              ))}
            </dl>
          </AirExpressSection>

          {products.length > 0 && (
            <AirExpressSection title="Items">
              <div className="space-y-2">
                {products.map((item, i) => (
                  <div key={i} className="crm-card p-3 text-sm" style={{ borderColor: 'var(--border)' }}>
                    {item.name}
                    {item.sku ? ` · SKU ${item.sku}` : ''} · {item.quantity} × {formatAirExpressInr(item.price)}
                  </div>
                ))}
              </div>
            </AirExpressSection>
          )}

          <AirExpressSection title="Update pickup location">
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                className={airExpressInputClass}
                value={pickupLocation}
                onChange={(e) => setPickupLocation(e.target.value)}
                placeholder="Pickup location"
              />
              <AirExpressPrimaryButton onClick={handlePickupUpdate} className="shrink-0">
                Save pickup
              </AirExpressPrimaryButton>
            </div>
          </AirExpressSection>

          <AirExpressSection title="Update delivery address">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {Object.entries(deliveryForm).map(([key, value]) => (
                <input
                  key={key}
                  className={airExpressInputClass}
                  placeholder={key.replace(/_/g, ' ')}
                  value={value}
                  onChange={(e) =>
                    setDeliveryForm((prev) => ({ ...prev, [key]: e.target.value }))
                  }
                />
              ))}
            </div>
            <AirExpressPrimaryButton onClick={handleDeliveryUpdate} className="mt-3">
              Update delivery
            </AirExpressPrimaryButton>
          </AirExpressSection>
        </div>
      )}
    </AirExpressShell>
  )
}
