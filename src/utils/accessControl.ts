/** Vytalix accounts — customer-service monitoring only. */
export const VYTALIX_HOME = '/vytalix/tickets'
export const VYTALIX_EMAIL_SUFFIX = '@vytalix.in'

const VYTALIX_MONITOR_PREFIXES = [
  '/customer-service/dashboard',
  '/customer-service/call-history',
  '/customer-service/recordings',
]

export function isVytalixUser(email?: string | null): boolean {
  const normalized = String(email || '')
    .toLowerCase()
    .trim()
  return normalized.endsWith(VYTALIX_EMAIL_SUFFIX)
}

export type CallCompany = 'vytalix' | 'fiberise'

/** Which company a signed-in user belongs to. Everyone else is Fiberise. */
export function companyForEmail(email?: string | null): CallCompany {
  return isVytalixUser(email) ? 'vytalix' : 'fiberise'
}

export function isVytalixOwner(email?: string | null, role?: string | null): boolean {
  return isVytalixUser(email) && role === 'super_admin'
}

export function isVytalixManager(role?: string | null): boolean {
  return role === 'manager'
}

/** Owner or manager — team performance and member access. */
export function isVytalixLead(email?: string | null, role?: string | null): boolean {
  return isVytalixOwner(email, role) || isVytalixManager(role)
}

/** Field staff: tickets only (view + act). */
export function isVytalixTicketStaff(role?: string | null): boolean {
  return role === 'service_engineer' || role === 'sales_executive'
}

export function canStartTicketComment(_role?: string | null): boolean {
  return true
}

export function isVytalixApiAllowed(pathname: string, role?: string | null): boolean {
  if (pathname === '/api/auth/me') return true
  if (pathname.startsWith('/api/auth/login')) return true
  if (pathname.startsWith('/api/auth/logout')) return true
  if (pathname.startsWith('/api/auth/refresh')) return true
  if (isVytalixTicketStaff(role)) {
    if (pathname === '/api/vytalix/tickets' || pathname.startsWith('/api/vytalix/tickets/')) return true
    if (pathname === '/api/vytalix/engineers') return true
    if (pathname === '/api/vytalix/directory') return true
    if (pathname === '/api/vytalix/notifications' || pathname.startsWith('/api/vytalix/notifications/')) return true
    if (pathname === '/api/vytalix/audit-logs' || pathname.startsWith('/api/vytalix/audit-logs/')) return true
    return false
  }
  if (pathname === '/api/customer-service' || pathname.startsWith('/api/customer-service/')) return true
  if (pathname === '/api/vytalix' || pathname.startsWith('/api/vytalix/')) return true
  return false
}

/** Agva Health Tech accounts — isolated workspace (no Fiberise CRM data). */
export const AGVA_HEALTH_HOME = '/agva/calls'

const AGVA_HEALTH_EMAIL_SUFFIX = '@agvahealthtech.com'

const AGVA_ALLOWED_PREFIXES = ['/agva', '/api/auth']

export function isAgvaHealthUser(email?: string | null): boolean {
  const normalized = String(email || '')
    .toLowerCase()
    .trim()
  return normalized.endsWith(AGVA_HEALTH_EMAIL_SUFFIX)
}

/** Care executive: Tasks + Delivered Orders + Care-created orders + Order Status. */
export const CARE_EXEC_HOME = '/customer-service/care-tasks'

const CARE_EXEC_ALLOWED_PREFIXES = [
  '/order-status',
  '/customer-service/care-tasks',
  '/customer-service/delivered-orders',
  '/customer-service/created-orders',
  '/customer-service/create-order',
  '/api/order-status',
  '/api/shopify/orders',
  '/api/care-tasks',
  '/api/customer-service',
  '/api/auth',
]

/** @deprecated use isCareExecutiveRole — kept for older sessions until re-login */
export function isSupportRole(role?: string | null): boolean {
  return role === 'support' || role === 'care_executive'
}

export function isCareExecutiveRole(role?: string | null): boolean {
  return role === 'care_executive' || role === 'support'
}

export function isAdminRole(role?: string | null): boolean {
  return role === 'admin' || role === 'super_admin'
}

/**
 * Login/refresh gate for role-restricted clients (e.g. care-executive mobile app).
 * `requiredRole=care_executive` also accepts legacy `support`.
 */
export function roleSatisfiesRequired(
  userRole?: string | null,
  requiredRole?: string | null,
): boolean {
  const required = String(requiredRole || '')
    .toLowerCase()
    .trim()
  if (!required) return true
  const actual = String(userRole || '')
    .toLowerCase()
    .trim()
  if (required === 'care_executive') return isCareExecutiveRole(actual)
  return actual === required
}

/** Nutritionist: consultations workspace only (appointments + customers). */
export const NUTRITIONIST_HOME = '/nutritionist'

const NUTRITIONIST_ALLOWED_PREFIXES = ['/nutritionist', '/api/nutritionist', '/api/auth']

export function isNutritionistRole(role?: string | null): boolean {
  return role === 'nutritionist'
}

/** Who may open the consultations workspace. */
export function canViewConsultations(role?: string | null): boolean {
  return isNutritionistRole(role) || isAdminRole(role)
}

export function isNutritionistApiAllowed(pathname: string): boolean {
  return NUTRITIONIST_ALLOWED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  )
}

export function homePathForRole(role?: string | null): string {
  if (isNutritionistRole(role)) return NUTRITIONIST_HOME
  return isCareExecutiveRole(role) ? CARE_EXEC_HOME : '/order-status'
}

export function homePathForUser(
  email?: string | null,
  role?: string | null,
): string {
  if (isAgvaHealthUser(email)) return AGVA_HEALTH_HOME
  if (isVytalixUser(email)) {
    return VYTALIX_HOME
  }
  return homePathForRole(role)
}

/** Pages / APIs a care executive may open. Everything else is blocked. */
export function isPathAllowedForRole(role: string | undefined | null, pathname: string): boolean {
  if (isNutritionistRole(role)) return isNutritionistApiAllowed(pathname)
  if (pathname === NUTRITIONIST_HOME || pathname.startsWith(`${NUTRITIONIST_HOME}/`)) {
    return canViewConsultations(role)
  }
  if (!isCareExecutiveRole(role)) return true
  // Full order detail in a new tab (not the Orders list)
  if (pathname.startsWith('/orders/') && pathname !== '/orders/') return true
  return CARE_EXEC_ALLOWED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  )
}

/** Route + API access for the signed-in user (Agva sandbox overrides role defaults). */
export function isPathAllowedForUser(
  email: string | undefined | null,
  role: string | undefined | null,
  pathname: string,
): boolean {
  if (isAgvaHealthUser(email)) {
    return AGVA_ALLOWED_PREFIXES.some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
    )
  }
  if (isVytalixUser(email)) {
    if (pathname === '/vytalix/teams' || pathname.startsWith('/vytalix/teams/')) {
      return isVytalixLead(email, role)
    }
    if (pathname === '/vytalix/performance' || pathname.startsWith('/vytalix/performance/')) {
      return isVytalixLead(email, role)
    }
    if (pathname === '/vytalix/audit-logs' || pathname.startsWith('/vytalix/audit-logs/')) return true
    if (pathname === '/vytalix/notifications' || pathname.startsWith('/vytalix/notifications/')) return true
    if (pathname === '/vytalix/tickets' || pathname.startsWith('/vytalix/tickets/')) return true
    if (isVytalixTicketStaff(role)) return false
    if (pathname === '/customer-service' || pathname === '/vytalix') return true
    return VYTALIX_MONITOR_PREFIXES.some(
      (page) => pathname === page || pathname.startsWith(`${page}/`),
    )
  }
  return isPathAllowedForRole(role, pathname)
}

export function isAgvaHealthApiAllowed(pathname: string): boolean {
  if (pathname === '/api/auth/me') return true
  if (pathname.startsWith('/api/auth/login')) return true
  if (pathname.startsWith('/api/auth/logout')) return true
  if (pathname.startsWith('/api/auth/refresh')) return true
  if (pathname === '/api/agva' || pathname.startsWith('/api/agva/')) return true
  return false
}
