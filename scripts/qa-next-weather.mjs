import assert from 'node:assert/strict'
import { mkdirSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { preview } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const outDir = path.resolve(root, process.env.QA_DIST || 'dist')
const childPath = '/weather-experience/index.html'
const bridge = 'lifeboard:weather-experience'
const city = 'Quartz Fixture City', geoCity = 'Consent Harbor'
const gps = { latitude: 47.123654, longitude: -119.842357 }
const inter = /^inter-[\w-]+-wght-normal\.[a-z0-9_-]+\.woff2$/i
const media = /\.(?:avif|bmp|gif|ico|jpe?g|png|svg|webp|webm|mp4|mp3|m4a|ogg|wav|flac|ttf|otf|woff2?)$/i
const forbidden = /googletagmanager\.com|google-analytics\.com|doubleclick\.net|clarity\.ms|plausible\.io|weather\.anhejin\.cn|(?:clouds_[123]|smoke_[12])\.(?:png|jpe?g)|\b(?:hail|sandstorm)\.mp3\b/i
const qa = (scope, name) => scope.locator('[data-qa="' + name + '"]')

function filesBelow(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name)
    return entry.isDirectory() ? filesBelow(file) : entry.isFile() ? [file] : []
  })
}

function verifyExport() {
  const next = path.join(outDir, 'weather-experience')
  const html = readFileSync(path.join(next, 'index.html'), 'utf8')
  assert.match(html, /\/weather-experience\/_next\/static\//)
  assert.doesNotMatch(html, /id=["']app["']/)
  let fonts = 0
  for (const file of filesBelow(next)) {
    if (media.test(file)) {
      assert.match(path.basename(file), inter, 'Unapproved media in Next export: ' + path.basename(file))
      fonts++
    }
    if (/\.(?:js|css|html)$/i.test(file)) {
      const body = readFileSync(file, 'utf8')
      assert.equal(forbidden.test(body), false, 'Tracker or upstream media in ' + path.relative(next, file))
      if (file.endsWith('.css')) assert.equal(/url\(\s*['"]?(?:https?:|\/\/|data:(?:image|audio|video))/i.test(body), false, 'Unapproved CSS media')
    }
  }
  assert.ok(fonts > 0, 'Expected local Inter assets')
  return fonts
}

function forecast(temperature, code, { hour = 8, dayTime = true } = {}) {
  const day = Date.parse(new Date().toISOString().slice(0, 10) + 'T00:00:00Z')
  const dates = (count, step, len) => Array.from({ length: count }, (_, i) => new Date(day + i * step).toISOString().slice(0, len))
  const hours = dates(48, 3_600_000, 16), days = dates(15, 86_400_000, 10)
  const series = (list, keys) => Object.fromEntries(Object.entries(keys).map(([key, value]) => [key, list.map(() => value)]))
  const rain = code === 61 ? 2 : 0, snow = code === 71 ? 0.5 : 0
  return {
    timezone: 'UTC', timezone_abbreviation: 'UTC',
    current: { time: hours[hour], interval: 900, temperature_2m: temperature, apparent_temperature: temperature + 1,
      relative_humidity_2m: 65, precipitation: rain, rain, showers: 0, snowfall: snow, weather_code: code,
      cloud_cover: 47, wind_speed_10m: 11, wind_direction_10m: 90, wind_gusts_10m: 18, surface_pressure: 1011, visibility: 10000, is_day: dayTime ? 1 : 0 },
    current_units: { temperature_2m: '°C', precipitation: 'mm', relative_humidity_2m: '%', wind_speed_10m: 'km/h', surface_pressure: 'hPa' },
    hourly_units: { precipitation_probability: '%', uv_index: '' },
    hourly: { time: hours, ...series(hours, { temperature_2m: temperature, apparent_temperature: temperature + 1,
      precipitation_probability: rain ? 78 : 10, precipitation: rain, weather_code: code, wind_speed_10m: 11, wind_gusts_10m: 18, uv_index: dayTime ? 2 : 0, is_day: dayTime ? 1 : 0 }) },
    daily: { time: days, ...series(days, { temperature_2m_max: temperature + 5, temperature_2m_min: temperature - 7,
      apparent_temperature_max: temperature + 4, apparent_temperature_min: temperature - 8, weather_code: code, precipitation_sum: 0,
      precipitation_probability_max: 20, wind_speed_10m_max: 15, wind_direction_10m_dominant: 110, wind_gusts_10m_max: 21, uv_index_max: 4 }),
      sunrise: days.map((date) => date + 'T06:00'), sunset: days.map((date) => date + 'T18:00') },
  }
}
const cityForecast = forecast(26, 3), gpsForecast = forecast(18, 1)
const air = { timezone: 'UTC', current_units: { us_aqi: 'USA AQI', european_aqi: 'European AQI', pm10: 'μg/m³', pm2_5: 'μg/m³' },
  current: { time: cityForecast.current.time, european_aqi: 20, us_aqi: 28, pm10: 10, pm2_5: 4 } }

const savedCity = {
  id: 87912304, name: city, latitude: 43.71, longitude: -121.62, elevation: 22,
  kind: 'Locality', countryCode: 'US', country: 'United States', admin1: 'Oregon',
  timezone: 'UTC', source: 'openMeteo',
}
const shots = process.env.QA_NEXT_WEATHER_ARTIFACTS === '1' ? path.join(root, '.qa', 'next-weather-live') : null
if (shots) mkdirSync(shots, { recursive: true })
async function screenshot(page, name) {
  if (shots) await page.screenshot({ path: path.join(shots, name + '.png'), animations: 'disabled' })
}
function deferred() {
  let release
  const promise = new Promise((resolve) => { release = resolve })
  return { promise, release }
}

async function prepared(browser, origin, viewport, options = {}) {
  const mobile = viewport.width < 600
  const context = await browser.newContext({ locale: 'en-US', timezoneId: 'UTC', viewport,
    isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1, reducedMotion: options.reducedMotion ?? 'reduce', serviceWorkers: 'block' })
  const trace = { fixtures: [], unexpected: [], media: [], sockets: 0 }
  await context.addInitScript(({ gps, bridge, initialCity }) => {
    window.__qaNextWeather = { geo: 0, latest: null, messages: [] }
    if (window === top) {
      localStorage.setItem('lifeboard.weather.provider', 'openMeteo')
      if (initialCity && !localStorage.getItem('lifeboard-weather-location')) {
        localStorage.setItem('lifeboard-weather-location', JSON.stringify(initialCity))
      }
    }
    Object.defineProperty(navigator.geolocation, 'getCurrentPosition', { value(resolve) {
      window.__qaNextWeather.geo++
      queueMicrotask(() => resolve({ coords: { ...gps, accuracy: 15 }, timestamp: Date.now() }))
    } })
    Object.defineProperty(navigator.geolocation, 'watchPosition', { value() {
      window.__qaNextWeather.geo++
      throw new Error('Unexpected background location watch')
    } })
    addEventListener('message', (event) => {
      const data = event.data
      if (event.origin !== location.origin || data?.channel !== bridge || data.version !== 1) return
      window.__qaNextWeather.messages.push(data.type)
      if (data.type === 'state') window.__qaNextWeather.latest = data.state
    })
  }, { gps, bridge, initialCity: options.saved ? savedCity : null })
  await context.routeWebSocket('**/*', (socket) => { trace.sockets++; socket.close() })
  await context.route('**/*', async (route) => {
    const req = route.request(), url = new URL(req.url())
    const locationPresent = [gps.latitude, gps.longitude].some((coordinate) =>
      url.href.includes(String(coordinate)) || (req.postData() || '').includes(String(coordinate)))
    const inChild = req.frame().parentFrame() !== null
    const respond = (kind, json, status = 200) => {
      trace.fixtures.push({ kind, locationPresent, inChild })
      return route.fulfill({ json, status, headers: { 'access-control-allow-origin': origin } })
    }
    if (url.origin === origin && !locationPresent) {
      if (url.pathname.startsWith('/weather-experience/') && media.test(url.pathname) && !inter.test(path.basename(url.pathname))) trace.media.push(url.pathname)
      return route.continue()
    }
    if (url.origin === 'https://geocoding-api.open-meteo.com' && url.pathname === '/v1/search') {
      return respond('search', { results: [{ id: 87912304, name: city, latitude: 43.71, longitude: -121.62, elevation: 22,
        feature_code: 'PPL', country_code: 'US', country: 'United States', admin1: 'Oregon', timezone: 'UTC' }] })
    }
    if (url.origin === 'https://api.open-meteo.com' && url.pathname === '/v1/forecast') {
      const plan = options.nextForecast?.() ?? {}
      await plan?.hold
      return plan.error
        ? respond('forecast-error', { error: true, reason: 'Synthetic weather service error' }, 400)
        : respond('forecast', plan.data ?? (locationPresent ? gpsForecast : cityForecast))
    }
    if (url.origin === 'https://air-quality-api.open-meteo.com' && url.pathname === '/v1/air-quality') return respond('air-quality', {
      ...air, latitude: Number(url.searchParams.get('latitude')), longitude: Number(url.searchParams.get('longitude')),
    })
    if (url.origin === 'https://api.bigdatacloud.net' && url.pathname === '/data/reverse-geocode-client') return respond('reverse', {
      countryCode: 'US', countryName: 'United States', principalSubdivision: 'Washington',
      principalSubdivisionCode: 'US-WA', city: geoCity, locality: 'QA District',
    })
    trace.unexpected.push({ origin: url.origin, inChild, locationPresent })
    return route.abort('blockedbyclient')
  })
  return { context, trace }
}

function assertIsolation(trace) {
  assert.deepEqual(trace.unexpected, [], 'Only intercepted fixture endpoints or same-origin assets may be requested')
  assert.deepEqual(trace.media, [])
  assert.equal(trace.sockets, 0)
  assert.ok(trace.fixtures.every((item) => !item.inChild), 'Provider traffic belongs only to the Vue host')
}

function assertNoCoordinates(value) {
  const json = JSON.stringify(value)
  assert.doesNotMatch(json, /"(?:latitude|longitude|coords|providerLocationIds|caiyunToken|customCoords)"\s*:/i)
  assert.ok(!json.includes(String(gps.latitude)) && !json.includes(String(gps.longitude)))
}

async function openExperience(page, origin, { width, height }) {
  const response = await page.goto(origin + '/weather?weatherEffectsQA=1')
  assert.equal(response?.status(), 200)
  const iframe = qa(page, 'react-weather-experience')
  await iframe.waitFor()
  assert.equal(await iframe.getAttribute('src'), childPath)
  assert.match(await iframe.getAttribute('allow'), /geolocation\s+'none'/)
  const box = await iframe.boundingBox()
  assert.ok(box && Math.abs(box.x) <= 1 && Math.abs(box.y) <= 1 &&
    Math.abs(box.width - width) <= 1 && Math.abs(box.height - height) <= 1, JSON.stringify({ box, width, height }))
  assert.equal(await page.locator('[data-weather-effects-region], [data-qa="weather-effect-lab"], .weather-workspace').count(), 0)
  const frame = page.frameLocator('[data-qa="react-weather-experience"]')
  await qa(frame, 'next-weather-page').waitFor()
  const child = page.frames().find((entry) => entry.url() === origin + childPath)
  assert.ok(child)
  await child.waitForFunction(() => window.__qaNextWeather.latest !== null)
  assert.equal(await child.evaluate(() => typeof window.__lifeBoardWeatherEffectsQA), 'undefined')
  return { frame, child }
}

const presetNames = ['sunny', 'rainy', 'snowy', 'cloudy', 'foggy', 'hail', 'sandstorm']
async function openPanel(frame) {
  if (await qa(frame, 'next-weather-page').getAttribute('data-weather-mode') === 'live') {
    await frame.locator('summary[aria-label="More weather actions"]').click()
    await qa(frame, 'live-weather-preview-menu').click()
  }
  const badge = qa(frame, 'react-weather-badge')
  if (await badge.isVisible()) {
    await badge.focus()
    await badge.press('Enter')
  }
  const panel = qa(frame, 'react-weather-panel')
  await panel.getByRole('button', { name: /close panel|关闭面板/i }).waitFor()
  return panel
}

async function presets(frame, child) {
  const panel = await openPanel(frame)
  assert.equal(await panel.locator('[data-qa^="react-weather-preset-"]').count(), presetNames.length)
  for (const name of presetNames) {
    const tile = qa(frame, 'react-weather-preset-' + name)
    await tile.scrollIntoViewIfNeeded()
    assert.ok(await tile.isVisible() && await tile.isEnabled(), 'Preset not reachable: ' + name)
    await tile.focus()
    await tile.press('Enter')
    await child.waitForFunction((value) =>
      document.querySelector('[data-qa="react-weather-scene"]')?.getAttribute('data-scene-weather') === value, name)
    assert.equal(await tile.getAttribute('aria-pressed'), 'true')
  }
  const sunny = qa(frame, 'react-weather-preset-sunny')
  await sunny.click()
  const time = panel.getByRole('slider', { name: /time \(24h\)|时间（24小时）/i })
  assert.equal(Number(await time.getAttribute('min')), 0)
  assert.equal(Number(await time.getAttribute('max')), 24)
  await time.focus()
  await time.press('Home')
  assert.equal(Number(await time.inputValue()), 0)
  await time.press('End')
  assert.equal(Number(await time.inputValue()), 24)
  const switcher = panel.getByRole('button', { name: /^(?:theme|主题)$/i })
  await switcher.focus()
  await switcher.press('Enter')
  await child.waitForFunction(() => document.querySelector('[data-weather-theme]')?.getAttribute('data-weather-theme') === 'dark')
  return panel
}

async function expectHostWeather(child, name, temperature, code) {
  await child.waitForFunction(({ name, temperature }) => {
    const data = window.__qaNextWeather.latest?.weatherData
    return data?.locationName.includes(name) && data.temperature === temperature
  }, { name, temperature }, { timeout: 12000 })
  const state = await child.evaluate(() => window.__qaNextWeather.latest)
  assert.equal(state.weatherData.weatherCode, code)
  assert.equal(state.weatherData.apparentTemperature, temperature + 1)
  assert.equal(state.localHour, 8)
  assert.equal(state.forecastData.hourly.length, 24)
  assert.equal(state.forecastData.hourly[0].temperature, temperature)
  assert.equal(state.forecastData.daily.length, 7)
  assert.equal(state.forecastData.daily[0].temperatureMax, temperature + 5)
  assertNoCoordinates(state)
}

async function expectDashboard(frame, { status, name, temperature, mode = 'live' }) {
  const view = frame.locator('[data-qa="next-weather-page"][data-weather-mode="' + mode + '"][data-weather-status="' + status + '"]')
  await view.waitFor()
  const location = qa(frame, 'live-weather-location')
  await location.waitFor()
  if (name) {
    await location.locator('[data-qa="live-weather-location-picker"]').waitFor()
    assert.match(await location.innerText(), new RegExp(name))
  }
  const number = qa(frame, 'live-weather-temperature')
  if (typeof temperature === 'number') {
    await number.waitFor()
    const rendered = (await number.innerText()).replace(/\u2212/g, '-')
    assert.match(rendered, new RegExp('(?:^|\\s)' + temperature + '\\s*°'))
  } else {
    assert.equal(await number.count(), 0, 'Missing data must never show an invented current temperature')
  }
  return view
}

async function expectInFirstView(page, target, viewport, label) {
  const box = await target.boundingBox()
  assert.ok(box && box.height > 0 && box.y >= 0 && box.y + box.height <= viewport.height + 2 &&
    box.x >= -1 && box.x + box.width <= viewport.width + 2,
  label + ' must fit the first viewport: ' + JSON.stringify(box))
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true)
}

async function genuineForecastCards(frame) {
  const days = qa(frame, 'live-weather-daily')
  const hours = qa(frame, 'live-weather-hourly')
  await days.waitFor()
  await hours.waitFor()
  assert.ok(await days.locator('li').count() >= 3, 'Observed provider daily data appears as readable rows')
  assert.equal(await hours.locator('li').count(), 24)
  assert.equal(await hours.locator('svg polyline').count(), 1, 'Actual hourly chart draws a temperature line')
  assert.ok(await hours.getByRole('region').getAttribute('tabindex') === '0', 'Hourly chart is keyboard-scrollable')
}

async function backgroundValue(page) {
  // Check the composited pixels outside the temperature column. This
  // includes the real renderer and scrim, not only a CSS data attribute.
  const viewport = page.viewportSize()
  const png = await page.screenshot({ clip: { x: Math.round(viewport.width * .86),
    y: Math.round(viewport.height * .19), width: 14, height: 14 } })
  return page.evaluate(async (encoded) => {
    const binary = Uint8Array.from(atob(encoded), (byte) => byte.charCodeAt(0))
    const bitmap = await createImageBitmap(new Blob([binary], { type: 'image/png' }))
    const canvas = new OffscreenCanvas(1, 1)
    const context = canvas.getContext('2d')
    context.drawImage(bitmap, 0, 0, 1, 1)
    bitmap.close()
    return [...context.getImageData(0, 0, 1, 1).data]
  }, png.toString('base64'))
}

async function exerciseReadyDashboard(browser, origin, entry) {
  const { viewport, kind, payload, condition, background } = entry
  const pending = deferred()
  let plan = { data: payload, hold: pending.promise }
  const { context, trace } = await prepared(browser, origin, viewport, { saved: true, nextForecast: () => plan })
  try {
    const page = await context.newPage()
    const uncaught = []
    page.on('pageerror', (error) => uncaught.push(error.message))
    let { frame, child } = await openExperience(page, origin, viewport)
    await expectDashboard(frame, { status: 'loading' })
    assert.equal(await qa(frame, 'react-weather-panel').count(), 0, 'Scenario settings are absent on initial dashboard')
    assert.equal(await page.evaluate(() => window.__qaNextWeather.geo), 0, 'Stored city does not call GPS')
    pending.release()
    const temperature = payload.current.temperature_2m
    await expectDashboard(frame, { status: 'ready', name: city, temperature })
    await genuineForecastCards(frame)
    assert.match(await qa(frame, 'live-weather-condition').innerText(), condition)
    const current = qa(frame, 'live-weather-temperature')
    await expectInFirstView(page, qa(frame, 'live-weather-location'), viewport, 'Current city')
    await expectInFirstView(page, current, viewport, 'Provider temperature')
    await expectInFirstView(page, qa(frame, 'live-weather-condition'), viewport, 'Current condition')
    await expectInFirstView(page, qa(frame, 'live-weather-range'), viewport, 'Actual high/low')
    assert.ok((await current.boundingBox()).height >= 48, 'First-screen temperature visually leads the layout')
    if (kind === 'rain-desktop') await expectInFirstView(page, qa(frame, 'live-weather-hourly'), viewport, 'Desktop hourly chart')
    await screenshot(page, kind)
    await qa(frame, 'live-weather-aqi').waitFor({ timeout: 12_000 })
    assert.match(await qa(frame, 'live-weather-aqi').innerText(), /\b28\b/)
    await child.waitForFunction((value) => document.querySelector('[data-qa="react-weather-scene"]')?.dataset.sceneWeather === value, background)
    const observed = await backgroundValue(page)
    await screenshot(page, kind)
    if (kind === 'snow-mobile') {
      const hours = qa(frame, 'live-weather-hourly')
      const track = hours.getByRole('region')
      await hours.scrollIntoViewIfNeeded()
      await hours.getByRole('button', { name: /later hours/i }).click()
      await child.waitForFunction(() => document.querySelector('.lb-live-hours-track')?.scrollLeft > 0)
      assert.ok(await child.evaluate(() => window.scrollY > 0))
      await screenshot(page, 'snow-mobile-below-fold')
      await child.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
      assert.equal(await track.evaluate((element) => element.scrollWidth > element.clientWidth), true)
    }

    if (kind === 'rain-desktop') {
      const refresh = deferred()
      plan = { data: forecast(33, 0), hold: refresh.promise }
      await qa(frame, 'live-weather-refresh').click()
      assert.match(await current.innerText(), /27\s*°/, 'Previous real forecast is retained while refreshing')
      await child.waitForFunction(() => document.querySelector('[data-qa="live-weather-refresh"]')?.disabled,
        undefined, { timeout: 7_000 })
      assert.equal(await qa(frame, 'live-weather-refresh').isEnabled(), false, 'Refresh is de-duplicated while pending')
      refresh.release()
      await expectDashboard(frame, { status: 'ready', name: city, temperature: 33 })
      await child.waitForFunction(() => document.querySelector('[data-qa="react-weather-scene"]')?.dataset.sceneWeather === 'sunny')
      assert.ok(trace.fixtures.filter(({ kind }) => kind === 'forecast').length >= 2)
      await screenshot(page, 'refreshed-clear-desktop')
      const networkCount = trace.fixtures.filter(({ kind }) => kind === 'forecast').length
      const cached = deferred()
      plan = { data: forecast(33, 0), hold: cached.promise }
      try {
        const reloaded = await openExperience(page, origin, viewport)
        frame = reloaded.frame
        child = reloaded.child
        await expectDashboard(frame, { status: 'ready', name: city, temperature: 33 })
        assert.equal(trace.fixtures.filter(({ kind }) => kind === 'forecast').length, networkCount,
          'A cached current reading renders even with an outstanding or skipped provider request')
      } finally {
        cached.release()
      }
    }

    const panel = await openPanel(frame)
    await qa(frame, 'react-weather-preset-foggy').click()
    await child.waitForFunction(() => document.querySelector('[data-qa="next-weather-page"]')?.dataset.weatherMode === 'preview')
    await child.waitForFunction(() => document.querySelector('[data-qa="react-weather-scene"]')?.dataset.sceneWeather === 'foggy')
    const retained = await child.evaluate(() => window.__qaNextWeather.latest.weatherData)
    assert.equal(retained.temperature, kind === 'rain-desktop' ? 33 : temperature)
    assertNoCoordinates(retained)
    assert.ok(await panel.isVisible(), 'Simulation controls are explicit in preview')
    await screenshot(page, 'manual-preview-' + kind)
    assert.equal(await page.evaluate(() => window.__qaNextWeather.geo), 0)
    assert.equal(await child.evaluate(() => window.__qaNextWeather.geo), 0)
    assert.deepEqual(uncaught, [])
    assertIsolation(trace)
    return observed
  } finally {
    pending.release()
    await context.close()
  }
}

async function exerciseDashboard(browser, origin) {
  const mobile = { width: 390, height: 844 }
  const desktop = { width: 1440, height: 900 }
  await exerciseReadyDashboard(browser, origin, { viewport: desktop, kind: 'rain-desktop', payload: forecast(27, 61),
    condition: /rain/i, background: 'rainy' })
  await exerciseReadyDashboard(browser, origin, { viewport: mobile, kind: 'snow-mobile',
    payload: forecast(-7, 71, { hour: 22, dayTime: false }), condition: /snow/i, background: 'snowy' })
  const clearDay = await exerciseReadyDashboard(browser, origin, { viewport: mobile, kind: 'clear-mobile',
    payload: forecast(21, 0, { hour: 12 }), condition: /clear|sunny/i, background: 'sunny' })
  const clearNight = await exerciseReadyDashboard(browser, origin, { viewport: mobile, kind: 'night-mobile',
    payload: forecast(13, 0, { hour: 22, dayTime: false }), condition: /clear|sunny/i, background: 'sunny' })
  const lightness = (pixel) => pixel[0] + pixel[1] + pixel[2]
  assert.ok(clearDay[3] === 255 && clearNight[3] === 255 && lightness(clearDay) > lightness(clearNight) + 35,
    'Nighttime clear weather paints visibly darker than daytime: ' + JSON.stringify({ clearDay, clearNight }))
  console.log('Live dashboard weather palette sample: ' + JSON.stringify({ clearDay, clearNight }))

  for (const saved of [false, true]) {
    const { context, trace } = await prepared(browser, origin, mobile, { saved, nextForecast: () => ({ error: true }) })
    try {
      const page = await context.newPage()
      const { frame, child } = await openExperience(page, origin, mobile)
      await expectDashboard(frame, { status: saved ? 'error' : 'empty' })
      assert.equal(await qa(frame, 'react-weather-panel').count(), 0)
      assert.equal(await qa(frame, 'react-weather-canvas').count(), 0)
      await qa(frame, 'live-weather-neutral-scene').waitFor({ state: 'attached' })
      await screenshot(page, saved ? 'error-mobile' : 'empty-mobile')
      assert.equal(await page.evaluate(() => window.__qaNextWeather.geo), 0)
      assert.equal(await child.evaluate(() => window.__qaNextWeather.geo), 0)
      if (!saved) assert.deepEqual(trace.fixtures, [], 'No empty-state background forecast calls')
      assertIsolation(trace)
    } finally {
      await context.close()
    }
  }
}

async function exerciseDesktop(browser, origin) {
  const viewport = { width: 1440, height: 900 }
  const postConsentForecast = deferred()
  let holdNewPlace = false
  const { context, trace } = await prepared(browser, origin, viewport, {
    nextForecast: () => holdNewPlace ? { hold: postConsentForecast.promise } : {},
  })
  try {
    const page = await context.newPage()
    const uncaught = []
    page.on('pageerror', (error) => uncaught.push(error.message))
    const { frame, child } = await openExperience(page, origin, viewport)
    const panel = await presets(frame, child)
    const map = panel.getByRole('button', { name: /^(?:World Map|世界地图)$/i })
    await map.focus()
    await map.press('Enter')
    const mapDialog = qa(frame, 'react-weather-city-dialog')
    await mapDialog.waitFor()
    await mapDialog.getByRole('combobox').press('Escape')
    if (await mapDialog.isVisible()) await mapDialog.getByRole('button', { name: /close panel|关闭面板/i }).click()
    await mapDialog.waitFor({ state: 'hidden' })
    await child.waitForFunction(() => document.activeElement?.getAttribute('title') === 'World Map',
      undefined, { timeout: 5_000 })
    assert.ok(await map.evaluate((element) => element === document.activeElement), 'Map dialog restores trigger focus')
    assert.equal(await page.evaluate(() => window.__qaNextWeather.geo), 0, 'No automatic browser geolocation')
    assert.equal(await child.evaluate(() => window.__qaNextWeather.geo), 0, 'Next frame must never call GPS')
    const search = qa(frame, 'react-weather-city-search')
    await search.fill('Quartz')
    await frame.getByRole('option', { name: new RegExp(city) }).waitFor()
    await search.press('ArrowDown')
    await search.press('Enter')
    await expectHostWeather(child, city, 26, 3)
    await expectDashboard(frame, { status: 'ready', name: city, temperature: 26 })
    assert.ok(trace.fixtures.some((item) => item.kind === 'search'))
    assert.ok(trace.fixtures.some((item) => item.kind === 'forecast' && !item.locationPresent))

    const locate = qa(frame, 'live-weather-locate')
    const consent = qa(page, 'xiaomi-current-location-dialog')
    await locate.click()
    await consent.waitFor()
    assert.ok(await page.evaluate(() => window.__qaNextWeather.messages.includes('locate')))
    assert.equal(await page.evaluate(() => window.__qaNextWeather.geo), 1)
    assert.equal(await child.evaluate(() => window.__qaNextWeather.geo), 0)
    assert.equal(trace.fixtures.filter((item) => item.locationPresent || item.kind === 'reverse').length, 0, 'Before consent, no GPS egress')
    await qa(page, 'xiaomi-current-location-cancel').click()
    await consent.waitFor({ state: 'hidden' })
    assert.equal(trace.fixtures.filter((item) => item.locationPresent || item.kind === 'reverse').length, 0, 'Cancel sends no current coordinates')

    await locate.click()
    await consent.waitFor()
    assert.equal(await page.evaluate(() => window.__qaNextWeather.geo), 2)
    assert.equal(trace.fixtures.filter((item) => item.locationPresent || item.kind === 'reverse').length, 0)
    holdNewPlace = true
    await qa(page, 'xiaomi-current-location-continue').click()
    await expectDashboard(frame, { status: 'loading', name: geoCity })
    const pending = await child.evaluate(() => window.__qaNextWeather.latest)
    assert.equal(pending.observation, null, 'Switching to a new place must not relabel the old forecast')
    postConsentForecast.release()
    await expectHostWeather(child, geoCity, 18, 1)
    await expectDashboard(frame, { status: 'ready', name: geoCity, temperature: 18 })
    assert.equal(trace.fixtures.filter((item) => item.kind === 'reverse' && item.locationPresent).length, 1)
    assert.ok(trace.fixtures.some((item) => item.kind === 'forecast' && item.locationPresent))
    assert.equal(await child.evaluate(() => window.__qaNextWeather.geo), 0)
    assertIsolation(trace)

    await qa(frame, 'live-weather-location-picker').click()
    await page.waitForURL('**/weather/cities')
    assert.equal(await qa(page, 'react-weather-experience').count(), 0)
    await page.goBack()
    await expectDashboard(frame, { status: 'ready', name: geoCity, temperature: 18 })
    await frame.locator('summary[aria-label="More weather actions"]').click()
    const home = frame.getByRole('button', { name: /^(?:back to lifeboard|返回 lifeboard)$/i })
    await home.focus()
    await home.press('Enter')
    await page.waitForURL('**/app')
    assert.equal(await qa(page, 'react-weather-experience').count(), 0, 'Weather frame must unmount on Home')
    await page.locator('a[href="/weather"]:visible').first().click()
    await page.waitForURL('**/weather')
    await page.frameLocator('iframe[data-qa="react-weather-experience"]').locator('[data-qa="next-weather-page"]').waitFor()
    for (const [url, heading] of [['/weather/cities', /cit|location|城市/i], ['/weather/15-day', /15.day|15\s*天/i]]) {
      assert.equal((await page.goto(origin + url))?.status(), 200)
      await page.getByRole('heading', { level: 1, name: heading }).first().waitFor()
      assert.equal(await qa(page, 'react-weather-experience').count(), 0, 'Vue weather utility must be outside Next frame')
    }
    assert.deepEqual(uncaught, [])
    assertIsolation(trace)
  } finally { postConsentForecast.release(); await context.close() }
}

async function exerciseMobile(browser, origin) {
  const viewport = { width: 390, height: 844 }
  const { context, trace } = await prepared(browser, origin, viewport)
  try {
    const page = await context.newPage()
    const uncaught = []
    page.on('pageerror', (error) => uncaught.push(error.message))
    const { frame, child } = await openExperience(page, origin, viewport)
    const panel = await openPanel(frame)
    assert.equal(await panel.locator('[data-qa^="react-weather-preset-"]').count(), presetNames.length)
    const close = panel.getByRole('button', { name: /close panel|关闭面板/i })
    await close.focus()
    await close.press('Escape')
    const badge = qa(frame, 'react-weather-badge')
    await badge.waitFor()
    assert.ok(await badge.evaluate((element) => element === document.activeElement))
    await qa(frame, 'live-weather-close-preview').click()
    await expectDashboard(frame, { status: 'empty' })
    assert.equal(await qa(frame, 'react-weather-panel').count(), 0)
    assert.equal(await qa(frame, 'react-weather-canvas').count(), 0, 'Exit preview restores the neutral empty-state backdrop')
    assert.equal(await child.evaluate(() => document.documentElement.scrollWidth), viewport.width)
    assert.equal(await page.evaluate(() => window.__qaNextWeather.geo), 0)
    assert.equal(await child.evaluate(() => window.__qaNextWeather.geo), 0)
    assert.deepEqual(trace.fixtures, [])
    assert.deepEqual(uncaught, [])
    assertIsolation(trace)
  } finally { await context.close() }
}

const foregroundQa = 'mobile-weather-foreground'
const foregroundSelector = '[data-qa="' + foregroundQa + '"]'

async function instrumentForeground(context) {
  await context.addInitScript(({ foregroundQa }) => {
    if (window === top) return
    const proto = CanvasRenderingContext2D.prototype
    const nativeRaf = requestAnimationFrame
    const nativeClear = proto.clearRect
    const observedCallbacks = new WeakSet()
    let surfaces = []
    const audit = {
      nextCall: 0, time: null, call: null, callback: null, lastScene: null, lastForeground: null,
      scenePaints: 0, foregroundPaints: 0, duplicatePaints: 0, splitCallbacks: 0, hits: 0, ridge: 0, freeze: false,
    }
    window.__qaMobilePrecipitation = audit
    window.requestAnimationFrame = (callback) => nativeRaf.call(window, (timestamp) => {
      if (audit.freeze && observedCallbacks.has(callback)) return
      audit.time = timestamp
      audit.call = ++audit.nextCall
      audit.callback = callback
      try { callback(timestamp) } finally { audit.time = null; audit.call = null; audit.callback = null }
    })
    proto.clearRect = function (...args) {
      const layer = this.canvas.dataset.qa
      const role = layer === foregroundQa ? 'Foreground' : layer === 'react-weather-canvas' ? 'Scene' : null
      if (role === 'Foreground') surfaces = [...document.querySelectorAll('[data-weather-foreground-collider]')]
        .map((element) => element.getBoundingClientRect())
      if (role && audit.time !== null) {
        if (audit.callback) observedCallbacks.add(audit.callback)
        const type = 'last' + role
        const other = role === 'Scene' ? audit.lastForeground : audit.lastScene
        if (audit[type]?.time === audit.time) audit.duplicatePaints++
        if (other?.time === audit.time && other.call !== audit.call) audit.splitCallbacks++
        audit[type] = { time: audit.time, call: audit.call }
        audit[role === 'Scene' ? 'scenePaints' : 'foregroundPaints']++
      }
      return nativeClear.apply(this, args)
    }
    function installTrace(method, counter) {
      const original = proto[method]
      proto[method] = function (...args) {
        if (this.canvas.dataset.qa === foregroundQa) {
          const [x, y] = args
          if ([x, y].every(Number.isFinite) && surfaces.some((rect) => {
            return x >= rect.left - 14 && x <= rect.right + 14 && y >= rect.top - 12 && y <= rect.bottom + 12 &&
              (Math.abs(y - rect.top) <= 12 || Math.abs(x - rect.left) <= 12 || Math.abs(x - rect.right) <= 12)
          })) audit[counter]++
        }
        return original.apply(this, args)
      }
    }
    installTrace('ellipse', 'hits')
    installTrace('quadraticCurveTo', 'ridge')
    window.__qaMobilePrecipitationSample = (targetSelector) => {
      const canvas = document.querySelector('[data-qa="' + foregroundQa + '"]')
      const target = document.querySelector(targetSelector)
      if (!canvas || !target) return null
      const rect = target.getBoundingClientRect(), stage = canvas.getBoundingClientRect()
      if (!stage.width || !stage.height || canvas.width <= 1 || canvas.height <= 1) return null
      const protectedRects = [...document.querySelectorAll('[data-weather-foreground-protect]')]
        .map((node) => node.getBoundingClientRect()).filter((box) => box.width >= 6 && box.height >= 6)
      const protects = (x, y, inset) => protectedRects.some((box) => x >= box.left + inset && x <= box.right - inset &&
        y >= box.top + inset && y <= box.bottom - inset)
      const scaleX = canvas.width / stage.width, scaleY = canvas.height / stage.height
      const ctx = canvas.getContext('2d')
      const rails = [], face = []
      let protectedSample = 0, protectedPaint = 0
      const x0 = Math.max(1, Math.ceil(rect.left - 7)), x1 = Math.min(innerWidth - 1, Math.floor(rect.right + 7))
      const y0 = Math.max(1, Math.ceil(rect.top - 10)), y1 = Math.min(innerHeight - 1, Math.floor(rect.bottom + 8))
      if (x1 <= x0 || y1 <= y0) return null
      const startX = Math.floor((x0 - stage.left) * scaleX), startY = Math.floor((y0 - stage.top) * scaleY)
      const readWidth = Math.ceil((x1 - stage.left) * scaleX) - startX + 1
      const readHeight = Math.ceil((y1 - stage.top) * scaleY) - startY + 1
      const pixels = ctx.getImageData(startX, startY, readWidth, readHeight).data
      const pixel = (x, y) => pixels[((Math.floor((y - stage.top) * scaleY) - startY) * readWidth +
        Math.floor((x - stage.left) * scaleX) - startX) * 4 + 3]
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const alpha = pixel(x, y) ?? 0
          if (protects(x, y, 3)) { protectedSample++; if (alpha >= 25) protectedPaint++ }
          else if (alpha >= 25) {
            const point = { x, y, alpha }
            if (rails.length < 180 &&
                (Math.abs(y - rect.top) < 11 || Math.abs(x - rect.left) < 12 || Math.abs(x - rect.right) < 12)) rails.push(point)
            if (face.length < 180 && x >= rect.left + 2 && x <= rect.right - 2 &&
                y >= rect.top + 2 && y <= rect.bottom - 2) face.push(point)
          }
        }
      }
      return { rails, face, protectedSample, protectedPaint, stageWidth: stage.width, stageHeight: stage.height }
    }
  }, { foregroundQa })
}

async function waitForMobilePaint(child, selector) {
  await child.waitForFunction((target) => {
    const sample = window.__qaMobilePrecipitationSample(target)
    return sample && sample.rails.length >= 5
  }, selector, { polling: 125, timeout: 12000 })
  return child.evaluate((target) => window.__qaMobilePrecipitationSample(target), selector)
}

async function scenePixelComparison(page, child, targetSelector, requireInside) {
  const capture = await child.waitForFunction(({ target, requireInside }) => {
    const sample = window.__qaMobilePrecipitationSample(target)
    if (!sample) return false
    const rails = requireInside ? sample.face : sample.rails
    if (rails.length < 5) return false
    window.__qaMobilePrecipitation.freeze = true
    return { ...sample, rails }
  }, { target: targetSelector, requireInside }, { polling: 125, timeout: 9000 })
  const sample = await capture.jsonValue()
  await capture.dispose()
  assert.ok(sample?.rails.length >= 5, 'Expected physically painted unprotected edge pixels')
  assert.ok(sample.protectedSample > 0, 'Exercise actual protected text in the visible collider')
  assert.equal(sample.protectedPaint, 0, 'Control and label glyphs are not painted over')
  const on = (await page.screenshot({ animations: 'disabled' })).toString('base64')
  await child.evaluate((selector) => { document.querySelector(selector).style.visibility = 'hidden' }, foregroundSelector)
  const off = (await page.screenshot({ animations: 'disabled' })).toString('base64')
  const difference = await page.evaluate(async ({ on, off, points }) => {
    const unpack = async (input) => {
      const bytes = Uint8Array.from(atob(input), (char) => char.charCodeAt(0))
      const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
      const canvas = new OffscreenCanvas(image.width, image.height)
      const ctx = canvas.getContext('2d')
      ctx.drawImage(image, 0, 0)
      return ctx.getImageData(0, 0, image.width, image.height)
    }
    const [before, after] = await Promise.all([unpack(on), unpack(off)])
    return points.filter(({ x, y }) => {
      const at = (y * before.width + x) * 4
      return Math.max(...[0, 1, 2].map((c) => Math.abs(before.data[at + c] - after.data[at + c]))) >= 8
    }).length
  }, { on, off, points: sample.rails })
  await child.evaluate((selector) => { document.querySelector(selector).style.visibility = '' }, foregroundSelector)
  assert.ok(difference >= 4, 'Foreground precipitation must change composited page pixels, not just its own canvas')
  return difference
}

async function exerciseWetForeground(browser, origin, width, wetKind) {
  const viewport = { width, height: 844 }
  const data = forecast(wetKind === 'rain' ? 16 : -5, wetKind === 'rain' ? 61 : 71)
  if (wetKind === 'rain') Object.assign(data.current, { rain: 8, precipitation: 8 })
  else data.current.snowfall = 2
  const { context, trace } = await prepared(browser, origin, viewport, {
    saved: true, nextForecast: () => ({ data }), reducedMotion: 'no-preference',
  })
  await instrumentForeground(context)
  try {
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    const { frame, child } = await openExperience(page, origin, viewport)
    const live = qa(frame, 'live-weather-long-range')
    await live.waitFor()
    const expected = wetKind === 'rain' ? 'rainy' : 'snowy'
    await child.waitForFunction((scene) => document.querySelector('[data-qa="react-weather-scene"]')?.dataset.sceneWeather === scene, expected)
    const overlay = qa(frame, foregroundQa)
    await overlay.waitFor({ state: 'visible', timeout: 7000 })
    assert.equal(await overlay.getAttribute('aria-hidden'), 'true')
    assert.equal(await overlay.evaluate((element) => getComputedStyle(element).pointerEvents), 'none')
    assert.notEqual(await live.getAttribute('data-weather-foreground-collider'), null)
    const target = '[data-qa="live-weather-long-range"]'
    await child.evaluate((selector) => {
      const top = document.querySelector(selector).getBoundingClientRect().top + window.scrollY
      window.scrollTo({ top: Math.max(0, top - 246), behavior: 'instant' })
    }, target)
    await child.waitForFunction((selector) => {
      const box = document.querySelector(selector).getBoundingClientRect()
      return window.scrollY > 50 && box.top >= 85 && box.bottom < innerHeight
    }, target)
    const first = await waitForMobilePaint(child, target)
    assert.equal(first.stageWidth, width)
    assert.ok(await live.evaluate((element) => {
      const box = element.getBoundingClientRect()
      return element.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2))
    }), 'Forecast CTA is still the hit target under the foreground')
    if (wetKind === 'rain') {
      await screenshot(page, 'foreground-rain-390-cta')
      await page.setViewportSize({ width: 360, height: 820 })
      await child.waitForFunction(() => innerWidth === 360)
      assert.equal((await waitForMobilePaint(child, target)).stageWidth, 360)
    }
    const primitives = wetKind === 'rain' ? 'hits' : 'ridge'
    await child.waitForFunction((key) => window.__qaMobilePrecipitation[key] >= 3, primitives, { polling: 125, timeout: 12000 })
    const visiblePixels = await scenePixelComparison(page, child, target, wetKind === 'rain')
    await screenshot(page, 'foreground-' + wetKind + '-' + (wetKind === 'rain' ? 360 : width) + '-cta')
    const audit = await child.evaluate(() => {
      const { scenePaints, foregroundPaints, duplicatePaints, splitCallbacks, hits, ridge } = window.__qaMobilePrecipitation
      return { scenePaints, foregroundPaints, duplicatePaints, splitCallbacks, hits, ridge }
    })
    assert.ok(audit.scenePaints > 0 && audit.foregroundPaints > 0)
    assert.equal(audit.duplicatePaints, 0)
    assert.equal(audit.splitCallbacks, 0, 'The foreground may not schedule a second weather RAF')
    assert.equal(await page.evaluate(() => window.__qaNextWeather.geo), 0)
    assert.equal(await child.evaluate(() => window.__qaNextWeather.geo), 0)
    if (wetKind === 'rain') {
      await live.focus()
      await live.press('Enter')
      await page.waitForURL('**/weather/15-day')
    }
    assert.deepEqual(errors, [])
    assertIsolation(trace)
    console.log('Mobile ' + wetKind + ' foreground passed at ' + width + 'px: ' + JSON.stringify({ visiblePixels, ...audit }))
  } finally { await context.close() }
}

async function exerciseInactiveForeground(browser, origin, viewport, weatherCode, reducedMotion) {
  const { context, trace } = await prepared(browser, origin, viewport, {
    saved: true, nextForecast: () => ({ data: forecast(16, weatherCode) }), reducedMotion,
  })
  await instrumentForeground(context)
  try {
    const page = await context.newPage()
    const { frame, child } = await openExperience(page, origin, viewport)
    await qa(frame, 'live-weather-hourly').waitFor()
    await child.waitForFunction((weather) => document.querySelector('[data-qa="react-weather-scene"]')?.dataset.sceneWeather === weather, weatherCode === 61 ? 'rainy' : 'sunny')
    const baseline = await child.evaluate(() => window.__qaMobilePrecipitation.foregroundPaints)
    await child.evaluate(async () => {
      for (let count = 0; count < 6; count++) await new Promise(requestAnimationFrame)
    })
    const after = await child.evaluate(() => window.__qaMobilePrecipitation.foregroundPaints)
    assert.ok(after <= baseline + 1, 'Dry, desktop, or reduced-motion scene must not continuously paint foreground')
    assertIsolation(trace)
  } finally { await context.close() }
}

async function exercisePreviewForeground(browser, origin) {
  const viewport = { width: 390, height: 844 }
  const { context, trace } = await prepared(browser, origin, viewport, { saved: true, reducedMotion: 'no-preference' })
  await instrumentForeground(context)
  try {
    const page = await context.newPage()
    const { frame, child } = await openExperience(page, origin, viewport)
    await qa(frame, 'live-weather-hourly').waitFor()
    await openPanel(frame)
    await qa(frame, 'react-weather-preset-rainy').click()
    await qa(frame, 'live-weather-preview-marker').waitFor()
    await qa(frame, foregroundQa).waitFor({ state: 'visible' })
    await child.waitForFunction(() => document.querySelector('[data-qa="react-weather-scene"]')?.dataset.sceneWeather === 'rainy' &&
      window.__qaMobilePrecipitation.foregroundPaints >= 5, undefined, { polling: 100 })
    const audit = await child.evaluate(() => ({ duplicate: window.__qaMobilePrecipitation.duplicatePaints, split: window.__qaMobilePrecipitation.splitCallbacks }))
    assert.deepEqual(audit, { duplicate: 0, split: 0 }, 'Preview reuses the single foreground animation coordinator')
    assertIsolation(trace)
  } finally { await context.close() }
}

async function exerciseForeground(browser, origin) {
  await exerciseWetForeground(browser, origin, 390, 'rain')
  await exerciseWetForeground(browser, origin, 320, 'snow')
  await exercisePreviewForeground(browser, origin)
  await exerciseInactiveForeground(browser, origin, { width: 1440, height: 900 }, 61, 'no-preference')
  await exerciseInactiveForeground(browser, origin, { width: 390, height: 844 }, 0, 'no-preference')
  await exerciseInactiveForeground(browser, origin, { width: 390, height: 844 }, 61, 'reduce')
}

// Playwright-managed Chromium is the default, CI may supply a known executable.
const fontCount = verifyExport()
const server = await preview({ root, build: { outDir }, preview: { host: '127.0.0.1', port: 0 } })
let browser
try {
  const address = server.httpServer.address()
  assert.ok(address && typeof address !== 'string')
  const origin = 'http://127.0.0.1:' + address.port
  const staticResponse = await fetch(origin + childPath)
  assert.equal(staticResponse.status, 200)
  assert.match(await staticResponse.text(), /\/weather-experience\/_next\/static\//)
  browser = await chromium.launch({
    headless: true,
    ...(process.env.QA_CHROMIUM ? { executablePath: process.env.QA_CHROMIUM }
      : process.env.LIFEBOARD_QA_CHANNEL ? { channel: process.env.LIFEBOARD_QA_CHANNEL } : {}),
  })
  if (process.env.QA_NEXT_WEATHER_FOREGROUND_ONLY !== '1') {
    await exerciseDashboard(browser, origin)
    await exerciseDesktop(browser, origin)
    await exerciseMobile(browser, origin)
  }
  await exerciseForeground(browser, origin)
  console.log('Next /weather production QA passed: live desktop and mobile forecast/dashboard, loading/refresh/cache/error, 7 explicit presets, keyboard/time/theme, consent isolation, Vue utility routes, ' + fontCount + ' local Inter assets.')
} finally {
  await browser?.close()
  await new Promise((resolve, reject) => server.httpServer.close((error) => error ? reject(error) : resolve()))
}
