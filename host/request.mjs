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
export function statusCode(status){
  return ({400:'BAD_REQUEST',403:'FORBIDDEN',404:'NOT_FOUND',405:'METHOD_NOT_ALLOWED',409:'CONFLICT',413:'PAYLOAD_TOO_LARGE'})[status] ?? 'REQUEST_FAILED'
}
export function traced(handler, { log, category = 'route' } = {}) {
  return async (req, res, peer) => {
    const requestId = newRequestId()
    const started = Date.now()
    beginRequest(res, requestId)
    res.once?.('finish',()=>{
      if(res.statusCode>=400&&res.statusCode<500)log?.warn?.(category,'request failed',{requestId,traceId:requestId,code:statusCode(res.statusCode),durationMs:Date.now()-started})
    })
    try {
      // Loopback can also carry remote connections through the DSH bridge.
      if (peer?.principal?.kind !== 'owner' || peer.signal?.aborted) {
        res.writeHead(403, { 'content-type': 'application/json', 'cache-control': 'no-store' })
        res.end(JSON.stringify({ error: '需要工作区所有者身份', code: 'FORBIDDEN', requestId, traceId: requestId }))
        return
      }
      return await handler(req, res, requestId)
    } catch (error) {
      log?.error(category, 'request failed', {
        requestId,traceId:requestId,code:'REQUEST_FAILED',
        durationMs: Date.now() - started,
        errorType:error instanceof Error?error.name:'unknown',
      })
      if (!res.headersSent) {
        const text = JSON.stringify({ error: '插件请求失败', requestId, traceId:requestId,code:'REQUEST_FAILED' })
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
