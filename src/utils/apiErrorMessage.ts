const MESSAGE_KEYS = [
  'error',
  'message',
  'msg',
  'detail',
  'details',
  'description',
  'reason',
  'error_message',
  'errorMessage',
] as const

function tryParseJson(value: string): unknown {
  const trimmed = value.trim()
  if (!trimmed) return null
  const firstObj = trimmed.indexOf('{')
  const firstArr = trimmed.indexOf('[')
  const startCandidates = [firstObj, firstArr].filter((i) => i >= 0)
  if (startCandidates.length === 0) return null
  const start = Math.min(...startCandidates)
  const slice = trimmed.slice(start)
  try {
    return JSON.parse(slice)
  } catch {
    const last = Math.max(slice.lastIndexOf('}'), slice.lastIndexOf(']'))
    if (last > 0) {
      try {
        return JSON.parse(slice.slice(0, last + 1))
      } catch {
        return null
      }
    }
    return null
  }
}

function isNoise(text: string) {
  return /^(request failed|bad request|unauthorized|forbidden|not found|internal server error|ok)$/i.test(
    text.trim(),
  )
}

function fromObject(value: Record<string, unknown>, depth: number): string | null {
  if (depth > 6) return null

  for (const key of MESSAGE_KEYS) {
    const nested = value[key]
    if (typeof nested === 'string' && nested.trim()) {
      const parsed = tryParseJson(nested)
      if (parsed && typeof parsed === 'object') {
        const inner = fromUnknown(parsed, depth + 1)
        if (inner) return inner
      }
      const text = nested.trim()
      if (!isNoise(text)) return text
    }
    if (nested && typeof nested === 'object') {
      const inner = fromUnknown(nested, depth + 1)
      if (inner) return inner
    }
  }

  const errors = value.errors
  if (Array.isArray(errors) && errors.length) {
    const parts = errors
      .map((item) => fromUnknown(item, depth + 1))
      .filter((item): item is string => Boolean(item))
    if (parts.length) return parts.join(' · ')
  }

  return null
}

function fromUnknown(value: unknown, depth: number): string | null {
  if (value == null) return null
  if (typeof value === 'string') {
    const parsed = tryParseJson(value)
    if (parsed && typeof parsed === 'object') {
      const inner = fromUnknown(parsed, depth + 1)
      if (inner) return inner
    }
    const text = value.replace(/\s+/g, ' ').trim()
    return text && !isNoise(text) ? text : null
  }
  if (value instanceof Error) return fromUnknown(value.message, depth + 1)
  if (Array.isArray(value)) {
    const parts = value
      .map((item) => fromUnknown(item, depth + 1))
      .filter((item): item is string => Boolean(item))
    return parts.length ? parts.join(' · ') : null
  }
  if (typeof value === 'object') return fromObject(value as Record<string, unknown>, depth)
  return null
}

export function formatApiErrorMessage(
  input: unknown,
  fallback = 'Something went wrong. Please try again.',
): string {
  const message = fromUnknown(input, 0)
  if (message) {
    return message.length > 280 ? `${message.slice(0, 277).trim()}…` : message
  }
  return fallback
}

export function messageFromHttpErrorBody(text: string, fallback: string): string {
  return formatApiErrorMessage(text, fallback)
}
