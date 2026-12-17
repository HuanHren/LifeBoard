import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { preview } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const evidence = path.join(root, '.qa/weather-effects-browser')
const suppliedUrl = process.env.QA_BASE_URL ? new URL(process.env.QA_BASE_URL) : null
if (suppliedUrl &&
    (!['127.0.0.1', 'localhost', '[::1]'].includes(suppliedUrl.hostname) ||
     !['http:', 'https:'].includes(suppliedUrl.protocol) || suppliedUrl.username ||
     suppliedUrl.password || suppliedUrl.pathname !== '/' || suppliedUrl.search || suppliedUrl.hash)) {
  throw new Error('QA_BASE_URL must be a bare loopback HTTP(S) origin for intercepted fixtures')
}

const qaLocation = {
  id: 'qa-weather-effects-fixture',
  name: 'Weather Effects QA',
  displayLabel: 'Weather Effects QA',
  kind: 'Location',
  admin1: null,
  country: 'QA fixture',
  countryCode: 'ZZ',
  elevation: null,
  latitude: 0,
  longitude: 0,
  timezone: 'UTC',
  source: 'openMeteo',
}

function forecastFixture(weatherCode = 1) {
  const now = new Date()
  const day = Date.parse(now.toISOString().slice(0, 10) + 'T00:00:00Z')
  const hours = Array.from({ length: 48 }, (_, index) =>
    new Date(day + index * 3_600_000).toISOString().slice(0, 16),
  )
  const days = Array.from({ length: 15 }, (_, index) =>
    new Date(day + index * 86_400_000).toISOString().slice(0, 10),
  )
  return {
    timezone: 'UTC',
    timezone_abbreviation: 'UTC',
    current: {
      time: now.toISOString().slice(0, 16), interval: 900, temperature_2m: 21, apparent_temperature: 20,
      relative_humidity_2m: 69, precipitation: 0, rain: 0, showers: 0, snowfall: 0,
      weather_code: weatherCode, cloud_cover: 25, wind_speed_10m: 12, wind_direction_10m: 90,
      wind_gusts_10m: 17, surface_pressure: 1002, visibility: 10000, is_day: 1,
    },
    current_units: {
      temperature_2m: '°C', precipitation: 'mm', relative_humidity_2m: '%',
      wind_speed_10m: 'km/h', surface_pressure: 'hPa',
    },
    hourly_units: { precipitation_probability: '%', uv_index: '' },
    hourly: {
      time: hours,
      temperature_2m: hours.map(() => 21), apparent_temperature: hours.map(() => 20),
      precipitation_probability: hours.map(() => 0), precipitation: hours.map(() => 0),
      weather_code: hours.map(() => weatherCode), wind_speed_10m: hours.map(() => 12),
      wind_gusts_10m: hours.map(() => 17), uv_index: hours.map(() => 1),
      is_day: hours.map(() => 1),
    },
    daily: {
      time: days,
      weather_code: days.map(() => weatherCode),
      temperature_2m_max: days.map(() => 24), temperature_2m_min: days.map(() => 14),
      apparent_temperature_max: days.map(() => 23), apparent_temperature_min: days.map(() => 13),
      precipitation_sum: days.map(() => 0), precipitation_probability_max: days.map(() => 0),
      wind_speed_10m_max: days.map(() => 12), wind_direction_10m_dominant: days.map(() => 90),
      wind_gusts_10m_max: days.map(() => 17), uv_index_max: days.map(() => 4),
      sunrise: days.map((date) => date + 'T05:30'), sunset: days.map((date) => date + 'T19:30'),
    },
  }
}

async function prepareContext(browser, origin, options = {}) {
  const { qaWithoutCity = false, ...browserOptions } = options
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    locale: 'en-US',
    timezoneId: 'UTC',
    colorScheme: 'light',
    serviceWorkers: 'block',
    ...browserOptions,
  })
  await context.addInitScript((location) => {
    if (location) localStorage.setItem('lifeboard-weather-location', JSON.stringify(location))
    localStorage.setItem('lifeboard.weather.provider', 'openMeteo')
    function disallowRealPosition() {
      throw new Error('Position access is forbidden in weather-effects QA')
    }
    navigator.geolocation.getCurrentPosition = disallowRealPosition
    navigator.geolocation.watchPosition = disallowRealPosition
    // Observe geometry actually emitted by the renderer, independently of its
    // normalized cloud inputs. Draw targets here are procedural OffscreenCanvases.
    const nativeRaf = window.requestAnimationFrame
    let rafTime = null
    window.__qaWeatherRaf = { lastFrame: null, framePaints: 0, duplicateFramePaints: 0 }
    window.requestAnimationFrame = (callback) => nativeRaf.call(window, (timestamp) => {
      rafTime = timestamp
      try { callback(timestamp) } finally { rafTime = null }
    })
    const nativeDrawImage = CanvasRenderingContext2D.prototype.drawImage
    const nativeClearRect = CanvasRenderingContext2D.prototype.clearRect
    CanvasRenderingContext2D.prototype.clearRect = function (...args) {
      if (this.canvas.dataset.qa === 'weather-effect-canvas') {
        window.__qaWeatherCloudDraw = []
        const probe = window.__qaWeatherRaf
        if (rafTime !== null) {
          probe.framePaints++
          if (probe.lastFrame === rafTime) probe.duplicateFramePaints++
          probe.lastFrame = rafTime
        }
      }
      return nativeClearRect.apply(this, args)
    }
    CanvasRenderingContext2D.prototype.drawImage = function (image, ...args) {
      if (this.canvas.dataset.qa === 'weather-effect-canvas' && image instanceof OffscreenCanvas &&
          args.length === 4 && args[2] > args[3] * 1.2 && this.globalAlpha > 0.025) {
        window.__qaWeatherCloudDraw?.push({ x: args[0], y: args[1], width: args[2], height: args[3] })
      }
      return nativeDrawImage.call(this, image, ...args)
    }
    if (window.AudioContext) {
      const NativeAudioContext = window.AudioContext
      window.__qaWeatherAudioContexts = []
      window.AudioContext = class extends NativeAudioContext {
        constructor(...args) {
          super(...args)
          window.__qaWeatherAudioContexts.push(this)
        }
      }
    }
  }, qaWithoutCity ? null : qaLocation)
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin === 'https://api.open-meteo.com' && url.pathname === '/v1/forecast') {
      return route.fulfill({ json: forecastFixture(), headers: { 'access-control-allow-origin': origin } })
    }
    if (url.origin === 'https://air-quality-api.open-meteo.com') {
      return route.fulfill({
        json: {
          timezone: 'UTC',
          current: {
            time: new Date().toISOString().slice(0, 16), us_aqi: 26, european_aqi: 21,
            pm2_5: 5, pm10: 10, ozone: 47, nitrogen_dioxide: 5, sulphur_dioxide: 2,
            carbon_monoxide: 100,
          },
        },
      })
    }
    // Never forward API calls, geolocation requests, or any third-party lookup.
    return url.origin === origin && !url.pathname.startsWith('/api/') ? route.continue() : route.abort()
  })
  const page = await context.newPage()
  const pageErrors = []
  const artworkRequests = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (/weather-assets|\.(?:avif|webp|mp4|webm|gif)$/i.test(url.pathname) ||
        (request.resourceType() === 'image' && url.origin !== origin)) {
      artworkRequests.push(url.pathname)
    }
  })
  return { context, page, pageErrors, artworkRequests }
}

async function openWeather(page, origin, suffix = '') {
  await page.goto(origin + '/weather' + suffix)
  await page.getByRole('heading', { level: 1 }).waitFor()
  await page.locator('.weather-hero').waitFor({ timeout: 8_000 }).catch(async (error) => {
    throw new Error('Synthetic forecast did not render: ' + (await page.locator('main').innerText()).slice(0, 700), { cause: error })
  })
  assert.ok((await page.locator('.weather-hero').innerText()).includes('Weather Effects QA'))
}

async function run(browser, origin) {
  for (const width of [320, 390, 768, 1440]) {
    const { context, page, pageErrors, artworkRequests } = await prepareContext(browser, origin, {
      viewport: { width, height: width >= 768 ? 1000 : 844 },
    })
    try {
      await openWeather(page, origin)
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, width + 'px weather overflow')
      if (process.env.QA_FIXTURE_ONLY !== '1') {
        await assertCanvas(page)
        await assertProceduralOnly(page, artworkRequests)
      }
      const cities = page.locator('.weather-hero a[href="/weather/cities"]')
      await cities.click()
      await page.waitForURL(origin + '/weather/cities')
      assert.deepEqual(pageErrors, [])
    } finally {
      await context.close()
    }
  }
}

const expectedScenarios = [
  'clear', 'clear-night', 'partly-cloudy', 'overcast', 'fog', 'rain', 'thunderstorm',
  'snow', 'sleet', 'wind', 'dust', 'hail',
]

const namedPresets = [
  'few-clouds', 'cloudy', 'rain-light', 'rain-moderate', 'rain-heavy', 'rain-torrential',
  'snow-light', 'snow-heavy', 'blizzard',
]

const control = (page, name) => page.locator('[data-qa="weather-effect-' + name + '"]')
const inspect = (page) => page.evaluate(() => window.__lifeBoardWeatherEffectsQA.inspect())
const advance = (page, seconds) => page.evaluate((dt) =>
  window.__lifeBoardWeatherEffectsQA.advance(dt), seconds,
)
const waitRuntime = (page, mode = 'preview') => page.waitForFunction((expectedMode) => {
  const api = window.__lifeBoardWeatherEffectsQA
  return typeof api?.inspect === 'function' && api.inspect().mode === expectedMode
}, mode, { timeout: 10_000 })

async function assertCanvas(page) {
  const canvas = control(page, 'canvas')
  assert.equal(await canvas.count(), 1, 'one weather effects canvas')
  assert.equal(await canvas.evaluate((element) => getComputedStyle(element).pointerEvents), 'none')
  assert.equal(await canvas.getAttribute('aria-hidden'), 'true')
}

async function verifyEffects(browser, origin) {
  const { context, page, pageErrors, artworkRequests } = await prepareContext(browser, origin)
  try {
    await openWeather(page, origin, '?weatherEffectsQA=1')
    await waitRuntime(page, 'forecast')
    const mode = control(page, 'mode')
    const scenario = control(page, 'scenario')
    const intensity = control(page, 'intensity')
    const quality = control(page, 'quality')
    const sound = control(page, 'sound')
    const reset = control(page, 'reset')
    const drain = control(page, 'drain')
    const audioStates = () => page.evaluate(() => window.__qaWeatherAudioContexts.map((context) => context.state))
    assert.equal(await mode.inputValue(), 'forecast')
    assert.equal(await sound.isChecked(), false)
    assert.deepEqual(await audioStates(), [])
    await mode.focus()
    await page.keyboard.press('End')
    await waitRuntime(page)
    assert.equal(await mode.inputValue(), 'preview')
    const options = await scenario.locator('option').evaluateAll((entries) => entries.map((option) => option.value))
    assert.ok([...expectedScenarios, ...namedPresets].every((value) => options.includes(value)), JSON.stringify(options))
    await quality.selectOption('high')
    await intensity.focus()
    await page.keyboard.press('End')
    assert.equal(await intensity.inputValue(), '100')
    assert.equal(await drain.isEnabled(), false, 'cannot drain an empty preview')
    await assertCanvas(page)

    // Verify each native option produces the matching non-production preview state.
    await page.evaluate(() => window.__lifeBoardWeatherEffectsQA.pause(true))
    await verifyProceduralAppearance(page, scenario)
    await verifyNamedPresets(page, scenario)
    for (const scene of expectedScenarios) {
      await scenario.selectOption(scene)
      assert.equal(await scenario.inputValue(), scene)
      const preview = await advance(page, 3.5)
      verifyScenario(preview, scene)
    }

    await scenario.selectOption('rain')
    await reset.click()
    await page.evaluate(() => window.__lifeBoardWeatherEffectsQA.pause(false))
    const beforeRain = await inspect(page)
    await page.waitForFunction((frames) => window.__lifeBoardWeatherEffectsQA.inspect().frames >= frames + 8, beforeRain.frames)
    const humanTime = await inspect(page)
    assert.ok(previewState(humanTime).waterLevel < humanTime.height * 0.2, 'human-time rain should not instantaneously flood the scene')
    assert.equal(await sound.isChecked(), false)
    assert.deepEqual(await audioStates(), [])
    await page.evaluate(() => window.__lifeBoardWeatherEffectsQA.pause(true))
    await verifyPhysicsAndGeometry(page, { scenario, reset, drain })

    await scenario.selectOption('thunderstorm')
    await reset.click()
    await page.evaluate(() => window.__lifeBoardWeatherEffectsQA.pause(false))
    await sound.focus()
    await page.keyboard.press('Space')
    assert.equal(await sound.isChecked(), true)
    await page.waitForFunction(() => window.__qaWeatherAudioContexts.length === 1 &&
      window.__qaWeatherAudioContexts[0].state === 'running')
    const thunder = previewState(await advance(page, 15))
    assert.ok(thunder.lightningCount > 0)
    await emulateVisibility(page, true)
    await page.waitForFunction(() => !window.__lifeBoardWeatherEffectsQA.inspect().running &&
      window.__qaWeatherAudioContexts[0].state === 'suspended')
    const paused = await inspect(page)
    await page.waitForTimeout(160)
    assert.equal((await inspect(page)).frames, paused.frames, 'hidden document does not animate')
    await emulateVisibility(page, false)
    await page.waitForFunction((frames) => window.__lifeBoardWeatherEffectsQA.inspect().frames > frames &&
      window.__qaWeatherAudioContexts[0].state === 'running', paused.frames)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.waitForFunction(() => window.__lifeBoardWeatherEffectsQA.inspect().reducedMotion &&
      window.__qaWeatherAudioContexts[0].state === 'suspended')
    const reduced = previewState(await advance(page, 12))
    assert.equal(reduced.thunderFlash, 0, 'reduced motion never flashes')
    await sound.uncheck()
    assert.equal(await sound.isEnabled(), false, 'reduced motion cannot re-enable sound')
    await assertProceduralOnly(page, artworkRequests)
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.waitForFunction(() => !window.__lifeBoardWeatherEffectsQA.inspect().reducedMotion &&
      window.__qaWeatherAudioContexts[0].state === 'suspended')
    await assertCanvas(page)
    await quality.selectOption('off')
    await control(page, 'canvas').waitFor({ state: 'hidden' })
    assert.equal((await inspect(page)).running, false)
    assert.equal(await sound.isEnabled(), false)
    await assertProceduralOnly(page, artworkRequests)
    await quality.selectOption('high')
    const framePaints = await page.evaluate(() => window.__qaWeatherRaf)
    assert.ok(framePaints.framePaints >= 10)
    assert.equal(framePaints.duplicateFramePaints, 0, 'exactly one canvas paint per actual animation timestamp')
    await assertProceduralOnly(page, artworkRequests)
    await page.locator('.weather-hero a[href="/weather/cities"]').click()
    await page.waitForURL(origin + '/weather/cities')
    assert.equal(await control(page, 'canvas').count(), 0)
    assert.equal(await page.evaluate(() => '__lifeBoardWeatherEffectsQA' in window), false)
    assert.deepEqual(pageErrors, [])
  } finally {
    await context.close()
  }
}

async function verifyIsolatedNamedPresets(browser, origin) {
  const { context, page, pageErrors } = await prepareContext(browser, origin)
  try {
    await openWeather(page, origin, '?weatherEffectsQA=1')
    await waitRuntime(page, 'forecast')
    await control(page, 'mode').selectOption('preview')
    await waitRuntime(page)
    await control(page, 'intensity').focus()
    await page.keyboard.press('End')
    await page.evaluate(() => window.__lifeBoardWeatherEffectsQA.pause(true))
    await verifyNamedPresets(page, control(page, 'scenario'))
    assert.deepEqual(pageErrors, [])
  } finally {
    await context.close()
  }
}

async function verifyNamedPresets(page, scenario) {
  const presets = {}
  for (const id of namedPresets) {
    await scenario.selectOption(id)
    presets[id] = previewState(await advance(page, 0)).appearance
  }
  const rainRates = ['rain-light', 'rain-moderate', 'rain-heavy', 'rain-torrential']
    .map((id) => presets[id].rainRate)
  assert.ok(rainRates.every((value, i) => i === 0 || value > rainRates[i - 1]), JSON.stringify(rainRates))
  assert.ok(presets['few-clouds'].cloudCover < presets.cloudy.cloudCover)
  assert.ok(presets['snow-light'].snowRate < presets['snow-heavy'].snowRate)
  assert.ok(presets.blizzard.windSpeed > presets['snow-heavy'].windSpeed)
  console.log('Named weather presets passed: ' + JSON.stringify({ rainRates, windBlizzard: presets.blizzard.windSpeed }))
}

function previewState(snapshot) {
  assert.equal(snapshot?.mode, 'preview', 'preview simulation state is missing')
  return snapshot
}

function verifyScenario(snapshot, scenario) {
  const state = previewState(snapshot)
  assert.equal(state.type, scenario === 'clear-night' ? 'clear' : scenario)
  if (scenario === 'clear-night') assert.equal(state.appearance.isNight, true)
  const particleCounts = state.particles
  const kind = { rain: 'rain', thunderstorm: 'rain', snow: 'snow', sleet: 'sleet', wind: 'wind', dust: 'dust', hail: 'hail' }[scenario]
  if (kind) assert.ok(particleCounts[kind] > 0, scenario + ': expected ' + kind + ' particles')
  if (scenario === 'fog') assert.ok(state.fog > 0.1)
}

async function verifyPhysicsAndGeometry(page, { scenario, reset, drain }) {
  let snap
  for (let i = 0; i < 8; i += 1) {
    snap = await advance(page, 60)
    console.log('Flood progression: ' + JSON.stringify({ elapsed: snap.elapsedSeconds, water: snap.waterLevel, height: snap.height, cards: snap.cardCount, rain: snap.particles?.rain }))
    if (previewState(snap).waterLevel >= snap.height * 0.97) break
  }
  const flooded = previewState(snap)
  if (flooded.waterLevel < snap.height * 0.97) console.warn('Flooding collider geometry: ' + JSON.stringify(snap.cards))
  assert.ok(flooded.waterLevel >= snap.height * 0.97 && flooded.waterLevel <= snap.height, JSON.stringify({ height: snap.height, flooded: flooded.waterLevel }))
  await page.screenshot({ path: path.join(evidence, 'desktop-rain-flood.png'), animations: 'disabled' })
  await drain.click()
  assert.equal(previewState(await inspect(page)).draining, true)
  const draining = previewState(await advance(page, 2))
  assert.ok(draining.draining && draining.waterLevel < flooded.waterLevel, 'drain wins against ongoing rain without prematurely ending')
  assert.ok(draining.drainY >= snap.height * 0.9 && draining.drainY <= snap.height, 'toilet drain whirlpool is anchored near the stage bottom')
  await page.screenshot({ path: path.join(evidence, 'desktop-rain-draining.png'), animations: 'disabled' })
  let drained = draining
  for (let i = 0; i < 8 && drained.draining; i += 1) drained = previewState(await advance(page, 2))
  assert.equal(drained.draining, false)
  assert.ok(drained.waterLevel < flooded.waterLevel / 10, 'drain empties the accumulated water')
  const dissipated = previewState(await advance(page, 1.2))
  assert.ok(dissipated.drainStrength < 0.03, 'no visible drain orphan after completion')

  await scenario.selectOption('rain')
  await reset.click()
  const growing = previewState(await advance(page, 16))
  assert.ok(growing.waterLevel > 5, 'rain has visibly accumulated')
  await scenario.selectOption('clear')
  const retained = previewState(await advance(page, 3))
  assert.ok(retained.waterLevel > 0 && retained.waterLevel > growing.waterLevel * 0.70)
  await reset.click()
  const resetState = previewState(await inspect(page))
  assert.equal(resetState.waterLevel, 0)
  assert.equal(resetState.snowLevel, 0)
  assert.equal(resetState.dustLevel, 0)
  assert.equal(resetState.draining, false)

  // Read both measured collider rects and DOM geometry after scrolling/resizing.
  await scenario.selectOption('rain')
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForFunction(() => window.scrollY === 0)
  const initial = await advance(page, 5)
  await assertGeometry(page, initial)
  assert.ok(initial.beads.some((bead) => bead.cardId === 'hero'), 'hero roof intercepts real falling rain')
  await page.setViewportSize({ width: 768, height: 900 })
  await page.locator('[data-weather-collider="advice"]').scrollIntoViewIfNeeded()
  const moved = await advance(page, 6)
  assert.ok(moved.width < initial.width && moved.geometryMeasures > initial.geometryMeasures)
  assert.ok(await page.evaluate(() => window.scrollY > 0))
  await assertGeometry(page, moved)
  const validCards = new Set(moved.cards.map((card) => card.id))
  assert.ok(moved.beads.some((bead) => validCards.has(bead.cardId)), 'rain reaches a newly visible roof after scroll and resize')
  assert.ok(moved.beads.every((bead) => bead.cardId === null || validCards.has(bead.cardId)), 'no stale rain deposits on departed cards')
  await page.setViewportSize({ width: 1440, height: 1000 })
  await scenario.scrollIntoViewIfNeeded()
}

async function assertGeometry(page, snapshot) {
  const measurement = await page.evaluate(() => {
    const canvas = document.querySelector('[data-qa="weather-effect-canvas"]')
    const rect = canvas.getBoundingClientRect()
    const cards = Object.fromEntries([...document.querySelectorAll('[data-weather-collider]')].map((element) => {
      const card = element.getBoundingClientRect()
      return [element.dataset.weatherCollider, { x: card.x, y: card.y, width: card.width, height: card.height }]
    }))
    return { canvas: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }, cards }
  })
  const colliders = previewState(snapshot).cards
  assert.ok(colliders.length > 0, 'visible DOM cards provide collision geometry')
  const keys = new Set()
  for (const card of colliders) {
    assert.equal(keys.has(card.id), false, 'collider IDs are unique')
    keys.add(card.id)
    const dom = measurement.cards[card.id]
    assert.ok(dom, 'tracked roof belongs to a genuine DOM card')
    assert.ok(card.y + card.height > 0 && card.y < snapshot.height && card.x >= -1 && card.x + card.width <= snapshot.width + 1)
    assert.ok(Math.abs((dom.y - measurement.canvas.y) - card.y) <= 2, JSON.stringify({ card, dom, canvas: measurement.canvas }))
  }
}

async function assertProceduralOnly(page, artworkRequests) {
  const artifacts = await page.locator('[data-weather-effects-region]').evaluate((region) => {
    const media = [...region.querySelectorAll('img, picture, video, image, source, object, embed')]
      .filter((element) => element.closest('.weather-hero') || element.closest('.weather-effects-controls'))
      .map((element) => element.tagName)
    const backgrounds = [...region.querySelectorAll('.weather-hero, .weather-hero *, .weather-effects-controls, .weather-effects-controls *')]
      .flatMap((element) => ['', '::before', '::after'].map((pseudo) => getComputedStyle(element, pseudo || null).backgroundImage))
      .filter((value) => value.includes('url('))
    return { media, backgrounds }
  })
  assert.deepEqual(artifacts, { media: [], backgrounds: [] }, 'weather sky must not be DOM/CSS artwork')
  assert.deepEqual(artworkRequests, [], 'weather workspace must not request static artwork')
}

async function actualCanvasPixels(page) {
  return control(page, 'canvas').evaluate((canvas) => {
    // Downsample the current backing bitmap, including its transparency, so the
    // assertions distinguish a renderer change from a settings-only change.
    const hero = document.querySelector('.weather-hero').getBoundingClientRect()
    const bounds = canvas.getBoundingClientRect()
    const ratioX = canvas.width / bounds.width
    const ratioY = canvas.height / bounds.height
    const left = Math.max(0, hero.left - bounds.left)
    const top = Math.max(0, hero.top - bounds.top)
    const width = Math.min(bounds.right, hero.right) - Math.max(bounds.left, hero.left)
    const height = Math.min(bounds.bottom, hero.bottom) - Math.max(bounds.top, hero.top)
    if (width < 200 || height < 100) throw new Error('Weather hero is not visible enough for pixel sampling')
    const thumb = new OffscreenCanvas(48, 24)
    const context = thumb.getContext('2d')
    context.drawImage(canvas, left * ratioX, top * ratioY, width * ratioX, height * ratioY, 0, 0, 48, 24)
    return [...context.getImageData(0, 0, 48, 24).data]
  })
}

async function cloudGeometryCoverage(page) {
  return control(page, 'canvas').evaluate((canvas) => {
    const hero = document.querySelector('.weather-hero').getBoundingClientRect()
    const box = canvas.getBoundingClientRect()
    const clouds = window.__qaWeatherCloudDraw ?? []
    let occupied = 0
    for (let row = 0; row < 18; row += 1) {
      const y = (row + 0.5) * hero.height / 18 + hero.top - box.top
      for (let col = 0; col < 36; col += 1) {
        const x = (col + 0.5) * hero.width / 36 + hero.left - box.left
        if (clouds.some((cloud) =>
          x > cloud.x && x < cloud.x + cloud.width && y > cloud.y && y < cloud.y + cloud.height,
        )) occupied++
      }
    }
    return { draws: clouds.length, occupied: occupied / (18 * 36) }
  })
}

function pixelDifference(before, after) {
  let changedPixels = 0
  for (let i = 0; i < before.length; i += 4) {
    if (Math.max(...before.slice(i, i + 4).map((channel, offset) => Math.abs(channel - after[i + offset]))) > 12) changedPixels++
  }
  return changedPixels / (before.length / 4)
}

async function verifyProceduralAppearance(page, scenario) {
  // Compare the target appearance without sampling an in-flight crossfade. The
  // reduced-motion path still renders every cloud's procedural geometry.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.waitForFunction(() => window.__lifeBoardWeatherEffectsQA.inspect().reducedMotion)
  await scenario.selectOption('clear')
  const advanced = control(page, 'advanced')
  await advanced.locator('summary').click()
  const scalarNames = [
    'cloudCover', 'cloudDensity', 'rainRate', 'snowRate', 'hailRate', 'windSpeed', 'windDirection',
    'fogDensity', 'dustRate', 'thunderProbability', 'visibility', 'temperature',
  ]
  for (const name of scalarNames) assert.equal(await control(page, 'advanced-' + name).getAttribute('type'), 'range')
  const cover = control(page, 'advanced-cloudCover')
  const night = control(page, 'advanced-isNight')
  await cover.focus()
  await page.keyboard.press('Home')
  await page.locator('.weather-hero').scrollIntoViewIfNeeded()
  await advance(page, 5)
  const weak = await actualCanvasPixels(page)
  const weakCoverage = await cloudGeometryCoverage(page)
  await page.keyboard.press('End')
  await advance(page, 5)
  const strong = await actualCanvasPixels(page)
  const strongCoverage = await cloudGeometryCoverage(page)
  assert.ok(pixelDifference(weak, strong) > 0.15, 'high cover noticeably changes the real rendered cloud bitmap')
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowRight')
  const step = Number(await cover.getAttribute('step')) || 1
  const max = Number(await cover.getAttribute('max'))
  for (let i = 1; i < Math.floor(max / step / 2); i += 1) await page.keyboard.press('ArrowRight')
  await advance(page, 5)
  const medium = await actualCanvasPixels(page)
  const mediumCoverage = await cloudGeometryCoverage(page)
  assert.ok(weakCoverage.draws < mediumCoverage.draws && mediumCoverage.draws < strongCoverage.draws &&
    weakCoverage.occupied < mediumCoverage.occupied && mediumCoverage.occupied < strongCoverage.occupied,
  JSON.stringify({ weakCoverage, mediumCoverage, strongCoverage }))
  console.log('Procedural cloud geometry ' + JSON.stringify({ weakCoverage, mediumCoverage, strongCoverage }))
  assert.ok(pixelDifference(weak, medium) > 0.04 && pixelDifference(medium, strong) > 0.04, 'medium cover differs from both rendered extremes')
  await page.keyboard.press('Home')
  await advance(page, 5)
  const day = await actualCanvasPixels(page)
  await night.check()
  await page.locator('.weather-hero').scrollIntoViewIfNeeded()
  await advance(page, 5)
  assert.ok(pixelDifference(day, await actualCanvasPixels(page)) > 0.15, 'clear night must draw a visibly different sky')
  await advanced.locator('summary').click()
  await page.locator('.weather-hero').scrollIntoViewIfNeeded()
  await advance(page, 0)
  await page.screenshot({ path: path.join(evidence, 'desktop-procedural-clear-night.png'), animations: 'disabled' })
  await scenario.selectOption('partly-cloudy')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.waitForFunction(() => !window.__lifeBoardWeatherEffectsQA.inspect().reducedMotion)
}

async function verifyEmptyCity(browser, origin) {
  const { context, page, pageErrors, artworkRequests } = await prepareContext(browser, origin, {
    qaWithoutCity: true,
    viewport: { width: 390, height: 844 },
  })
  try {
    await page.goto(origin + '/weather?weatherEffectsQA=1')
    await page.getByRole('heading', { level: 1 }).waitFor()
    assert.equal(await page.locator('.weather-hero').count(), 0)
    await waitRuntime(page, 'forecast')
    await control(page, 'mode').selectOption('preview')
    await waitRuntime(page)
    await control(page, 'scenario').selectOption('clear-night')
    const setup = page.locator('[data-weather-collider="city-setup"]')
    await setup.scrollIntoViewIfNeeded()
    const scene = await advance(page, 4)
    assert.equal(scene.appearance.isNight, true)
    assert.ok(scene.cards.some((card) => card.id === 'city-setup'), 'empty setup is a measured visible sky card')
    const paintsSky = await control(page, 'canvas').evaluate((canvas) => {
      const setup = document.querySelector('[data-weather-collider="city-setup"]').getBoundingClientRect()
      const stage = canvas.getBoundingClientRect()
      const x = (Math.max(stage.left, setup.left) + Math.min(stage.right, setup.right)) * 0.5 - stage.left
      const y = (Math.max(stage.top, setup.top) + Math.min(stage.bottom, setup.bottom)) * 0.5 - stage.top
      const pixels = canvas.getContext('2d').getImageData(Math.floor(x * canvas.width / stage.width), Math.floor(y * canvas.height / stage.height), 1, 1).data
      return pixels[3] > 0
    })
    assert.ok(paintsSky, 'preview generates a sky even when no city or forecast is set')
    await assertProceduralOnly(page, artworkRequests)
    await page.screenshot({ path: path.join(evidence, 'mobile-preview-no-city.png'), animations: 'disabled' })
    assert.deepEqual(pageErrors, [])
  } finally {
    await context.close()
  }
}

async function verifyIsolatedLiveOverride(browser, origin) {
  const { context, page, pageErrors } = await prepareContext(browser, origin)
  try {
    await openWeather(page, origin, '?weatherEffectsQA=1')
    await waitRuntime(page, 'forecast')
    await control(page, 'mode').selectOption('preview')
    await waitRuntime(page)
    await verifyAdvancedRainAtZero(page, {
      scenario: control(page, 'scenario'), intensity: control(page, 'intensity'), reset: control(page, 'reset'),
    })
    assert.deepEqual(pageErrors, [])
  } finally {
    await context.close()
  }
}

async function verifyAdvancedRainAtZero(page, { scenario, intensity, reset }) {
  await scenario.selectOption('clear')
  await reset.click()
  await intensity.focus()
  await page.keyboard.press('Home')
  assert.equal(await intensity.inputValue(), '0')
  const advanced = control(page, 'advanced')
  await advanced.locator('summary').click()
  for (const name of ['cloudCover', 'cloudDensity', 'windSpeed']) {
    await control(page, 'advanced-' + name).focus()
    await page.keyboard.press('Home')
  }
  await control(page, 'advanced-rainRate').focus()
  const before = await inspect(page)
  assert.equal(before.appearance.rainRate, 0)
  await page.keyboard.press('End')
  await page.waitForFunction(({ frames, elapsedSeconds }) => {
    const current = window.__lifeBoardWeatherEffectsQA.inspect()
    return current.frames > frames + 8 && current.elapsedSeconds > elapsedSeconds + 0.5 &&
      current.particles.rain > 0
  }, before, { timeout: 7_000 }).catch(async (error) => {
    throw new Error('Live rain override failed: ' + JSON.stringify({ before, after: await inspect(page) }), { cause: error })
  })
  const after = await inspect(page)
  assert.equal(await intensity.inputValue(), '0')
  assert.ok(after.appearance.rainRate > 0 && after.waterLevel < after.height * 0.25, 'override must not cause an instant flood')
  await advanced.locator('summary').click()
}

async function emulateVisibility(page, hidden) {
  await page.evaluate((nextHidden) => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: nextHidden })
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: nextHidden ? 'hidden' : 'visible' })
    document.dispatchEvent(new Event('visibilitychange'))
  }, hidden)
}

await mkdir(evidence, { recursive: true })
const server = suppliedUrl ? null : await preview({
  root,
  build: { outDir: path.resolve(root, process.env.QA_DIST ?? 'dist') },
  preview: { host: '127.0.0.1', port: 0 },
})
let browser
try {
  const origin = suppliedUrl?.origin ?? 'http://127.0.0.1:' + server.httpServer.address().port
  browser = await chromium.launch({
    ...(process.env.LIFEBOARD_QA_CHANNEL || process.platform === 'win32'
      ? { channel: process.env.LIFEBOARD_QA_CHANNEL || 'msedge' } : {}),
    headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=user-gesture-required'],
  })
  if (process.env.QA_PRESETS_ONLY === '1') {
    await verifyIsolatedNamedPresets(browser, origin)
  } else {
    await run(browser, origin)
  }
  if (process.env.QA_PRESETS_ONLY !== '1' && process.env.QA_FIXTURE_ONLY !== '1') {
    await verifyIsolatedLiveOverride(browser, origin)
    await verifyEffects(browser, origin)
    await verifyEmptyCity(browser, origin)
  }
  console.log(process.env.QA_PRESETS_ONLY === '1' ? 'Named presets browser QA passed.'
    : process.env.QA_FIXTURE_ONLY === '1' ? 'Synthetic baseline fixture smoke passed: 4 widths.'
      : 'Weather effects browser QA passed.')
} finally {
  await browser?.close()
  if (server) await new Promise((resolve, reject) => server.httpServer.close((error) => error ? reject(error) : resolve()))
}
