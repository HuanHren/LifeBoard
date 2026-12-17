import { afterEach, describe, expect, it, vi } from 'vitest'
import caiyun from '../../api/caiyun-weather.js'

function responseHarness() {
  const headers = new Headers()
  let value: unknown
  const response = {
    statusCode: 0,
    setHeader(name: string, header: string) { headers.set(name, header) },
    end(body: string) { value = JSON.parse(body) },
  }
  return { response, headers, body: () => value }
}

const request = {
  method: 'POST',
  body: { token: 'synthetic-token', longitude: 113.5, latitude: 34.5, locale: 'zh-CN' },
}

afterEach(() => vi.unstubAllGlobals())

describe('Caiyun proxy status contract', () => {
  it('preserves Retry-After and rate-limiting even without a JSON upstream response', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('not JSON', {
      status: 429,
      headers: { 'Retry-After': '120' },
    })))
    const result = responseHarness()
    await caiyun(request, result.response)

    expect(result.response.statusCode).toBe(429)
    expect(result.headers.get('Retry-After')).toBe('120')
    expect(result.body()).toEqual({ error: 'caiyunRateLimited', status: 429 })
  })

  it('rejects oversized streamed input without sending it upstream', async () => {
    const fetchWeather = vi.fn()
    vi.stubGlobal('fetch', fetchWeather)
    const { response } = responseHarness()
    await caiyun({ method: 'POST', body: JSON.stringify({ ...request.body, token: 'A'.repeat(18_000) }) }, response)
    expect(response.statusCode).toBe(400)
    expect(fetchWeather).not.toHaveBeenCalled()
  })
})
