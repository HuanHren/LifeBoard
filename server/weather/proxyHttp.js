import { Buffer } from 'node:buffer'

const MAX_REQUEST_BYTES = 16 * 1024
const MAX_PROVIDER_BYTES = 2 * 1024 * 1024
const UPSTREAM_TIMEOUT_MS = 10_000

export function sendJson(response, statusCode, payload) {
  response.statusCode = statusCode
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.setHeader('Cache-Control', 'no-store')
  response.end(JSON.stringify(payload))
}

export async function readJsonBody(request) {
  const parse = (text) => {
    try {
      return text && Buffer.byteLength(text) <= MAX_REQUEST_BYTES ? JSON.parse(text) : null
    } catch {
      return null
    }
  }

  if (typeof request.body === 'string') return parse(request.body)
  if (request.body && typeof request.body === 'object') {
    try {
      if (Buffer.isBuffer(request.body)) return parse(request.body.toString('utf8'))
      return Buffer.byteLength(JSON.stringify(request.body)) <= MAX_REQUEST_BYTES ? request.body : null
    } catch {
      return null
    }
  }
  if (Number(request.headers?.['content-length']) > MAX_REQUEST_BYTES) return null
  if (typeof request.on !== 'function') return null

  return new Promise((resolve) => {
    let size = 0
    const chunks = []
    request.on('data', (chunk) => {
      if (size > MAX_REQUEST_BYTES) return
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      size += buffer.byteLength
      if (size <= MAX_REQUEST_BYTES) chunks.push(buffer)
    })
    request.on('end', () => resolve(size > MAX_REQUEST_BYTES ? null : parse(Buffer.concat(chunks).toString('utf8'))))
    request.on('error', () => resolve(null))
    request.on('aborted', () => resolve(null))
  })
}

export function isFiniteCoordinate(value, min, max) {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
}

async function readUpstreamPayload(response) {
  if (!response.body || Number(response.headers.get('content-length')) > MAX_PROVIDER_BYTES) {
    void response.body?.cancel().catch(() => {})
    return null
  }

  const reader = response.body.getReader()
  const chunks = []
  let size = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > MAX_PROVIDER_BYTES) {
        void reader.cancel().catch(() => {})
        return null
      }
      chunks.push(value)
    }
    return { data: JSON.parse(Buffer.concat(chunks).toString('utf8')) }
  } catch {
    return null
  } finally {
    reader.releaseLock()
  }
}

export async function requestJsonUpstream(url) {
  let response
  try {
    response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      redirect: 'error',
    })
  } catch {
    return { kind: 'unavailable' }
  }

  if (!response.ok) {
    const retryAfter = response.headers.get('Retry-After')
    void response.body?.cancel().catch(() => {})
    return { kind: 'http', status: response.status, retryAfter }
  }

  const reply = await readUpstreamPayload(response)
  return reply ? { kind: 'success', payload: reply.data } : { kind: 'unreadable' }
}
