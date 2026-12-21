// Diet plan sections. Keep in step with the website copy:
// fiberisefit-webApp/lib/consultation/plan-sections.ts

export type PlanGroup = 'meals' | 'guidelines'

export interface PlanSection {
  key: string
  label: string
  group: PlanGroup
  time?: string // shown next to meal titles
  placeholder: string
  defaultValue?: string
}

export const PLAN_SECTIONS: PlanSection[] = [
  { key: 'earlyMorning', label: 'Early morning', group: 'meals', time: '6–7 AM', placeholder: 'e.g. Warm water with lemon, 5 soaked almonds' },
  { key: 'breakfast', label: 'Breakfast', group: 'meals', time: '8–9 AM', placeholder: 'e.g. Vegetable poha or 2 besan chillas with curd' },
  { key: 'midMorning', label: 'Mid-morning', group: 'meals', time: '11 AM', placeholder: 'e.g. 1 seasonal fruit or coconut water' },
  { key: 'lunch', label: 'Lunch', group: 'meals', time: '1–2 PM', placeholder: 'e.g. 2 multigrain rotis, dal, sabzi, salad' },
  { key: 'evening', label: 'Evening snack', group: 'meals', time: '4–5 PM', placeholder: 'e.g. Green tea with roasted chana' },
  { key: 'dinner', label: 'Dinner', group: 'meals', time: '7–8 PM', placeholder: 'e.g. Moong dal khichdi with vegetables' },
  { key: 'bedtime', label: 'Bedtime', group: 'meals', time: 'Optional', placeholder: 'e.g. Warm turmeric milk' },
  { key: 'fyber', label: 'FYBER', group: 'guidelines', placeholder: 'How to take FYBER', defaultValue: '1 sachet daily in a glass of water, 30 minutes before a meal' },
  { key: 'water', label: 'Water', group: 'guidelines', placeholder: 'e.g. 3 litres a day', defaultValue: '3 litres a day' },
  { key: 'avoid', label: 'Foods to avoid', group: 'guidelines', placeholder: 'e.g. Fried food, sugary drinks, maida' },
  { key: 'activity', label: 'Activity', group: 'guidelines', placeholder: 'e.g. 30-minute brisk walk daily' },
  { key: 'advice', label: 'Advice & follow-up', group: 'guidelines', placeholder: 'Anything else the customer should know' },
]

export type PlanData = Record<string, string>

const MAX_FIELD = 500

/** Keeps known keys only, trimmed and capped. */
export function cleanPlanData(input: unknown): PlanData {
  const out: PlanData = {}
  if (!input || typeof input !== 'object') return out
  for (const { key } of PLAN_SECTIONS) {
    const value = (input as Record<string, unknown>)[key]
    if (typeof value === 'string' && value.trim()) out[key] = value.trim().slice(0, MAX_FIELD)
  }
  return out
}

export const planHasContent = (data: PlanData | null | undefined) => Boolean(data && Object.values(data).some((v) => v.trim()))

/** Plain-text version (kept as sharedPlan for older readers). */
export function planToText(data: PlanData) {
  return PLAN_SECTIONS.filter((s) => data[s.key]).map((s) => `${s.label}: ${data[s.key]}`).join('\n')
}
