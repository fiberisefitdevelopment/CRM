'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { PackagePlus } from 'lucide-react'
import { AirExpressShell } from '@/components/air-express/AirExpressShell'
import {
  AirExpressEmptyState,
  AirExpressErrorBanner,
  AirExpressFilterBar,
  AirExpressLoading,
  AirExpressPagination,
  AirExpressRefreshButton,
  AirExpressSearchInput,
  AirExpressSection,
  AirExpressSelect,
  AirExpressStatusBadge,
} from '@/components/air-express/ui'
import {
  cancelAirExpressOrders,
  extractList,
  fetchAirExpressOrders,
} from '@/lib/airExpressApi'
import {
  airExpressAmount,
  airExpressAwb,
  airExpressCourier,
  airExpressCustomerName,
  airExpressDestination,
  airExpressPhone,
  airExpressProductLabel,
  airExpressRemark,
  airExpressStatus,
  formatAirExpressDate,
  formatAirExpressInr,
} from '@/lib/airExpressOrderView'

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'Pending', label: 'Pending' },
  { value: 'Booked', label: 'Booked' },
  { value: 'Shipped', label: 'Shipped' },
  { value: 'In Transit', label: 'In Transit' },
  { value: 'Out for Delivery', label: 'Out for Delivery' },
  { value: 'Delivered', label: 'Delivered' },
  { value: 'Cancelled', label: 'Cancelled' },
  { value: 'Undelivered', label: 'Undelivered' },
  { value: 'RTO', label: 'RTO' },
]

const PAGE_SIZE = 25

const SORT_OPTIONS = [
  { value: 'createdAt:DESC', label: 'Newest first' },
  { value: 'createdAt:ASC', label: 'Oldest first' },
  { value: 'orderDate:DESC', label: 'Order date, newest' },
  { value: 'orderDate:ASC', label: 'Order date, oldest' },
  { value: 'pickupDate:DESC', label: 'Pickup date, newest' },
  { value: 'invoiceValue:DESC', label: 'Amount, high to low' },
  { value: 'invoiceValue:ASC', label: 'Amount, low to high' },
]

export default function AirExpressOrdersPage() {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [orders, setOrders] = useState<any[]>([])
  const [total, setTotal] = useState(0)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('')
  const [courierInput, setCourierInput] = useState('')
  const [courier, setCourier] = useState('')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [sort, setSort] = useState('createdAt:DESC')
  const [page, setPage] = useState(1)

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchInput.trim()), 300)
    return () => window.clearTimeout(timer)
  }, [searchInput])

  useEffect(() => {
    const timer = window.setTimeout(() => setCourier(courierInput.trim()), 300)
    return () => window.clearTimeout(timer)
  }, [courierInput])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    const [sortBy, sortDir] = sort.split(':') as ['createdAt' | 'orderDate' | 'pickupDate' | 'invoiceValue', 'ASC' | 'DESC']
    try {
      const data = await fetchAirExpressOrders({
        page,
        per_page: PAGE_SIZE,
        search: search || undefined,
        status: status || undefined,
        payment_method: paymentMethod || undefined,
        courier_name: courier.trim() || undefined,
        from: fromDate || undefined,
        to: toDate || undefined,
        sort_by: sortBy,
        sort: sortDir,
      })
      setOrders(extractList(data))
      const meta = (data as any)?.meta?.pagination
      setTotal(Number(meta?.total ?? extractList(data).length))
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load orders')
    } finally {
      setLoading(false)
    }
  }, [page, search, status, paymentMethod, courier, fromDate, toDate, sort])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    setPage(1)
  }, [search, status, paymentMethod, courier, fromDate, toDate, sort])

  const handleCancel = async (orderId: string) => {
    if (!confirm(`Cancel order ${orderId}?`)) return
    try {
      await cancelAirExpressOrders([orderId])
      await load()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Cancel failed')
    }
  }

  return (
    <AirExpressShell
      title="Orders"
      subtitle="Customer, destination, product, courier, and AWB from Air Express."
      actions={<AirExpressRefreshButton loading={loading} onClick={load} />}
    >
      <AirExpressFilterBar>
        <div className="space-y-3">
          <AirExpressSearchInput
            value={searchInput}
            onChange={setSearchInput}
            onEnter={() => setSearch(searchInput.trim())}
            placeholder="Search order ID, AWB, customer name, or phone"
          />
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
            <label className="block text-xs font-semibold" style={{ color: 'var(--foreground-muted)' }}>
              Status
              <AirExpressSelect value={status} onChange={setStatus} className="mt-1">
                {STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value || 'all'} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </AirExpressSelect>
            </label>
            <label className="block text-xs font-semibold" style={{ color: 'var(--foreground-muted)' }}>
              Payment
              <AirExpressSelect value={paymentMethod} onChange={setPaymentMethod} className="mt-1">
                <option value="">All payments</option>
                <option value="COD">COD</option>
                <option value="Prepaid">Prepaid</option>
              </AirExpressSelect>
            </label>
            <label className="block text-xs font-semibold" style={{ color: 'var(--foreground-muted)' }}>
              Courier
              <input
                value={courierInput}
                onChange={(event) => setCourierInput(event.target.value)}
                placeholder="TRACKON"
                className="crm-input w-full mt-1 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500/25"
              />
            </label>
            <label className="block text-xs font-semibold" style={{ color: 'var(--foreground-muted)' }}>
              From
              <input
                type="date"
                value={fromDate}
                onChange={(event) => setFromDate(event.target.value)}
                className="crm-input w-full mt-1 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500/25"
              />
            </label>
            <label className="block text-xs font-semibold" style={{ color: 'var(--foreground-muted)' }}>
              To
              <input
                type="date"
                value={toDate}
                onChange={(event) => setToDate(event.target.value)}
                className="crm-input w-full mt-1 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500/25"
              />
            </label>
            <label className="block text-xs font-semibold" style={{ color: 'var(--foreground-muted)' }}>
              Sort
              <AirExpressSelect value={sort} onChange={setSort} className="mt-1">
                {SORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </AirExpressSelect>
            </label>
          </div>
        </div>
      </AirExpressFilterBar>

      {error && <AirExpressErrorBanner message={error} />}

      {loading ? (
        <AirExpressLoading label="Loading orders…" />
      ) : orders.length === 0 ? (
        <AirExpressEmptyState
          title="No orders found"
          description="Create a new order or adjust your filters. Orders created in Aaysh Express will appear here."
          action={
            <Link href="/air-express/create-order">
              <span className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold text-white bg-sky-600 hover:bg-sky-500">
                <PackagePlus className="w-4 h-4" />
                Create Order
              </span>
            </Link>
          }
        />
      ) : (
        <AirExpressSection title="Order list">
          <div className="overflow-x-auto">
            <table className="crm-table">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Customer</th>
                  <th>Phone</th>
                  <th>Destination</th>
                  <th>Product</th>
                  <th>Status</th>
                  <th>Courier</th>
                  <th>AWB</th>
                  <th>Payment</th>
                  <th>Amount</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => {
                  const orderId = order.order_id || order.client_order_id || order.id
                  const remark = airExpressRemark(order)
                  const product = airExpressProductLabel(order)
                  return (
                    <tr key={String(orderId)}>
                      <td>
                        <div className="font-mono text-xs font-semibold">{orderId}</div>
                        <div className="text-[11px] mt-0.5" style={{ color: 'var(--foreground-muted)' }}>
                          {formatAirExpressDate(order.order_date || order.created_at)}
                        </div>
                      </td>
                      <td className="font-medium">{airExpressCustomerName(order) || '—'}</td>
                      <td className="whitespace-nowrap">{airExpressPhone(order) || '—'}</td>
                      <td>{airExpressDestination(order) || '—'}</td>
                      <td className="max-w-[180px]">
                        <span className="line-clamp-2" title={product}>
                          {product || '—'}
                        </span>
                      </td>
                      <td>
                        <AirExpressStatusBadge status={airExpressStatus(order)} />
                        {remark ? (
                          <div className="text-[11px] mt-1 max-w-[140px] line-clamp-2" style={{ color: 'var(--foreground-muted)' }} title={remark}>
                            {remark}
                          </div>
                        ) : null}
                      </td>
                      <td>{airExpressCourier(order) || '—'}</td>
                      <td className="font-mono text-xs">{airExpressAwb(order) || '—'}</td>
                      <td>{order.payment_method || '—'}</td>
                      <td className="whitespace-nowrap">{formatAirExpressInr(airExpressAmount(order))}</td>
                      <td className="text-right space-x-3">
                        <Link
                          href={`/air-express/orders/${encodeURIComponent(String(orderId))}`}
                          className="text-sky-600 hover:text-sky-500 text-xs font-semibold"
                        >
                          View
                        </Link>
                        <button
                          type="button"
                          onClick={() => handleCancel(String(orderId))}
                          className="text-red-500 hover:text-red-400 text-xs font-semibold"
                        >
                          Cancel
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <AirExpressPagination
            page={page}
            pageSize={PAGE_SIZE}
            total={total || orders.length}
            onPageChange={setPage}
          />
        </AirExpressSection>
      )}
    </AirExpressShell>
  )
}
