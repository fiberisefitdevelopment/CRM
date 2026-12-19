export const ISSUE_TYPES = [
  'HARDWARE',
  'SOFTWARE',
  'BOTH',
  'INTERNET ISSUE',
  'PAYMENT ISSUE',
] as const

export const HARDWARE_FAULTS = [
  'Display',
  'Turbine',
  'Motor Driver',
  'KNOB PCB',
  'MAIN PCB',
  'BATTERY',
  'CHARGER',
  'WIRING',
  'INTERNET ROUTER',
  'NONE OF THE ABOVE',
  'OTHER',
] as const

export type IssueType = (typeof ISSUE_TYPES)[number]
export type HardwareFault = (typeof HARDWARE_FAULTS)[number]

export const ASSIGNED_DEPARTMENTS = [
  'PCB',
  'Embedded',
  'Software',
  'Production',
  'Quality',
  'Marketing',
  'Accounts',
] as const

export type AssignedDepartment = (typeof ASSIGNED_DEPARTMENTS)[number]

export const TICKET_STATUSES = ['NEW', 'INPROGRESS', 'HOLD', 'RESOLVED'] as const
export type TicketStatus = (typeof TICKET_STATUSES)[number]

export const TICKET_STATUS_LABELS: Record<TicketStatus, string> = {
  NEW: 'New',
  INPROGRESS: 'In progress',
  HOLD: 'Hold',
  RESOLVED: 'Resolved',
}

export const TICKET_STATUS_CLASSES: Record<
  TicketStatus,
  { tab: string; tabActive: string; tabCount: string; tabCountActive: string; badge: string }
> = {
  NEW: {
    tab: 'border border-red-200 bg-red-50 text-red-700 hover:bg-red-100',
    tabActive: 'bg-red-600',
    tabCount: 'bg-red-100 text-red-800',
    tabCountActive: 'bg-white/25',
    badge: 'border border-red-200 bg-red-50 text-red-700',
  },
  INPROGRESS: {
    tab: 'border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100',
    tabActive: 'bg-emerald-600',
    tabCount: 'bg-emerald-100 text-emerald-800',
    tabCountActive: 'bg-white/25',
    badge: 'border border-emerald-200 bg-emerald-50 text-emerald-700',
  },
  HOLD: {
    tab: 'border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100',
    tabActive: 'bg-amber-500',
    tabCount: 'bg-amber-100 text-amber-900',
    tabCountActive: 'bg-white/25',
    badge: 'border border-amber-200 bg-amber-50 text-amber-800',
  },
  RESOLVED: {
    tab: 'border border-emerald-900/20 bg-emerald-950/10 text-emerald-950 hover:bg-emerald-950/15',
    tabActive: 'bg-emerald-950',
    tabCount: 'bg-emerald-900/15 text-emerald-950',
    tabCountActive: 'bg-white/20',
    badge: 'border border-emerald-900/20 bg-emerald-950 text-white',
  },
}

export function ticketStatusBadgeClass(value?: string | null): string {
  return TICKET_STATUS_CLASSES[normalizeTicketStatus(value)].badge
}

export function normalizeTicketStatus(value?: string | null): TicketStatus {
  const raw = String(value || '')
    .toUpperCase()
    .replace(/\s+/g, '')
  if (raw === 'IN-PROGRESS' || raw === 'IN_PROGRESS') return 'INPROGRESS'
  if (TICKET_STATUSES.includes(raw as TicketStatus)) return raw as TicketStatus
  return 'NEW'
}

export const VYTALIX_MEMBER_ROLES = [
  'manager',
  'agent',
  'service_engineer',
  'sales_executive',
  'employee',
] as const
export type VytalixMemberRole = (typeof VYTALIX_MEMBER_ROLES)[number]

export const VYTALIX_OWNER_NAME = 'Diwakar Vaish'
export const VYTALIX_OWNER_DESIGNATION = 'Owner'

export const VYTALIX_ROLE_LABELS: Record<string, string> = {
  super_admin: 'Owner',
  manager: 'Manager',
  agent: 'Agent',
  service_engineer: 'Service Engineer',
  sales_executive: 'Sales Executive',
  employee: 'Employee',
}

export function vytalixRoleLabel(role?: string | null) {
  const key = String(role || '')
  return VYTALIX_ROLE_LABELS[key] || key.replace(/_/g, ' ')
}

export function displayVytalixName(
  name?: unknown,
  email?: unknown,
  role?: unknown,
) {
  const n = String(name || '').trim()
  const mail = String(email || '').toLowerCase().trim()
  if (role === 'super_admin' && mail.endsWith('@vytalix.in')) return VYTALIX_OWNER_NAME
  if (/^vytalix owner$/i.test(n)) return VYTALIX_OWNER_NAME
  return n || (mail ? mail.split('@')[0] : '') || ''
}
