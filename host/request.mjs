/**
 * Loopback route helpers shared by the host modules.
 *
 * Every request gets a `x-coach-request-id` response header and, on failure,
 * the same id in the JSON body. The host log carries the id so a user-visible
 * error can be traced to one request without exposing request contents.
 */
import { randomUUID } from 'node:crypto'

export function newRequestId() {
  return randomUUID()
}

export function beginRequest(res, requestId) {
  try {
    res.setHeader?.('x-coach-request-id', requestId)
  } catch {
    // A mock response in tests may not implement setHeader.
  }
}
export function traced(handler, { log, category = 'route' } = {}) {
  return async (req, res) => {
    const requestId = newRequestId()
    const started = Date.now()
    beginRequest(res, requestId)
    try {
      return await handler(req, res, requestId)
    } catch (error) {
      log?.error(category, 'request failed', {
        requestId,
        durationMs: Date.now() - started,
        error,
      })
      if (!res.headersSent) {
        const text = JSON.stringify({ error: '插件请求失败', requestId })
        try {
          res.writeHead(500, {
            'content-type': 'application/json; charset=utf-8',
            'cache-control': 'no-store',
            'content-length': Buffer.byteLength(text),
          })
          res.end(text)
        } catch {
          // The response may already be gone.
        }
      }
    }
  }
}
