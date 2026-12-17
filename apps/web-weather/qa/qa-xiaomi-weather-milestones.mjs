import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { preview } from 'vite'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const m0 = process.env.QA_M0_BASELINE === '1'
const c = process.env.QA_MILESTONE_C1_C2 === '1'
const record = c && process.env.QA_MILESTONE_VIDEO === '1'
const motionCount = c ? 6 : 4, motionStep = c ? 200 : 250
const outDir = path.resolve(root, process.env.QA_DIST || 'dist')
const tag = process.env.QA_MILESTONE_EVIDENCE_TAG || ''
assert.match(tag, /^[a-z0-9-]{0,36}$/)
const evidence = path.join(root, '.qa', (m0 ? 'xiaomi-weather-m0' : c ? 'xiaomi-weather-c1-c2' : 'xiaomi-weather-m5') + (tag ? '-' + tag : ''))
const viewports = c ? [[390, 844], [1440, 900]] : [[390, 844], [430, 932], [768, 1024], [1440, 900], [1920, 1080]]
const scenes = [
  { id: 'cool-night-rain', palette: 'night-rain', temperature: 3, code: 61, hour: 21, rain: 4.8, clouds: 88, visibility: 6000, animated: true },
  { id: 'warm-night-haze', palette: 'night-haze', temperature: 4, code: 45, hour: 20, rain: 0, clouds: 57, visibility: 950, animated: true },
  { id: 'day-clear', palette: 'day-clear', temperature: 19, code: 0, hour: 12, rain: 0, clouds: 5, visibility: 16000, animated: false },
  { id: 'day-snow-ice', palette: 'day-snow-icy', temperature: -3, code: 71, hour: 11, rain: 0, snowfall: 2.2, clouds: 81, visibility: 4800, animated: true },
]
const city = { id: 87912304, name: 'Milestone Fixture City', latitude: 43.71, longitude: -121.62, elevation: 22,
  kind: 'Locality', countryCode: 'US', country: 'United States', admin1: 'Oregon', timezone: 'UTC', source: 'openMeteo' }
const longCity = 'Milestone Fixture City Overlooking the North Eastern Waterfront and the Old Central Railway District'
const selector = (name) => '[data-qa="' + name + '"]'
const qa = (scope, name) => scope.locator(selector(name))
const fingerprints = (buffer) => createHash('sha256').update(buffer).digest('hex').slice(0, 12)

function forecast(s) {
  const today = Date.parse(new Date().toISOString().slice(0, 10) + 'T00:00:00Z')
  const times = (length, delta, n) => Array.from({ length }, (_, i) => new Date(today + i * delta).toISOString().slice(0, n))
  const hourly = times(48, 3_600_000, 16), days = times(15, 86_400_000, 10)
  const vectors = (times, values) => Object.fromEntries(Object.entries(values).map(([key, value]) =>
    [key, times.map((_, index) => typeof value === 'function' ? value(index) : value)]))
  const day = s.hour >= 6 && s.hour < 18 ? 1 : 0
  const precipitation = s.rain + (s.snowfall || 0) / 10
  return {
    timezone: 'UTC', timezone_abbreviation: 'UTC', latitude: city.latitude, longitude: city.longitude,
    current: { time: hourly[s.hour], interval: 900, temperature_2m: s.temperature, apparent_temperature: s.temperature - 1,
      relative_humidity_2m: 81, precipitation, rain: s.rain, showers: 0, snowfall: s.snowfall || 0, weather_code: s.code,
      cloud_cover: s.clouds, wind_speed_10m: 11, wind_direction_10m: 150, wind_gusts_10m: 19, surface_pressure: 1010,
      visibility: s.visibility, is_day: day },
    current_units: { temperature_2m: '°C', precipitation: 'mm', relative_humidity_2m: '%', wind_speed_10m: 'km/h', surface_pressure: 'hPa', visibility: 'm' },
    hourly_units: { precipitation_probability: '%', uv_index: '' },
    hourly: { time: hourly, ...vectors(hourly, { temperature_2m: i => s.temperature + i % 4,
      apparent_temperature: s.temperature - 1, precipitation_probability: precipitation ? 75 : 2, precipitation,
      weather_code: s.code, wind_speed_10m: 11, wind_gusts_10m: 19, uv_index: day ? 2 : 0, is_day: day }) },
    daily: { time: days, ...vectors(days, { temperature_2m_max: i => c && i === 0 ? 5 : s.temperature + 4 + i % 3,
      temperature_2m_min: i => c && i === 0 ? 4 : s.temperature - 3 + i % 2, apparent_temperature_max: s.temperature + 4,
      apparent_temperature_min: s.temperature - 3, weather_code: s.code, precipitation_sum: precipitation,
      precipitation_probability_max: precipitation ? 82 : 3, wind_speed_10m_max: 15,
      wind_direction_10m_dominant: 150, wind_gusts_10m_max: 20, uv_index_max: 3 }),
      sunrise: days.map(d => d + 'T06:00'), sunset: days.map(d => d + 'T18:00') },
  }
}

async function xiaomiNightHazeFixture() {
  const data = JSON.parse(await readFile(path.join(root, 'tests/weather-xiaomi/fixtures/all.success.json'), 'utf8'))
  const day = new Date().toISOString().slice(0, 10)
  const stamp = day + 'T20:00:00+08:00'
  const list = (n, factory) => Array.from({ length: n }, (_, i) => factory(i))
  const laterDay = (i) => new Date(Date.parse(day + 'T00:00:00Z') + 86_400_000 * i).toISOString().slice(0, 10)
  Object.assign(data.current, { pubTime: stamp, weather: '53', temperature: { unit: 'C', value: '4' },
    feelsLike: { unit: 'C', value: '3' }, visibility: { unit: 'km', value: '1' } })
  data.updateTime = Date.parse(stamp)
  data.aqi.pubTime = stamp
  const windBase = data.forecastHourly.wind.value[0]
  data.forecastHourly.wind = { ...data.forecastHourly.wind, pubTime: stamp,
    value: list(24, i => ({ ...windBase, datetime: new Date(Date.parse(stamp) + i * 3_600_000).toISOString() })) }
  data.forecastHourly.temperature = { ...data.forecastHourly.temperature, pubTime: stamp, value: list(24, i => 4 + (i % 3)) }
  data.forecastHourly.weather = { ...data.forecastHourly.weather, pubTime: stamp, value: list(24, () => 53) }
  data.forecastHourly.precipitationProbability = { ...data.forecastHourly.precipitationProbability, pubTime: stamp, value: list(24, () => 1) }
  data.forecastDaily.pubTime = stamp
  data.forecastDaily.sunRiseSet.value = list(15, (i) => ({ from: laterDay(i) + 'T06:00:00+08:00', to: laterDay(i) + 'T18:00:00+08:00' }))
  data.forecastDaily.temperature.value = list(15, i => ({ from: String(8 + i % 4), to: String(1 + i % 2) }))
  data.forecastDaily.weather.value = list(15, () => ({ from: '53', to: '53' }))
  data.forecastDaily.precipitationProbability.value = list(15, () => '0')
  delete data.brandInfo
  delete data.sourceMaps.clientInfo
  const capabilityKeys = { current: 'current', alerts: 'alerts', hourly: 'forecastHourly', daily: 'forecastDaily',
    aqi: 'aqi', minutely: 'minutely', indices: 'indices', typhoon: 'typhoon', yesterday: 'yesterday',
    preHour: 'preHour', sourceMaps: 'sourceMaps', brandInfo: 'brandInfo', updateTime: 'updateTime' }
  const capabilities = Object.fromEntries(Object.entries(capabilityKeys).map(([field, key]) => {
    const value = data[key]
    return [field, !Object.hasOwn(data, key) ? 'missing' : value === null ? 'null' :
      Array.isArray(value) && !value.length ? 'empty-array' : 'available']
  }))
  return { ok: true, provider: 'xiaomi', operation: 'all', data, meta: { receivedAt: stamp, upstreamStatus: 200, capabilities } }
}

async function prepare(browser, origin, [width, height], scene, dir) {
  // WMO 45 is true fog; the exact warm night haze case uses sanitized Xiaomi code 53 in M5.
  const xiaomi = !m0 && scene.id === 'warm-night-haze'
  const vendor = xiaomi ? await xiaomiNightHazeFixture() : null
  const checkLongCity = !m0 && width <= 430 && scene.id === 'day-clear'
  const savedCity = xiaomi ? { ...city, name: 'Milestone Haze Fixture', countryCode: 'CN', country: 'China',
    latitude: 31.23, longitude: 121.47, timezone: 'Asia/Shanghai', providerLocationIds: { xiaomi: 'sanitized-location-key' } } : checkLongCity ? { ...city, name: longCity } : city
  const context = await browser.newContext({ locale: xiaomi ? 'zh-CN' : 'en-US', timezoneId: xiaomi ? 'Asia/Shanghai' : 'UTC', viewport: { width, height },
    isMobile: width < 768, hasTouch: width < 768, deviceScaleFactor: 1, reducedMotion: 'no-preference', serviceWorkers: 'block',
    ...(record && width === 390 && scene.id === 'cool-night-rain' ? { recordVideo: { dir, size: { width, height } } } : {}) })
  const trace = { forecast: 0, xiaomi: 0, air: 0, rejected: [], sockets: 0, childProvider: 0, errors: [] }
  await context.addInitScript(({ savedCity, xiaomi }) => {
    window.__milestoneGpsCalls = 0
    window.__milestoneUnpromptedAudio = 0
    if (window !== top) {
      if (PerformanceObserver.supportedEntryTypes.includes('layout-shift')) {
        window.__milestoneLayoutShifts = []
        new PerformanceObserver(list => {
          for (const event of list.getEntries()) window.__milestoneLayoutShifts.push({
            at: event.startTime, score: event.value, recentInput: event.hadRecentInput,
          })
        }).observe({ type: 'layout-shift', buffered: true })
      }
      window.addEventListener('message', event => {
        if (event.source === window.parent && event.origin === location.origin &&
            event.data?.type === 'state' && event.data.state?.observation) {
          window.__milestoneLoadedHostState = structuredClone(event.data)
        }
      }, { capture: true })
      const nativeRaf = requestAnimationFrame
      const clear = CanvasRenderingContext2D.prototype.clearRect
      const frames = window.__milestoneWeatherFrames = { scene: 0, foreground: 0, duplicates: 0, splitCallbacks: 0 }
      const last = { scene: null, foreground: null }
      let call = 0, active = null
      window.requestAnimationFrame = (callback) => nativeRaf.call(window, (stamp) => {
        active = { stamp, id: ++call }
        try { callback(stamp) } finally { active = null }
      })
      CanvasRenderingContext2D.prototype.clearRect = function (...args) {
        const qa = this.canvas.dataset.qa
        const layer = qa === 'react-weather-canvas' ? 'scene' : qa === 'mobile-weather-foreground' ? 'foreground' : null
        if (active && layer) {
          const other = last[layer === 'scene' ? 'foreground' : 'scene']
          if (last[layer]?.stamp === active.stamp) frames.duplicates++
          if (other?.stamp === active.stamp && other.id !== active.id) frames.splitCallbacks++
          last[layer] = active
          frames[layer]++
        }
        return clear.apply(this, args)
      }
    }
    if (typeof AudioContext === 'function') {
      const NativeAudioContext = AudioContext
      window.AudioContext = class extends NativeAudioContext {
        constructor(...args) {
          super(...args)
          window.__milestoneUnpromptedAudio++
        }
      }
    }
    if (window === top) {
      localStorage.setItem('lifeboard.weather.provider', xiaomi ? 'xiaomi' : 'openMeteo')
      localStorage.setItem('lifeboard-weather-location', JSON.stringify(savedCity))
    }
    function denied() {
      window.__milestoneGpsCalls++
      throw Error('Milestone QA must not access GPS')
    }
    Object.defineProperty(navigator.geolocation, 'getCurrentPosition', { value: denied })
    Object.defineProperty(navigator.geolocation, 'watchPosition', { value: denied })
  }, { savedCity, xiaomi })
  await context.routeWebSocket('**/*', socket => { trace.sockets++; socket.close() })
  const data = forecast(scene)
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    const inFrame = route.request().frame().parentFrame() !== null
    if (url.origin === origin && url.pathname === '/api/weather/xiaomi/all') {
      trace.forecast++
      trace.xiaomi++
      if (inFrame) trace.childProvider++
      assert.ok(vendor, 'Xiaomi calls must be covered by a synthetic case')
      return route.fulfill({ json: vendor })
    }
    if (url.origin === origin) return route.continue()
    if (url.origin === 'https://api.open-meteo.com' && url.pathname === '/v1/forecast') {
      trace.forecast++
      if (inFrame) trace.childProvider++
      return route.fulfill({ json: data, headers: { 'access-control-allow-origin': origin } })
    }
    if (url.origin === 'https://air-quality-api.open-meteo.com' && url.pathname === '/v1/air-quality') {
      trace.air++
      if (inFrame) trace.childProvider++
      return route.fulfill({ json: { latitude: city.latitude, longitude: city.longitude, timezone: 'UTC',
        current_units: { us_aqi: 'USA AQI', european_aqi: 'European AQI', pm10: 'μg/m³', pm2_5: 'μg/m³' },
        current: { time: data.current.time, us_aqi: 42, european_aqi: 28, pm10: 16, pm2_5: 7 } },
        headers: { 'access-control-allow-origin': origin } })
    }
    trace.rejected.push(url.origin)
    return route.abort()
  })
  return { context, trace }
}

async function snapshot(page, child, dir, filename) {
  const started = Date.now()
  const bytes = await page.screenshot({ path: path.join(dir, filename) })
  const sample = await child.evaluate(() => {
    const stage = document.querySelector('[data-qa="react-weather-scene"]')
    const digest = [...document.querySelectorAll('canvas')].map((source) => {
      if (source.width < 2 || source.height < 2) return 0
      const small = new OffscreenCanvas(48, 28)
      const ctx = small.getContext('2d')
      ctx.drawImage(source, 0, 0, 48, 28)
      return ctx.getImageData(0, 0, 48, 28).data.reduce((hash, value) => Math.imul(hash ^ value, 16777619), 2166136261) >>> 0
    })
    return { hash: digest, scrollY: scrollY, width: document.documentElement.scrollWidth,
      palette: stage?.getAttribute('data-wx-scene') ?? document.querySelector('[data-wx-scene]')?.getAttribute('data-wx-scene'),
      legacyScene: stage?.getAttribute('data-scene-weather'), viewport: [innerWidth, innerHeight] }
  })
  return { png: filename, digest: fingerprints(bytes), started, ...sample }
}

async function motionSamples(child) {
  return child.evaluate(async ({ count, step }) => {
    const start = performance.now(), rows = []
    for (let index = 0; index < count; index++) {
      if (index) await new Promise(resolve => setTimeout(resolve, Math.max(0, start + index * step - performance.now())))
      const animations = (document.querySelector('.wx-cloud-deck')?.getAnimations({ subtree: true }) || []).filter(animation => animation.playState === 'running')
        .map(animation => Math.round(Number(animation.currentTime) || 0))
      rows.push({ atMs: Math.round(performance.now() - start), paints: { ...window.__milestoneWeatherFrames }, animations })
    }
    return rows
  }, { count: motionCount, step: motionStep })
}

async function sampleContact(child, mustPaint) {
  const collect = (target) => {
    const overlay = document.querySelector('[data-qa="mobile-weather-foreground"]')
    const element = document.querySelector(target)
    if (!element || !overlay || overlay.width < 2 || overlay.height < 2) return null
    const surface = element.getBoundingClientRect(), stage = overlay.getBoundingClientRect()
    if (stage.width < 2 || stage.height < 2) return null
    const left = Math.max(0, surface.left - stage.left), right = Math.min(stage.width, surface.right - stage.left)
    const top = Math.max(0, surface.top - stage.top - 9), bottom = Math.min(stage.height, surface.bottom - stage.top + 3)
    const scaleX = overlay.width / stage.width, scaleY = overlay.height / stage.height
    if (right <= left || bottom <= top) return null
    const w = Math.max(1, Math.ceil((right - left) * scaleX)), h = Math.max(1, Math.ceil((bottom - top) * scaleY))
    const pixels = overlay.getContext('2d').getImageData(Math.floor(left * scaleX), Math.floor(top * scaleY), w, h).data
    let painted = 0
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i] >= 25) painted++
    return { painted, extent: [w, h] }
  }
  const target = selector('live-weather-long-range')
  if (!mustPaint) return child.evaluate(collect, target)
  const deadline = Date.now() + 5500
  let measured
  do {
    measured = await child.evaluate(collect, target)
    if (measured?.painted >= 4) break
    await child.evaluate(() => new Promise(requestAnimationFrame))
  } while (Date.now() < deadline)
  assert.ok(measured?.painted >= 4, 'Real wet mobile CTA contact must be painted')
  return measured
}

async function placeScroll(child, top) {
  await child.evaluate(y => window.scrollTo({ top: y, behavior: 'instant' }), top)
  await child.waitForFunction(y => Math.abs(y - scrollY) <= 2, top)
}

async function pixelContinuity(child, screenshotPath) {
  const png = (await readFile(screenshotPath)).toString('base64')
  return child.evaluate(async encoded => {
    const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0))
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')
    context.drawImage(bitmap, 0, 0)
    const samples = context.getImageData(0, 0, bitmap.width, bitmap.height).data
    const width = bitmap.width, height = bitmap.height
    const luminance = (x, y) => {
      const i = (y * width + x) * 4
      return .2126 * samples[i] + .7152 * samples[i + 1] + .0722 * samples[i + 2]
    }
    const pane = document.querySelector('.wx-hero-motion.wx-hero-protect')
    const cloud = document.querySelector('.wx-cloud-deck')
    const bank = document.querySelector('.wx-bank-window')
    const hero = pane.getBoundingClientRect()
    const scrim = getComputedStyle(pane, '::before')
    const bankStyle = getComputedStyle(bank)
    const mean = values => Math.round(100 * values.reduce((sum, n) => sum + n, 0) / values.length) / 100
    const section = (from, to) => Array.from({ length: to - from }, (_, i) => from + i)
    // Right-side samples avoid the left-aligned text. Report the entire local
    // curve and maximum step rather than assuming all contrast is a seam.
    const center = Math.round(width * (300 / 390))
    const ys = section(Math.round(height * .285), Math.round(height * .375))
    const columns = section(center - 15, center + 16).map(x => ({ x, yMean: mean(ys.map(y => luminance(x, y))) }))
    const edges = columns.slice(1).map(({ x, yMean }, i) => ({ x, step: Math.round(100 * Math.abs(yMean - columns[i].yMean)) / 100 }))
    const sky = section(Math.round(width * .64), Math.round(width * .92)).flatMap(x =>
      [0.12, .18, .24, .30, .36].map(ratio => luminance(x, Math.round(height * ratio)))).sort((a, b) => a - b)
    const q = p => Math.round(100 * sky[Math.floor((sky.length - 1) * p)]) / 100
    const channelStep = x => mean(ys.flatMap(y => [0, 1, 2].map(channel => {
      const offset = (y * width + x) * 4 + channel
      return Math.abs(samples[offset] - samples[offset - 4])
    })))
    const channelSeamAtX300 = width === 390 ? channelStep(300) : null
    return { center, columns, channelSeamAtX300, maxStep: edges.reduce((a, b) => a.step > b.step ? a : b),
      cloudContrast: { p10: q(.1), p50: q(.5), p90: q(.9) },
      heroRight: Math.round(hero.right), scrimRight: scrim.right, scrimBackground: scrim.backgroundImage,
      cloudBank: cloud.dataset.wxBank, bankMask: bankStyle.maskImage }
  }, png)
}

async function verifyHourlyDrag(page, frame) {
  const hourly = qa(frame, 'live-weather-hourly')
  const track = hourly.getByRole('region', { name: 'Hourly weather and temperature curve' })
  await track.scrollIntoViewIfNeeded()
  const left = () => track.evaluate(el => el.scrollLeft)
  const zero = await left()
  const bounds = await track.boundingBox()
  assert.ok(bounds && bounds.width > 250)
  const y = bounds.y + Math.min(55, bounds.height / 2)
  await page.mouse.move(bounds.x + 230, y)
  await page.mouse.down()
  await page.mouse.move(bounds.x + 70, y, { steps: 10 })
  await page.mouse.up()
  const dragged = await left()
  assert.ok(dragged > zero, 'Actual mouse drag must move the hourly forecast region')
  await hourly.getByRole('button', { name: 'Later hours' }).click()
  const later = await left()
  assert.ok(later > dragged, 'Later arrow must move the same region')
  await hourly.getByRole('button', { name: 'Earlier hours' }).click()
  const earlier = await left()
  assert.ok(earlier < later, 'Earlier arrow must move the same region')
  return { zero, dragged, later, earlier }
}

async function exerciseAlert(page, frame, child, dir) {
  // Xiaomi raw alert payload retains an unvalidated vendor shape. QA supplies a
  // normalized display-only alert through an isolated clone of the verified host message.
  const alert = {
    title: 'Synthetic heavy rain advisory',
    description: 'Synthetic bulletin for browser validation only. Avoid the test underpass until the advisory ends. This final sentence must be visible without truncation.',
    severityLabel: 'Yellow', status: 'Active', issuingAuthority: 'Milestone Weather QA',
    issuedAt: '2026-12-17T20:00:00+08:00', provider: 'xiaomi',
  }
  await child.evaluate(fixture => {
    const message = structuredClone(window.__milestoneLoadedHostState)
    if (!message?.state?.observation) throw Error('No validated live-weather host snapshot to clone')
    message.state.observation.alerts = [fixture]
    window.dispatchEvent(new MessageEvent('message', {
      data: message, origin: location.origin, source: window.parent,
    }))
  }, alert)
  const trigger = qa(frame, 'live-weather-alerts').getByRole('button', { name: alert.title })
  const dialog = frame.getByRole('dialog', { name: alert.title })
  const close = dialog.getByRole('button', { name: 'Close' })
  const assertFocus = async (locator, msg) => assert.equal(await locator.evaluate(el => document.activeElement === el), true, msg)
  await trigger.focus()
  await trigger.press('Enter')
  await dialog.waitFor()
  await assertFocus(close, 'Alert opens with focus on its dismiss button')
  const bulletin = dialog.getByText(alert.description, { exact: true })
  await bulletin.waitFor()
  assert.equal(await bulletin.evaluate(el => {
    const style = getComputedStyle(el)
    return (!style.webkitLineClamp || style.webkitLineClamp === 'none') &&
      el.scrollHeight <= el.clientHeight + 1
  }), true, 'Full bulletin must not be truncated')
  for (const fact of [alert.severityLabel, alert.status, alert.issuingAuthority]) {
    await dialog.getByText(fact, { exact: true }).waitFor()
  }
  assert.equal(await dialog.locator('time').getAttribute('datetime'), alert.issuedAt)
  await page.screenshot({ path: path.join(dir, 'alert-details.png') })
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await assertFocus(trigger, 'Escape returns focus to the alert trigger')
  await trigger.press('Enter')
  await dialog.waitFor()
  await close.click()
  await dialog.waitFor({ state: 'hidden' })
  await assertFocus(trigger, 'Close button returns focus to the alert trigger')
  return true
}

async function exerciseControls(page, frame, child, dir) {
  const play = qa(frame, 'live-weather-trend-play')
  const results = { trend: false, sheet: false, reducedMotion: false, alert: false }
  // Baseline mode deliberately doesn't assert features that M3 has not added.
  if (m0) return results
  const openTrend = qa(frame, 'live-weather-open-trend')
  await openTrend.focus()
  await openTrend.press('Enter')
  const trend = frame.getByRole('dialog')
  await trend.waitFor()
  await play.waitFor()
  const cursor = qa(frame, 'live-weather-trend-cursor')
  const before = await cursor.evaluate(el => el.getAttribute('aria-valuenow') || el.value || el.textContent)
  await play.click()
  await child.waitForFunction(({ selector, before }) => {
    const el = document.querySelector(selector)
    return el && (el.getAttribute('aria-valuenow') || el.value || el.textContent) !== before
  }, { selector: selector('live-weather-trend-cursor'), before }, { timeout: 6000 })
  await page.screenshot({ path: path.join(dir, 'trend-playing.png') })
  await play.press('Escape')
  await trend.waitFor({ state: 'hidden' })
  results.trend = true
  const openSheet = qa(frame, 'live-weather-open-15-day-sheet')
  await openSheet.focus()
  await openSheet.press('Enter')
  const sheet = frame.getByRole('dialog', { name: '15-day forecast' })
  await sheet.waitFor()
  assert.equal(await sheet.getByRole('listitem').count(), 15, 'The fixture supplies all 15 forecast days')
  assert.equal(await sheet.getByRole('button', { name: 'Close' }).evaluate(el => document.activeElement === el), true)
  if (c) {
    const first = sheet.getByRole('listitem').first()
    const high = first.getByText(/^5s*°/, { exact: false })
    const low = first.getByText(/^4s*°/, { exact: false })
    const a = await high.boundingBox(), b = await low.boundingBox()
    assert.ok(a && b && a.width > 0 && a.height > 0 && b.width > 0 && b.height > 0)
    assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y,
      'Adjacent 5°/4° labels must occupy distinct nonoverlapping boxes')
    results.nearTemperatures = { high: { width:a.width,height:a.height,x:a.x,y:a.y }, low: { width:b.width,height:b.height,x:b.x,y:b.y } }
  }
  await page.screenshot({ path: path.join(dir, '15-day-sheet.png') })
  if (record) await page.waitForTimeout(800)
  await page.keyboard.press('Escape')
  await sheet.waitFor({ state: 'hidden' })
  assert.equal(await openSheet.evaluate(el => document.activeElement === el), true, '15-day dismissal restores focus')
  results.sheet = true
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await child.waitForFunction(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  await child.evaluate(async () => {
    await new Promise(requestAnimationFrame)
    await new Promise(requestAnimationFrame)
  })
  const reduced = await snapshot(page, child, dir, 'reduced-first.png')
  await page.waitForTimeout(275)
  const later = await snapshot(page, child, dir, 'reduced-later.png')
  assert.deepEqual(reduced.hash, later.hash, 'Reduced-motion canvases must settle and stop repainting')
  results.reducedMotion = true
  results.alert = await exerciseAlert(page, frame, child, dir)
  return results
}

await mkdir(evidence, { recursive: true })
const server = await preview({ root, build: { outDir }, preview: { host: '127.0.0.1', port: 0 } })
let browser
const summary = { mode: m0 ? 'M0 baseline' : 'M5 candidate', environment: 'Headless browser/emulated mobile; no physical device or WeChat/Safari claims', cases: [] }
try {
  const address = server.httpServer.address()
  assert.ok(address && typeof address !== 'string')
  const origin = 'http://127.0.0.1:' + address.port
  browser = await chromium.launch({ headless: true, ...(process.env.QA_CHROMIUM ? { executablePath: process.env.QA_CHROMIUM } :
    process.env.LIFEBOARD_QA_CHANNEL || process.platform === 'win32' ?
      { channel: process.env.LIFEBOARD_QA_CHANNEL || 'msedge' } : {}) })
  for (const viewport of viewports) {
    for (const scene of scenes) {
      if (c && (scene.id !== 'cool-night-rain' && (viewport[0] !== 390 || scene.id !== 'warm-night-haze'))) continue
      const id = viewport.join('x') + '-' + scene.id
      if (process.env.QA_MILESTONE_FILTER && !id.includes(process.env.QA_MILESTONE_FILTER)) continue
      const dir = path.join(evidence, id)
      await mkdir(dir, { recursive: true })
      const { context, trace } = await prepare(browser, origin, viewport, scene, dir)
      try {
        const page = await context.newPage()
        page.on('pageerror', error => trace.errors.push(error.message))
        page.on('console', event => { if (event.type() === 'error') trace.errors.push(event.text()) })
        const response = await page.goto(origin + '/weather')
        assert.equal(response?.status(), 200)
        const iframe = qa(page, 'react-weather-experience')
        await iframe.waitFor()
        const frame = page.frameLocator(selector('react-weather-experience'))
        const ready = frame.locator(selector('live-weather-root') + '[data-status="ready"]')
        try { await ready.waitFor({ timeout: 8000 }) } catch (error) {
          const root = qa(frame, 'live-weather-root')
          throw new Error('Weather never became ready (' + id + '): ' + JSON.stringify({
            trace, status: await root.getAttribute('data-status').catch(() => null),
            message: await qa(frame, 'live-weather-status').textContent({ timeout: 1000 }).catch(() => null),
          }), { cause: error })
        }
        const child = page.frames().find(frame => new URL(frame.url()).pathname === '/weather-experience/index.html')
        assert.ok(child, 'Expected actual Next iframe')
        assert.match(await qa(frame, 'live-weather-temperature').innerText(), new RegExp('(?:^|\\D)' + scene.temperature + '(?:\\D|$)'))
        let longCityMetrics = null
        if (!m0 && viewport[0] <= 430 && scene.id === 'day-clear') {
          const place = frame.getByRole('button', { name: new RegExp('^' + longCity + ', Oregon, United States') })
          await place.waitFor()
          longCityMetrics = await place.locator('span').evaluate(el => {
            const explicit = parseFloat(getComputedStyle(el).lineHeight)
            const probe = el.cloneNode(false)
            probe.style.cssText = 'position:absolute;visibility:hidden;display:block;height:auto;white-space:nowrap'
            probe.textContent = 'City'
            el.after(probe)
            const line = Number.isFinite(explicit) ? explicit : probe.getBoundingClientRect().height
            probe.remove()
            return { line, height: el.clientHeight, text: el.textContent }
          })
          assert.equal(longCityMetrics.text, longCity + ', Oregon, United States')
          assert.ok(longCityMetrics.line > 0 && longCityMetrics.height <= 2 * longCityMetrics.line + 1,
            'Long city label must fit in two rendered line heights')
        }
        const rows = []
        await placeScroll(child, 0)
        if (c) await child.evaluate(async () => {
          await document.fonts.ready
          await new Promise(requestAnimationFrame)
          await new Promise(requestAnimationFrame)
        })
        const readyAt = await child.evaluate(() => performance.now())
        const motion = await motionSamples(child)
        if (!m0) {
          assert.ok(motion.every(row => row.paints.duplicates === 0 && row.paints.splitCallbacks === 0), 'Weather layers must share one actual RAF callback')
        }
        const imageStart = Date.now()
        for (let index = 0; index < motionCount; index++) {
          if (index) await page.waitForTimeout(Math.max(0, imageStart + index * motionStep - Date.now()))
          rows.push(await snapshot(page, child, dir, 'frame-' + (index + 1) + '.png'))
        }
        const warmMotion = c ? await motionSamples(child) : null
        if (warmMotion) {
          assert.ok(warmMotion.every(row => row.paints.duplicates === 0 && row.paints.splitCallbacks === 0))
          assert.ok(warmMotion.at(-1).paints.scene > warmMotion[0].paints.scene, 'Mounted weather canvas remains live after visual capture')
        }
        assert.ok(rows.every(row => row.width <= viewport[0] + 1), 'No horizontal overflow')
        if (!m0) assert.ok(rows.every(row => row.palette === scene.palette), 'Expected palette ' + scene.palette + ', got ' + rows.map(row => row.palette).join(','))
        const distinct = new Set(rows.map(row => row.digest)).size
        if (!m0 && scene.animated) assert.ok(distinct >= 2, 'Animated weather must change visible pixels')
        await placeScroll(child, 260)
        const scrolled = await snapshot(page, child, dir, 'scroll-260.png')
        let returned = null
        if (c) {
          if (record && viewport[0] === 390 && scene.id === 'cool-night-rain') await page.waitForTimeout(550)
          await placeScroll(child, 0)
          returned = await snapshot(page, child, dir, 'scroll-return-0.png')
        }
        const cta = qa(frame, 'live-weather-long-range')
        await cta.scrollIntoViewIfNeeded()
        assert.equal(await cta.evaluate(element => {
          const rect = element.getBoundingClientRect()
          const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
          return element === hit || element.contains(hit)
        }), true, 'Visual overlay must not intercept the CTA')
        let focused = null
        if (c) {
          const shifts = await child.evaluate(since => window.__milestoneLayoutShifts?.filter(item => item.at >= since) ?? null, readyAt)
          focused = { returned, layoutShifts: shifts,
            continuity: await pixelContinuity(child, path.join(dir, 'frame-1.png')),
            hourlyDrag: viewport[0] >= 1000 ? await verifyHourlyDrag(page, frame) : null }
          await cta.scrollIntoViewIfNeeded()
        }
        const contact = await sampleContact(child, !m0 && viewport[0] < 768 && (scene.rain > 0 || Boolean(scene.snowfall)))
        await cta.screenshot({ path: path.join(dir, '15-day-cta.png') })
        const runInteractions = viewport[0] === 390 && scene.id === 'cool-night-rain'
        const controls = runInteractions ? await exerciseControls(page, frame, child, dir) : null
        assert.equal(await page.evaluate(() => window.__milestoneGpsCalls), 0)
        assert.equal(await child.evaluate(() => window.__milestoneGpsCalls), 0)
        assert.equal(await child.evaluate(() => window.__milestoneUnpromptedAudio), 0)
        assert.ok(trace.forecast > 0)
        if (!m0 && scene.id === 'warm-night-haze') assert.ok(trace.xiaomi > 0, 'Build with VITE_XIAOMI_WEATHER_ENABLED=true to test native haze')
        assert.deepEqual([trace.rejected, trace.sockets, trace.childProvider, trace.errors], [[], 0, 0, []])
        summary.cases.push({ id, frames: rows, motion, warmMotion, scrolled, contact, longCityMetrics, focused, distinctScreenshotFrames: distinct, controls, trace })
        console.log(id + ': ' + distinct + '/' + motionCount + ' distinct PNGs; scroll ' + scrolled.scrollY)
      } finally { await context.close() }
    }
  }
  assert.ok(summary.cases.length > 0, 'Case filter matched nothing')
  console.log('Weather milestone QA completed: ' + summary.cases.length + ' cases')
} finally {
  await writeFile(path.join(evidence, 'summary.json'), JSON.stringify(summary, null, 2) + '\n')
  await browser?.close()
  await new Promise((resolve, reject) => server.httpServer.close(error => error ? reject(error) : resolve()))
}
