export type CareOrderDiscount =
  | { kind: 'code'; code: string }
  | { kind: 'custom'; valueType: 'percentage' | 'fixed_amount'; value: string }

export type DraftAppliedDiscount = {
  title: string
  description: string
  value_type: 'percentage' | 'fixed_amount'
  value: string
}

export type PricedCareLine = {
  index: number
  price: number
  quantity: number
  productId: number
  variantId: number
}

export type ResolvedCareDiscount = {
  orderDiscount?: DraftAppliedDiscount
  lineDiscounts: Array<DraftAppliedDiscount | undefined>
  summary: string
  tag?: string
}

function fail(message: string): never {
  const err = new Error(message) as Error & { status: number }
  err.status = 400
  throw err
}

export function couponTag(code: string) {
  return `coupon:${code.trim().replace(/,/g, '').slice(0, 36)}`
}

export function customDraftDiscount(
  discount: Extract<CareOrderDiscount, { kind: 'custom' }>,
  lineCount: number,
): ResolvedCareDiscount {
  const n = Number(discount.value)
  if (!Number.isFinite(n) || n <= 0) fail('Enter a discount greater than 0')
  if (discount.valueType === 'percentage' && n > 100) {
    fail('Percentage discount cannot be more than 100')
  }
  const title =
    discount.valueType === 'percentage' ? `Care discount ${n}%` : `Care discount ₹${n}`
  return {
    orderDiscount: {
      title,
      description: 'Discount added by care',
      value_type: discount.valueType,
      value: String(n),
    },
    lineDiscounts: Array.from({ length: lineCount }, () => undefined),
    summary: title,
  }
}

function applied(
  code: string,
  description: string,
  valueType: 'percentage' | 'fixed_amount',
  value: string,
): DraftAppliedDiscount {
  return {
    title: code,
    description,
    value_type: valueType,
    value,
  }
}

function lineEligible(
  line: PricedCareLine,
  rule: any,
  collections: Map<number, number[]>,
) {
  if (rule.target_selection !== 'entitled') return true
  const products = new Set((rule.entitled_product_ids || []).map(Number))
  const variants = new Set((rule.entitled_variant_ids || []).map(Number))
  const cols = new Set((rule.entitled_collection_ids || []).map(Number))
  if (line.productId && products.has(line.productId)) return true
  if (line.variantId && variants.has(line.variantId)) return true
  const have = collections.get(line.productId) || []
  return have.some((id) => cols.has(id))
}

/** Turn a Shopify price rule into draft-order discounts for these lines. */
export function discountFromPriceRule(
  rule: any,
  code: string,
  lines: PricedCareLine[],
  collections: Map<number, number[]>,
): ResolvedCareDiscount {
  const ratio =
    rule.prerequisite_to_entitlement_quantity_ratio ||
    rule.prerequisite_to_entitlement_purchase
  if (
    ratio &&
    (ratio.prerequisite_quantity || ratio.entitled_quantity || ratio.prerequisite_amount)
  ) {
    fail('Buy X Get Y coupons cannot be applied here. Enter a custom discount instead.')
  }
  if (rule.customer_selection && rule.customer_selection !== 'all') {
    fail('This coupon is limited to specific customers. Enter a custom discount instead.')
  }
  if (rule.target_type === 'shipping_line') {
    fail(
      'This coupon only discounts shipping. Enter a custom discount if the product total should be reduced.',
    )
  }
  if (rule.target_type && rule.target_type !== 'line_item') {
    fail('This coupon type cannot be applied here. Enter a custom discount instead.')
  }

  const valueType = String(rule.value_type || '')
  const amountOff = Math.abs(Number(rule.value))
  if (
    (valueType !== 'percentage' && valueType !== 'fixed_amount') ||
    !Number.isFinite(amountOff) ||
    amountOff <= 0
  ) {
    fail('This coupon type cannot be applied here. Enter a custom discount instead.')
  }
  if (valueType === 'percentage' && amountOff > 100) {
    fail('This coupon is not a valid percentage')
  }

  const entitled = rule.target_selection === 'entitled'
  if (
    entitled &&
    !(rule.entitled_product_ids || []).length &&
    !(rule.entitled_variant_ids || []).length &&
    !(rule.entitled_collection_ids || []).length
  ) {
    fail('This coupon is restricted and could not be matched to these products.')
  }

  const eligible = lines.filter((line) => lineEligible(line, rule, collections))
  if (!eligible.length) {
    fail('This coupon does not apply to the products on this order.')
  }

  const qty = eligible.reduce((sum, line) => sum + line.quantity, 0)
  const subtotal = eligible.reduce((sum, line) => sum + line.price * line.quantity, 0)
  const minSub = Number(rule.prerequisite_subtotal_range?.greater_than_or_equal_to || 0)
  const minQty = Number(rule.prerequisite_quantity_range?.greater_than_or_equal_to || 0)
  if (minSub && subtotal < minSub) {
    fail(`This coupon needs an order of at least ₹${minSub.toLocaleString('en-IN')}`)
  }
  if (minQty && qty < minQty) {
    fail(`This coupon needs at least ${minQty} items`)
  }

  const description = String(rule.title || code)
  const perUnitFixed = valueType === 'fixed_amount' && rule.allocation_method === 'each'
  const orderWide = !entitled && !perUnitFixed
  const tag = couponTag(code)

  if (orderWide) {
    return {
      orderDiscount: applied(code, description, valueType as 'percentage' | 'fixed_amount', String(amountOff)),
      lineDiscounts: lines.map(() => undefined),
      summary: `Coupon ${code}`,
      tag,
    }
  }

  const lineDiscounts: Array<DraftAppliedDiscount | undefined> = lines.map(() => undefined)
  if (valueType === 'percentage' || perUnitFixed) {
    for (const line of eligible) {
      lineDiscounts[line.index] = applied(
        code,
        description,
        valueType as 'percentage' | 'fixed_amount',
        String(amountOff),
      )
    }
  } else {
    const base = eligible.reduce((sum, line) => sum + line.price * line.quantity, 0)
    if (base <= 0) fail('This coupon does not apply to the products on this order.')
    const capped = Math.min(amountOff, base)
    let remaining = capped
    eligible.forEach((line, i) => {
      const lineTotal = line.price * line.quantity
      const share =
        i === eligible.length - 1
          ? remaining
          : Math.round(((capped * lineTotal) / base) * 100) / 100
      remaining = Math.round((remaining - share) * 100) / 100
      const perUnit = line.quantity > 0 ? share / line.quantity : share
      lineDiscounts[line.index] = applied(code, description, 'fixed_amount', perUnit.toFixed(2))
    })
  }

  return {
    lineDiscounts,
    summary: `Coupon ${code}`,
    tag,
  }
}
