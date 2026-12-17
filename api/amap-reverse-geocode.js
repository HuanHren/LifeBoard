import { isFiniteCoordinate, readJsonBody, requestJsonUpstream, sendJson } from '../server/weather/proxyHttp.js'

const AMAP_API_ORIGIN = 'https://restapi.amap.com'



function normalizeLocale(value) {
  if (value === 'zh-CN') return 'zh_cn'
  if (value === 'en-US') return 'en'
  return null
}


function stringOrNull(value) {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

function addressPart(value) {
  if (typeof value === 'string' && value.trim().length > 0) return value.trim()
  if (Array.isArray(value)) {
    return value.find((item) => typeof item === 'string' && item.trim().length > 0)?.trim() ?? null
  }
  return null
}

function createAmapUrl({ key, longitude, latitude, locale }) {
  const url = new URL('/v3/geocode/regeo', AMAP_API_ORIGIN)
  url.search = new URLSearchParams({
    key,
    location: `${longitude},${latitude}`,
    output: 'JSON',
    language: locale,
    extensions: 'base',
  }).toString()
  return url
}

function normalizeReverseLocation({ payload, longitude, latitude }) {
  const regeocode = payload?.regeocode
  if (!regeocode || typeof regeocode !== 'object') return null

  const component = regeocode.addressComponent ?? {}
  const city = addressPart(component.city)
  const district = addressPart(component.district)
  const province = addressPart(component.province)
  const name = city ?? district ?? province ?? stringOrNull(regeocode.formatted_address)
  const displayLabel =
    stringOrNull(regeocode.formatted_address) ??
    [name, province, 'China'].filter(Boolean).join(', ')

  if (!name) return null

  return {
    id: `amap-geolocation-${longitude.toFixed(5)}-${latitude.toFixed(5)}`,
    name,
    kind: 'Location',
    admin1: province,
    country: 'China',
    countryCode: 'CN',
    latitude,
    longitude,
    elevation: null,
    timezone: 'auto',
    displayLabel,
    source: 'amap-geolocation',
  }
}

export default async function handler(request, response) {
  response.setHeader('Cache-Control', 'no-store')

  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST')
    sendJson(response, 405, { error: 'methodNotAllowed' })
    return
  }

  const body = await readJsonBody(request)

  if (!body || typeof body !== 'object') {
    sendJson(response, 400, { error: 'invalidBody' })
    return
  }

  const key = typeof body.key === 'string' ? body.key.trim() : ''
  const longitude = body.longitude
  const latitude = body.latitude
  const locale = normalizeLocale(body.locale)

  if (key.length === 0) {
    sendJson(response, 400, { error: 'missingKey' })
    return
  }

  if (!isFiniteCoordinate(longitude, -180, 180) || !isFiniteCoordinate(latitude, -90, 90)) {
    sendJson(response, 400, { error: 'invalidCoordinates' })
    return
  }

  if (!locale) {
    sendJson(response, 400, { error: 'invalidLocale' })
    return
  }

  const upstream = await requestJsonUpstream(createAmapUrl({ key, longitude, latitude, locale }))
  if (upstream.kind === 'unavailable') {
    sendJson(response, 502, { error: 'amapUnavailable' })
    return
  }
  if (upstream.kind === 'unreadable') {
    sendJson(response, 502, { error: 'amapUnreadable' })
    return
  }
  if (upstream.kind === 'http' || upstream.payload?.status !== '1') {
    sendJson(response, 502, { error: 'amapRejected' })
    return
  }
  const payload = upstream.payload

  const location = normalizeReverseLocation({ payload, longitude, latitude })

  if (!location) {
    sendJson(response, 502, { error: 'amapNoLocation' })
    return
  }

  sendJson(response, 200, { location })
}
