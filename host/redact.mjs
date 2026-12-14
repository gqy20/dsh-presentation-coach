/**
 * Secret redaction shared by the feedback inbox and host logs.
 * Never log or persist raw credentials, bearer tokens or email addresses.
 */
export function redactSecrets(value, limit = 2000) {
  if (typeof value !== 'string') return ''
  return value
    .replace(/\bsk-[A-Za-z0-9_-]{8,}/g, '[redacted]')
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
    .replace(/((?:api[_-]?key|token|secret|password)\s*[:=]\s*)\S+/gi, '$1[redacted]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
    .trim()
    .slice(0, limit)
}
