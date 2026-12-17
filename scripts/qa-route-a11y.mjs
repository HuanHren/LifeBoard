import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import net from 'node:net'
import path from 'node:path'
import process from 'node:process'

const require = createRequire(import.meta.url)
const ARGS = new Set(process.argv.slice(2))
const JSON_OUTPUT = ARGS.has('--json')
const CI_OUTPUT = ARGS.has('--ci') || JSON_OUTPUT || process.env.CI === 'true'
const OUTPUT_PATH = parseOutputPath(process.argv.slice(2))
const ROUTES = [
  { name: 'Landing', path: '/' },
  { name: 'Home', path: '/app' },
  { name: 'Calendar', path: '/calendar' },
  { name: 'Weather', path: '/weather' },
  { name: 'WeatherCities', path: '/weather/cities' },
  { name: 'WeatherLongRange', path: '/weather/15-day' },
  { name: 'WeatherLongRangeNoLocation', path: '/weather/15-day' },
  { name: 'Todos', path: '/todos' },
  { name: 'Tools', path: '/tools' },
  { name: 'Bookmarks', path: '/bookmarks' },
  { name: 'Settings', path: '/settings' },
  { name: 'SettingsDataSources', path: '/settings/data-sources' },
  { name: 'NotFound', path: '/missing-route-stage-18' },
]
const VIEWPORTS = [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop', width: 1440, height: 900 },
]
const WEATHER_OVERFLOW_VIEWPORTS = [
  { name: 'weather-wide', width: 1600, height: 900 },
  { name: 'weather-full', width: 1920, height: 1080 },
]
const PORT = Number(process.env.QA_PREVIEW_PORT || 4173)
const HOST = process.env.QA_PREVIEW_HOST || '127.0.0.1'
const EXTERNAL_BASE_URL = process.env.QA_BASE_URL
const OVERFLOW_TOLERANCE = 1
const COLOR_SCHEME = process.env.QA_COLOR_SCHEME || 'light'
const FORCED_COLORS = process.env.QA_FORCED_COLORS || 'none'
const REDUCED_MOTION = process.env.QA_REDUCED_MOTION || 'reduce'

let previewProcess = null

function parseOutputPath(args) {
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    if (arg === '--output') return args[index + 1] || null
    if (arg.startsWith('--output=')) return arg.slice('--output='.length) || null
  }

  return null
}

function writeInfo(message) {
  if (!JSON_OUTPUT) console.log(message)
}

function writeError(message) {
  if (!JSON_OUTPUT) console.error(message)
}

function loadPlaywright() {
  const candidates = []

  if (process.env.PLAYWRIGHT_NODE_PATH) {
    candidates.push(path.join(process.env.PLAYWRIGHT_NODE_PATH, 'playwright'))
  }

  try {
    return require('playwright')
  } catch {
    // Continue with explicit override probing for unusual local runtimes.
  }

  for (const candidate of candidates) {
    try {
      return require(candidate)
    } catch {
      // Try the next known local runtime.
    }
  }

  throw new Error(
    'Playwright is not available. Run npm install, then run npx playwright install chromium if the browser binary is missing.',
  )
}

function isPortAvailable(port) {
  return new Promise((resolve) => {
    const server = net.createServer()
    server.once('error', () => resolve(false))
    server.once('listening', () => {
      server.close(() => resolve(true))
    })
    server.listen(port, HOST)
  })
}

async function findPort(startPort) {
  for (let port = startPort; port < startPort + 30; port += 1) {
    if (await isPortAvailable(port)) return port
  }

  throw new Error(`No free preview port found from ${startPort} to ${startPort + 29}.`)
}

async function waitForPreview(baseUrl) {
  const started = Date.now()
  let lastError = null

  while (Date.now() - started < 30_000) {
    try {
      const response = await fetch(baseUrl, { method: 'GET' })
      if (response.ok) return
      lastError = new Error(`Preview responded with ${response.status}.`)
    } catch (error) {
      lastError = error
    }

    await new Promise((resolve) => setTimeout(resolve, 300))
  }

  throw new Error(`Preview did not become ready at ${baseUrl}: ${lastError?.message ?? 'timeout'}`)
}

async function startPreview() {
  if (EXTERNAL_BASE_URL) {
    const baseUrl = EXTERNAL_BASE_URL.replace(/\/$/, '')
    await waitForPreview(baseUrl)
    return { baseUrl, owned: false }
  }

  const port = await findPort(PORT)
  const previewCommand = process.execPath
  const viteCli = path.join(path.dirname(require.resolve('vite/package.json')), 'bin', 'vite.js')
  const previewArgs = [viteCli, 'preview', '--host', HOST, '--port', String(port)]
  previewProcess = spawn(
    previewCommand,
    previewArgs,
    {
      cwd: process.cwd(),
      env: { ...process.env, BROWSER: 'none' },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
      windowsHide: true,
    },
  )

  let previewOutput = ''
  previewProcess.stdout.on('data', (chunk) => {
    previewOutput += chunk.toString()
  })
  previewProcess.stderr.on('data', (chunk) => {
    previewOutput += chunk.toString()
  })

  previewProcess.once('exit', (code) => {
    if (code !== null && code !== 0 && previewProcess) {
      writeError(`[qa:a11y:routes] preview exited early with code ${code}`)
      if (previewOutput.trim()) writeError(previewOutput.trim())
    }
  })

  const baseUrl = `http://${HOST}:${port}`
  await waitForPreview(baseUrl)
  return { baseUrl, owned: true }
}

function stopPreview() {
  if (!previewProcess?.pid) return

  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(previewProcess.pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    })
  } else {
    try {
      process.kill(-previewProcess.pid, 'SIGTERM')
    } catch {
      previewProcess.kill('SIGTERM')
    }
  }

  previewProcess = null
}

function addFailure(failures, route, viewport, check, reason, selector = undefined) {
  const failure = {
    route: route.name,
    path: route.path,
    viewport: viewport.name,
    check,
    reason,
  }

  if (selector) failure.selector = selector
  failures.push(failure)
}

function writeSummaryFile(summary, outputPath) {
  if (!outputPath) return

  const resolvedPath = path.resolve(process.cwd(), outputPath)
  fs.mkdirSync(path.dirname(resolvedPath), { recursive: true })
  fs.writeFileSync(resolvedPath, `${JSON.stringify(summary, null, 2)}\n`, 'utf8')
  writeInfo(`Wrote QA summary: ${outputPath}`)
}

function createDomAudit() {
  return () => {
    function text(element) {
      return (element.innerText || element.textContent || '').replace(/\s+/g, ' ').trim()
    }

    function visible(element) {
      const style = getComputedStyle(element)
      const rect = element.getBoundingClientRect()
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0
    }

    function accessibleName(element) {
      const id = element.getAttribute('id')
      const labelledBy = element.getAttribute('aria-labelledby')
      const labelledByText = labelledBy
        ? labelledBy
          .split(/\s+/)
          .map((part) => document.getElementById(part)?.textContent || '')
          .join(' ')
          .trim()
        : ''
      const explicitLabel = id
        ? Array.from(document.querySelectorAll(`label[for="${CSS.escape(id)}"]`))
          .map(text)
          .join(' ')
          .trim()
        : ''
      const wrappingLabel = element.closest('label') ? text(element.closest('label')) : ''

      return [
        element.getAttribute('aria-label'),
        labelledByText,
        explicitLabel,
        wrappingLabel,
        element.getAttribute('title'),
        text(element),
      ]
        .filter(Boolean)
        .join(' ')
        .trim()
    }

    const headings = Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6'))
      .filter(visible)
      .map((element) => ({
        level: Number(element.tagName.slice(1)),
        text: text(element),
      }))
    const headingJumps = []

    for (let index = 1; index < headings.length; index += 1) {
      if (headings[index].level > headings[index - 1].level + 1) {
        headingJumps.push(`${headings[index - 1].level}->${headings[index].level}: ${headings[index].text}`)
      }
    }

    const focusables = Array.from(
      document.querySelectorAll('a[href],button,input,textarea,select,[tabindex]:not([tabindex="-1"])'),
    )
      .filter(visible)
      .filter((element) => !element.disabled && element.getAttribute('aria-hidden') !== 'true')
    const unnamedFocusables = focusables
      .filter((element) => !accessibleName(element))
      .map((element) => element.tagName.toLowerCase())
    const formControls = Array.from(document.querySelectorAll('input:not([type="hidden"]),textarea,select'))
      .filter(visible)
      .filter((element) => !element.disabled)
    const unlabeledControls = formControls
      .filter((element) => !accessibleName(element))
      .map((element) => `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ''}`)
    const invalidWithoutDescription = formControls
      .filter((element) => element.getAttribute('aria-invalid') === 'true' && !element.getAttribute('aria-describedby'))
      .map((element) => element.id || element.name || element.tagName.toLowerCase())
    const tablists = Array.from(document.querySelectorAll('[role="tablist"]'))
      .filter(visible)
      .map((list) => {
        const tabs = Array.from(list.querySelectorAll('[role="tab"]')).filter(visible)
        return {
          label: accessibleName(list),
          tabs: tabs.length,
          selected: tabs.filter((tab) => tab.getAttribute('aria-selected') === 'true').length,
          tabbable: tabs.filter((tab) => tab.tabIndex === 0).length,
        }
      })
    const dialogs = Array.from(document.querySelectorAll('dialog,[role="dialog"]'))
      .filter(visible)
      .map((dialog) => ({
        tag: dialog.tagName.toLowerCase(),
        name: accessibleName(dialog),
        modal: dialog.getAttribute('aria-modal'),
      }))
    const h1s = headings.filter((heading) => heading.level === 1)
    const skipLink = document.querySelector('a.skip-link[href="#main-content"]')
    const main = document.querySelector('main')

    return {
      bodyTextLength: document.body.innerText.trim().length,
      mainCount: document.querySelectorAll('main').length,
      mainId: main?.id || '',
      mainTabIndex: main?.getAttribute('tabindex') || '',
      h1Count: h1s.length,
      h1Text: h1s[0]?.text || '',
      headingJumps,
      skipLinkExists: Boolean(skipLink),
      skipTargetExists: Boolean(document.getElementById('main-content')),
      overflowX:
        document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 ||
        document.body.scrollWidth > document.documentElement.clientWidth + 1,
      scrollWidth: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
      clientWidth: document.documentElement.clientWidth,
      visibleCurrentPageCount: Array.from(document.querySelectorAll('[aria-current="page"]')).filter(visible).length,
      unnamedFocusables,
      unlabeledControls,
      invalidWithoutDescription,
      tablists,
      dialogs,
      liveRegions: Array.from(document.querySelectorAll('[role="status"],[role="alert"],[aria-live]')).length,
    }
  }
}

function openMeteoFixture() {
  const today = Date.parse(new Date().toISOString().slice(0, 10) + 'T00:00:00Z')
  const hours = Array.from({ length: 48 }, (_, index) =>
    new Date(today + index * 3_600_000).toISOString().slice(0, 16))
  const days = Array.from({ length: 15 }, (_, index) =>
    new Date(today + index * 86_400_000).toISOString().slice(0, 10))
  const series = (length, value) => Array.from({ length }, (_, index) => value + index % 2)
  return {
    timezone: 'Asia/Shanghai', timezone_abbreviation: 'CST',
    current: {
      time: hours[8], temperature_2m: 26, apparent_temperature: 27,
      relative_humidity_2m: 60, precipitation: 0, rain: 0, showers: 0,
      snowfall: 0, weather_code: 1, cloud_cover: 25, wind_speed_10m: 8,
      wind_direction_10m: 90, wind_gusts_10m: 14, surface_pressure: 1002,
      visibility: 10000, is_day: 1,
    },
    current_units: {
      temperature_2m: '°C', precipitation: 'mm', relative_humidity_2m: '%',
      wind_speed_10m: 'km/h', surface_pressure: 'hPa',
    },
    hourly: {
      time: hours, temperature_2m: series(48, 26),
      apparent_temperature: series(48, 27),
      precipitation_probability: hours.map(() => 0), precipitation: hours.map(() => 0),
      weather_code: hours.map(() => 1), wind_speed_10m: hours.map(() => 8),
      wind_gusts_10m: hours.map(() => 14), uv_index: hours.map(() => 1),
      is_day: hours.map((_, index) => index >= 7 && index <= 18 ? 1 : 0),
    },
    hourly_units: { precipitation_probability: '%', uv_index: '' },
    daily: {
      time: days, weather_code: days.map(() => 1), temperature_2m_max: series(15, 31),
      temperature_2m_min: series(15, 24), apparent_temperature_max: series(15, 33),
      apparent_temperature_min: series(15, 25), precipitation_sum: days.map(() => 0),
      precipitation_probability_max: days.map(() => 0), wind_speed_10m_max: days.map(() => 8),
      wind_direction_10m_dominant: days.map(() => 90), wind_gusts_10m_max: days.map(() => 14),
      uv_index_max: days.map(() => 5), sunrise: days.map((date) => `${date}T05:30`),
      sunset: days.map((date) => `${date}T19:30`),
    },
  }
}

async function seedWeatherLoadedRoute(page, { missingLocation = false } = {}) {
  const location = {
    id: 'qa-weather-loaded-beijing',
    name: 'Beijing',
    kind: 'Capital city',
    admin1: 'Beijing',
    country: 'China',
    countryCode: 'CN',
    latitude: 39.9075,
    longitude: 116.39723,
    elevation: 49,
    timezone: 'Asia/Shanghai',
    displayLabel: 'Beijing, China',
    source: 'openMeteo',
  }
  // Use the actual response contract rather than seeding a legacy cache shape.
  await page.route('https://api.open-meteo.com/v1/forecast**', (route) =>
    route.fulfill({ json: openMeteoFixture() }),
  )
  await page.route('https://air-quality-api.open-meteo.com/**', async (route) => {
    const observedAt = new Date().toISOString()

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        latitude: location.latitude,
        longitude: location.longitude,
        timezone: location.timezone,
        current_units: {
          time: 'iso8601',
          us_aqi: 'USA AQI',
          european_aqi: 'European AQI',
          pm2_5: 'μg/m³',
          pm10: 'μg/m³',
          ozone: 'μg/m³',
          nitrogen_dioxide: 'μg/m³',
          sulphur_dioxide: 'μg/m³',
          carbon_monoxide: 'μg/m³',
        },
        current: {
          time: observedAt,
          us_aqi: 42,
          european_aqi: 28,
          pm2_5: 8,
          pm10: 18,
          ozone: 54,
          nitrogen_dioxide: 16,
          sulphur_dioxide: 3,
          carbon_monoxide: 170,
        },
      }),
    })
  })
  await page.addInitScript((location) => {
    if (location) window.localStorage.setItem('lifeboard-weather-location', JSON.stringify(location))
    window.localStorage.setItem('lifeboard.weather.provider', 'openMeteo')
  }, missingLocation ? null : location)
}

function createCalendarRouteSeed() {
  const now = new Date()
  const localDate = (offset = 0) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, 12)
    return [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0'),
    ].join('-')
  }
  const createdAt = '2026-07-01T08:00:00.000Z'

  return {
    version: 1,
    tasks: [
      {
        id: 'qa-calendar-active',
        title: 'Review the weekly plan',
        dueDate: localDate(),
        label: 'Planning',
        completedAt: null,
        deletedAt: null,
        createdAt,
        updatedAt: createdAt,
      },
      {
        id: 'qa-calendar-completed',
        title: 'Prepare calendar baseline',
        dueDate: localDate(),
        label: null,
        completedAt: '2026-07-02T08:00:00.000Z',
        deletedAt: null,
        createdAt: '2026-07-01T09:00:00.000Z',
        updatedAt: '2026-07-02T08:00:00.000Z',
      },
      {
        id: 'qa-calendar-upcoming',
        title: 'Check next planning milestone',
        dueDate: localDate(1),
        label: null,
        completedAt: null,
        deletedAt: null,
        createdAt: '2026-07-01T10:00:00.000Z',
        updatedAt: '2026-07-01T10:00:00.000Z',
      },
    ],
    countdowns: [
      {
        id: 'qa-calendar-countdown-today',
        title: 'Calendar review day',
        targetDate: localDate(),
        createdAt: '2026-07-01T11:00:00.000Z',
        updatedAt: '2026-07-01T11:00:00.000Z',
      },
      {
        id: 'qa-calendar-countdown-future',
        title: 'Next release checkpoint',
        targetDate: localDate(5),
        createdAt: '2026-07-01T12:00:00.000Z',
        updatedAt: '2026-07-01T12:00:00.000Z',
      },
    ],
  }
}

async function seedCalendarRoute(page) {
  const seed = createCalendarRouteSeed()
  await page.addInitScript((data) => {
    window.localStorage.setItem('lifeboard.todos', JSON.stringify(data))
    if (window.localStorage.getItem('lifeboard.language') === null) {
      window.localStorage.setItem('lifeboard.language', 'en-US')
    }
  }, seed)
}

async function checkCommon(page, route, viewport, failures) {
  const response = await page.goto(route.url, { waitUntil: 'networkidle', timeout: 30_000 })
  try {
    // Network idle can precede the lazy Vue route mount on a busy browser.
    await page.waitForFunction(() => Boolean(document.querySelector('main#main-content h1')?.textContent?.trim()), null, { timeout: 10_000 })
  } catch {
    addFailure(failures, route, viewport, 'route-ready', 'The routed page did not render its main heading.')
  }

  if (!response || response.status() >= 400) {
    addFailure(failures, route, viewport, 'page-open', `Expected HTTP < 400, got ${response?.status() ?? 'no response'}.`)
  }

  const audit = await page.evaluate(createDomAudit())

  if (audit.bodyTextLength === 0) addFailure(failures, route, viewport, 'page-not-blank', 'Document body has no visible text.')
  if (audit.mainCount !== 1) addFailure(failures, route, viewport, 'main-landmark', `Expected exactly one main, got ${audit.mainCount}.`)
  if (audit.mainId !== 'main-content') addFailure(failures, route, viewport, 'main-target', `Expected main id main-content, got "${audit.mainId}".`)
  if (audit.mainTabIndex !== '-1') addFailure(failures, route, viewport, 'main-focus-target', `Expected main tabindex -1, got "${audit.mainTabIndex}".`)
  if (audit.h1Count !== 1) addFailure(failures, route, viewport, 'h1-count', `Expected exactly one visible h1, got ${audit.h1Count}.`)
  if (!audit.h1Text) addFailure(failures, route, viewport, 'h1-text', 'Visible h1 text is empty.')
  if (!audit.skipLinkExists || !audit.skipTargetExists) addFailure(failures, route, viewport, 'skip-link', 'Skip link or #main-content target is missing.')

  if (audit.skipLinkExists) {
    await page.locator('a.skip-link').focus()
    await page.keyboard.press('Enter')
    await page.waitForTimeout(80)
    const skipFocusOk = await page.evaluate(() => document.activeElement?.id === 'main-content')
    if (!skipFocusOk) addFailure(failures, route, viewport, 'skip-link-focus', 'Skip link did not move focus to #main-content.')
  }

  if (audit.overflowX) {
    addFailure(
      failures,
      route,
      viewport,
      'horizontal-overflow',
      `scrollWidth ${audit.scrollWidth} exceeds clientWidth ${audit.clientWidth}.`,
    )
  }

  if (audit.unnamedFocusables.length > 0) {
    addFailure(failures, route, viewport, 'focusable-name', `Unnamed focusables: ${audit.unnamedFocusables.join(', ')}.`)
  }

  if (audit.unlabeledControls.length > 0) {
    addFailure(failures, route, viewport, 'form-label', `Unlabeled controls: ${audit.unlabeledControls.join(', ')}.`)
  }

  if (audit.invalidWithoutDescription.length > 0) {
    addFailure(
      failures,
      route,
      viewport,
      'invalid-description',
      `Invalid controls missing aria-describedby: ${audit.invalidWithoutDescription.join(', ')}.`,
    )
  }

  for (const jump of audit.headingJumps) {
    addFailure(failures, route, viewport, 'heading-jump', jump)
  }

  for (const tablist of audit.tablists) {
    if (tablist.tabs > 0 && (tablist.selected !== 1 || tablist.tabbable !== 1)) {
      addFailure(
        failures,
        route,
        viewport,
        'tablist-semantics',
        `${tablist.label || 'unnamed tablist'} has ${tablist.selected} selected tabs and ${tablist.tabbable} tabbable tabs.`,
      )
    }
  }

  for (const dialog of audit.dialogs) {
    if (!dialog.name) addFailure(failures, route, viewport, 'dialog-name', `${dialog.tag} dialog has no accessible name.`)
    if (dialog.tag !== 'dialog' && dialog.modal !== 'true') {
      addFailure(failures, route, viewport, 'dialog-modal', 'Custom dialog is missing aria-modal="true".')
    }
  }

  const hasWeatherExperience = route.name === 'Weather' && await page.locator('main iframe[data-qa="react-weather-experience"]').isVisible()
  if (!hasWeatherExperience && !['Landing', 'NotFound'].includes(route.name) && audit.visibleCurrentPageCount === 0) {
    addFailure(failures, route, viewport, 'active-navigation', 'No visible active navigation item with aria-current="page".')
  }

  return audit
}

async function checkHome(page, route, viewport, failures) {
  const quickActions = await page.locator('main a, main button').evaluateAll((elements) =>
    elements.filter((element) => {
      const rect = element.getBoundingClientRect()
      const style = getComputedStyle(element)
      return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none'
    }).length,
  )

  if (quickActions === 0) addFailure(failures, route, viewport, 'home-actions', 'No visible Home action link or button found.')
}

async function checkReactWeather(page, iframe, route, viewport, failures) {
  const fail = (check, message) => addFailure(failures, route, viewport, check, message)
  const child = await (await iframe.elementHandle())?.contentFrame()
  if (!child) {
    fail('weather-react-frame', 'The Weather iframe did not expose a readable document.')
    return
  }
  const dashboard = child.locator('[data-qa="live-weather-root"]')
  const hero = child.locator('[data-qa="live-weather-hero"]')
  const picker = child.locator('[data-qa="live-weather-location-picker"]')
  try {
    await dashboard.waitFor({ state: 'visible', timeout: 10_000 })
    await hero.locator('[data-qa="live-weather-temperature"]').waitFor({ state: 'visible', timeout: 10_000 })
  } catch (error) {
    fail('weather-react-live-ready', 'The first screen did not reach seeded live weather: ' + error.message.split('\n')[0])
    await checkAxe(child, route, viewport, failures, 'weather-frame')
    return
  }

  // Scan real forecast content, not the separate parameters interface.
  await checkAxe(child, route, viewport, failures, 'weather-frame')
  const dimensions = await child.evaluate(() => {
    const canvas = document.querySelector('[data-qa="react-weather-canvas"]')
    const canvasRect = canvas?.getBoundingClientRect()
    const wide = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)
    const firstScreen = (selector) => {
      const element = document.querySelector(selector)
      const rect = element?.getBoundingClientRect()
      return Boolean(element?.textContent?.trim() && rect && rect.width > 0 && rect.height > 0 &&
        rect.left >= -1 && rect.right <= innerWidth + 1 && rect.top >= -1 && rect.bottom <= innerHeight + 1)
    }
    return {
      width: innerWidth, height: innerHeight, scrollWidth: wide,
      mainCount: document.querySelectorAll('main').length,
      headingCount: document.querySelectorAll('main h1').length,
      firstScreen: ['live-weather-location', 'live-weather-temperature', 'live-weather-condition'].every((id) =>
        firstScreen(`[data-qa="${id}"]`)),
      canvasFull: Boolean(canvasRect && canvasRect.width >= innerWidth - 1 && canvasRect.height >= innerHeight - 1),
      pointerBlockingCanvas: Array.from(document.querySelectorAll('canvas')).some((element) => getComputedStyle(element).pointerEvents !== 'none'),
      preview: Boolean(document.querySelector('[data-qa="live-weather-preview-marker"], [data-qa="live-weather-preview-controls"]')),
    }
  })
  const hostBounds = await iframe.boundingBox()
  if (!hostBounds || Math.abs(dimensions.width - hostBounds.width) > 2 || Math.abs(dimensions.height - hostBounds.height) > 2) {
    fail('weather-react-viewport', 'React Weather did not use the iframe’s actual rendered viewport.')
  }
  if (dimensions.scrollWidth > dimensions.width + OVERFLOW_TOLERANCE) {
    fail('weather-react-overflow', `Viewport ${dimensions.width}×${dimensions.height}, scrollWidth ${dimensions.scrollWidth}.`)
  }
  if (dimensions.mainCount !== 1 || dimensions.headingCount !== 1) {
    fail('weather-react-landmark', 'The iframe must have one main landmark and one H1.')
  }
  if (!dimensions.firstScreen) fail('weather-react-first-screen', 'City, temperature and condition must fit in the first iframe viewport.')
  if (dimensions.preview) fail('weather-react-preview-default', 'Normal entry unexpectedly displayed Preview.')
  if (!dimensions.canvasFull) fail('weather-react-canvas-viewport', 'The weather Canvas did not fill the iframe viewport.')
  if (dimensions.pointerBlockingCanvas) fail('weather-canvas-pointer-events', 'An iframe weather Canvas can receive pointer input.')

  try {
    await picker.focus({ timeout: 5_000 })
    if (!(await iframe.evaluate((element) => document.activeElement === element)) ||
        !(await picker.evaluate((element) => element === document.activeElement))) {
      fail('weather-react-frame-focus', 'Focusing the live city control did not move keyboard focus into the iframe.')
    }
    await picker.click({ trial: true, timeout: 5_000 })
    await child.locator('[data-qa="live-weather-locate"]').click({ trial: true, timeout: 5_000 })
    await child.locator('[data-qa="live-weather-refresh"]').click({ trial: true, timeout: 5_000 })
  } catch (error) {
    fail('weather-city-control-hit', 'Could not reach the real Weather city, location or refresh controls: ' + error.message.split('\n')[0])
  }

  let previewStage = 'opening'
  try {
    const preview = child.locator('[data-qa="live-weather-preview"]')
    const controls = child.locator('[data-qa="live-weather-preview-controls"]')
    await preview.scrollIntoViewIfNeeded({ timeout: 5_000 })
    await preview.focus({ timeout: 5_000 })
    await page.keyboard.press('Enter')
    // The aside contains fixed-position children and itself may have zero height.
    await controls.waitFor({ state: 'attached', timeout: 5_000 })
    const closePreview = controls.locator('[data-qa="live-weather-close-preview"]')
    await closePreview.waitFor({ state: 'visible', timeout: 5_000 })
    previewStage = 'auditing'
    // Keep secondary tools covered, separately from the default forecast audit.
    await checkAxe(child, route, viewport, failures, 'weather-preview-frame')
    previewStage = 'closing'
    await closePreview.focus({ timeout: 5_000 })
    await page.keyboard.press('Enter')
    await controls.waitFor({ state: 'detached', timeout: 5_000 })
    previewStage = 'restoring trigger focus'
    await child.waitForFunction(() => document.activeElement?.matches('[data-qa="live-weather-preview"], [data-qa="live-weather-preview-menu"]'), null, { timeout: 5_000 })
  } catch (error) {
    fail('weather-react-preview-focus-return', 'Preview failed while ' + previewStage + ': ' + error.message.split('\n')[0])
  }

  // Follow the actual bridged actions; dedicated route audits still check each destination independently.
  try {
    await child.locator('[data-qa="live-weather-long-range"]').click({ timeout: 5_000 })
    await page.waitForURL((url) => url.pathname === '/weather/15-day', { timeout: 6_000 })
  } catch (error) {
    fail('weather-forecast-control-hit', 'The live 15-day control did not open its LifeBoard route: ' + error.message.split('\n')[0])
  }

  try {
    if (new URL(page.url()).pathname !== '/weather') await page.goto(route.url, { waitUntil: 'domcontentloaded' })
    const currentFrame = page.frameLocator('main iframe[data-qa="react-weather-experience"]')
    await currentFrame.locator('[data-qa="live-weather-temperature"]').waitFor({ state: 'visible', timeout: 10_000 })
    await currentFrame.locator('[data-qa="live-weather-location-picker"]').focus({ timeout: 5_000 })
    await page.keyboard.press('Enter')
    await page.waitForURL((url) => url.pathname === '/weather/cities', { timeout: 6_000 })
  } catch (error) {
    fail('weather-city-navigation', 'The live city picker did not open its LifeBoard route: ' + error.message.split('\n')[0])
  }
}

async function checkWeather(page, route, viewport, failures) {
  const iframe = page.locator('main iframe[data-qa="react-weather-experience"]')
  if (await iframe.count()) {
    await checkReactWeather(page, iframe, route, viewport, failures)
    return
  }
  // Explicit flagged compatibility builds mount the former Vue laboratory.
  if (!(await page.locator('main [data-qa="weather-effect-lab-toggle"]').count())) {
    addFailure(failures, route, viewport, 'weather-react-frame', 'Neither the normal React iframe nor the legacy Weather QA fixture was rendered.')
    return
  }

  const result = await page.evaluate(() => {
    const main = document.querySelector('main')
    const topNav = document.querySelector('.app-top-nav')?.getBoundingClientRect()
    const mobileNav = document.querySelector('.mobile-bottom-nav')?.getBoundingClientRect()
    const top = topNav?.height ? topNav.bottom : 0
    const bottom = mobileNav?.height ? mobileNav.top : window.innerHeight
    // Disabled inputs, closed disclosure contents and the portion of the page
    // under fixed shell chrome are not visible, actionable weather controls.
    const controls = Array.from(document.querySelectorAll('main button, main input, main select, main a[href], main summary')).filter((element) => {
      const rect = element.getBoundingClientRect()
      const style = getComputedStyle(element)
      const closed = element.closest('details:not([open])')
      if (closed && closed.querySelector(':scope > summary') !== element) return false
      if (element.matches(':disabled, [aria-disabled="true"]') || element.closest('[hidden], [inert]')) return false
      const centerX = rect.left + rect.width / 2
      const centerY = rect.top + rect.height / 2
      return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none' &&
        centerX >= 0 && centerX < window.innerWidth && centerY >= top && centerY < bottom
    })
    const blockedControl = controls.find((element) => {
      const rect = element.getBoundingClientRect()
      const topElement = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
      return topElement && topElement !== element && !element.contains(topElement) && !topElement.contains(element)
    })
    const pointerBlockingCanvas = Array.from(document.querySelectorAll('canvas')).filter(
      (canvas) => getComputedStyle(canvas).pointerEvents !== 'none',
    ).length

    return {
      visibleControls: controls.length,
      blockedControl: blockedControl?.tagName.toLowerCase() || '',
      skipTargetAboveHeader: document.activeElement === main && Boolean(main && main.getBoundingClientRect().top < top - 1),
      pointerBlockingCanvas,
    }
  })

  if (result.skipTargetAboveHeader) addFailure(failures, route, viewport, 'weather-skip-occlusion', 'Skip to main placed the Weather content under the sticky header.')
  if (result.visibleControls === 0) addFailure(failures, route, viewport, 'weather-controls', 'No visible Weather controls found.')
  if (result.blockedControl) addFailure(failures, route, viewport, 'weather-overlay', `A visible Weather ${result.blockedControl} appears covered.`)
  for (const selector of ['main a[href="/weather/cities"]', 'main a[href="/weather/15-day"]', 'main [data-qa="weather-effect-lab-toggle"]']) {
    try {
      // Trial click checks actual target hit-testing without leaving the page.
      await page.locator(selector).first().click({ trial: true, timeout: 5_000 })
    } catch {
      addFailure(failures, route, viewport, 'weather-control-hit', `Could not reach or hit the Weather control ${selector}.`)
    }
  }
  if (result.pointerBlockingCanvas > 0) {
    addFailure(failures, route, viewport, 'weather-canvas-pointer-events', `${result.pointerBlockingCanvas} canvas element(s) can receive pointer events.`)
  }
}

async function checkWeatherLongRangeFailure(page, route, viewport, failures) {
  // Start with an app-written cache entry so location and current weather can load,
  // but remove its daily data to force a distinct long-range request.
  const seedAvailable = await page.evaluate(() => {
    const key = 'lifeboard.weather.forecastCache.v1'
    const cache = JSON.parse(window.localStorage.getItem(key) || 'null')
    if (!cache?.entries?.[0]?.snapshot?.daily?.length) return false
    cache.entries[0].snapshot.daily = []
    window.localStorage.setItem(key, JSON.stringify(cache))
    return true
  })
  if (!seedAvailable) {
    addFailure(failures, route, viewport, 'long-range-error-fixture', 'Expected an app-written daily forecast in the isolated cache.')
    return
  }

  let releaseForecast
  const holdForecast = new Promise((resolve) => { releaseForecast = resolve })
  await page.route('https://api.open-meteo.com/v1/forecast**', async (request) => {
    await holdForecast
    // Provider error in a successful transport response avoids intentional browser console noise.
    await request.fulfill({ json: { error: true, reason: 'Synthetic forecast unavailable' } })
  })
  const back = page.locator('main a[href="/weather"]').first()
  try {
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.locator('#long-range-loading-title').waitFor({ timeout: 5000 })
    await back.focus()
  } catch {
    addFailure(failures, route, viewport, 'long-range-loading', 'Did not reach the controlled pending forecast state.')
    return
  } finally {
    releaseForecast()
  }

  try {
    await page.locator('main [role="alert"]').waitFor({ timeout: 5000 })
  } catch {
    addFailure(failures, route, viewport, 'long-range-error-fixture', 'Did not render a forecast error after the controlled provider reply.')
    return
  }
  if (!(await page.locator('main [role="alert"] h2').isVisible())) {
    addFailure(failures, route, viewport, 'long-range-error-heading', 'Expected a visible H2 in the forecast alert.')
  }
  if (!(await back.evaluate((element) => document.activeElement === element))) {
    addFailure(failures, route, viewport, 'long-range-focus', 'Forecast completion moved focus away from the back link.')
  }
}

async function checkTodos(page, route, viewport, failures) {
  const title = page.locator('#task-title')
  if (!(await title.count())) {
    addFailure(failures, route, viewport, 'todos-composer', 'Task title input was not found.')
    return
  }

  await title.focus()
  if (!(await title.evaluate((element) => document.activeElement === element))) {
    addFailure(failures, route, viewport, 'todos-composer-focus', 'Task title input could not receive focus.')
  }

  const filterButtons = page.locator('.task-filter-bar button')
  const filterCount = await filterButtons.count()
  if (filterCount === 0) addFailure(failures, route, viewport, 'todos-filters', 'No task filter buttons found.')

  const pressedCount = await page.locator('.task-filter-bar button[aria-pressed="true"]').count()
  if (pressedCount !== 1) {
    addFailure(failures, route, viewport, 'todos-active-filter', `Expected one active aria-pressed filter, got ${pressedCount}.`)
  }
}

async function checkCalendar(page, route, viewport, failures) {
  const grid = page.locator('[role="grid"][aria-labelledby="calendar-month-title"]')
  if (!(await grid.count())) {
    addFailure(failures, route, viewport, 'calendar-grid', 'Calendar grid was not found.')
    return
  }

  const dayButtons = grid.locator('[data-calendar-date]')
  const dayCount = await dayButtons.count()
  if (dayCount !== 35 && dayCount !== 42) {
    addFailure(failures, route, viewport, 'calendar-grid-size', `Expected 35 or 42 day buttons, got ${dayCount}.`)
  }

  const tabbableCount = await grid.locator('[data-calendar-date][tabindex="0"]').count()
  if (tabbableCount !== 1) {
    addFailure(failures, route, viewport, 'calendar-roving-tabindex', `Expected one tabbable day, got ${tabbableCount}.`)
  }

  const today = grid.locator('[data-calendar-date][aria-current="date"]')
  if ((await today.count()) !== 1) {
    addFailure(failures, route, viewport, 'calendar-today', 'Expected one aria-current="date" day.')
    return
  }

  if ((await page.locator('.calendar-agenda__item').count()) !== 3) {
    addFailure(failures, route, viewport, 'calendar-aggregation', 'Seeded selected day did not show three aggregate items.')
  }

  const initialMonth = await page.locator('#calendar-month-title').textContent()
  await page.locator('[data-qa="calendar-next"]').click()
  const nextMonth = await page.locator('#calendar-month-title').textContent()
  if (!initialMonth || nextMonth === initialMonth) {
    addFailure(failures, route, viewport, 'calendar-next-month', 'Next month control did not change the visible month.')
  }
  await page.locator('[data-qa="calendar-previous"]').click()
  const restoredMonth = await page.locator('#calendar-month-title').textContent()
  if (restoredMonth !== initialMonth) {
    addFailure(failures, route, viewport, 'calendar-previous-month', 'Previous month control did not restore the visible month.')
  }
  await page.locator('[data-qa="calendar-today"]').click()

  await today.focus()
  const initialDate = await today.getAttribute('data-calendar-date')
  await page.keyboard.press('ArrowRight')
  const focusedDate = await page.locator('[data-calendar-date]:focus').getAttribute('data-calendar-date').catch(() => null)
  if (!focusedDate || focusedDate === initialDate) {
    addFailure(failures, route, viewport, 'calendar-keyboard-arrow', 'ArrowRight did not move calendar focus.')
  }

  await page.keyboard.press('Enter')
  const selectedDate = await page.locator('[role="gridcell"][aria-selected="true"] [data-calendar-date]').getAttribute('data-calendar-date').catch(() => null)
  if (selectedDate !== focusedDate) {
    addFailure(failures, route, viewport, 'calendar-keyboard-select', 'Enter did not select the focused day.')
  }

  if (viewport.name === 'desktop') {
    await page.evaluate(() => window.localStorage.setItem('lifeboard.language', 'zh-CN'))
    await page.reload({ waitUntil: 'networkidle' })
    const chineseFirstDate = await page.locator('[data-calendar-date]').first().getAttribute('data-calendar-date')
    const chineseWeekday = await page.evaluate((date) => new Date(`${date}T12:00:00`).getDay(), chineseFirstDate)
    if (chineseWeekday !== 1) {
      addFailure(failures, route, viewport, 'calendar-zh-week-start', `Expected Monday-first zh-CN grid, got weekday ${chineseWeekday}.`)
    }

    await page.evaluate(() => window.localStorage.setItem('lifeboard.language', 'en-US'))
    await page.reload({ waitUntil: 'networkidle' })
    const englishFirstDate = await page.locator('[data-calendar-date]').first().getAttribute('data-calendar-date')
    const englishWeekday = await page.evaluate((date) => new Date(`${date}T12:00:00`).getDay(), englishFirstDate)
    if (englishWeekday !== 0) {
      addFailure(failures, route, viewport, 'calendar-en-week-start', `Expected Sunday-first en-US grid, got weekday ${englishWeekday}.`)
    }
  }

  const sourceLink = page.locator('.calendar-agenda__item').first()
  if ((await sourceLink.getAttribute('href')) !== '/todos') {
    addFailure(failures, route, viewport, 'calendar-source-link', 'Agenda source link does not target /todos.')
  } else {
    await Promise.all([
      page.waitForURL('**/todos'),
      sourceLink.click(),
    ])
    if (new URL(page.url()).pathname !== '/todos') {
      addFailure(failures, route, viewport, 'calendar-source-navigation', 'Agenda source link did not open Todos.')
    }
  }
}

async function checkTools(page, route, viewport, failures) {
  const tabs = page.locator('[role="tab"]')
  const tabCount = await tabs.count()
  if (tabCount === 0) {
    addFailure(failures, route, viewport, 'tools-tabs', 'No tool tabs found.')
    return
  }

  const initialSelected = await page.locator('[role="tab"][aria-selected="true"]').first().getAttribute('id')
  await tabs.first().focus()
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(120)
  const activeTab = await page.evaluate(() => document.activeElement?.id || '')
  const nextSelected = await page.locator('[role="tab"][aria-selected="true"]').first().getAttribute('id')
  const tabbableCount = await page.locator('[role="tab"][tabindex="0"]').count()

  if (!activeTab || activeTab === initialSelected || nextSelected === initialSelected) {
    addFailure(failures, route, viewport, 'tools-tab-keyboard', `Arrow key did not move selection from ${initialSelected}.`)
  }

  if (tabbableCount !== 1) addFailure(failures, route, viewport, 'tools-roving-tabindex', `Expected one tabbable tab, got ${tabbableCount}.`)
  if (!(await page.locator('[role="tabpanel"]').count())) addFailure(failures, route, viewport, 'tools-tabpanel', 'Active tool panel role="tabpanel" was not found.')

  await page.goto(`${route.baseUrl}/tools?tool=json`, { waitUntil: 'networkidle' })
  await page.locator('#json-input').fill('{"name":"LifeBoard"}')
  await page.locator('.tool-panel__actions button').first().click()
  await page.waitForTimeout(120)
  const jsonOutput = await page.locator('#json-output').inputValue().catch(() => '')
  if (!jsonOutput.includes('"name"') || !jsonOutput.includes('LifeBoard')) {
    addFailure(failures, route, viewport, 'tools-json', 'JSON formatting did not produce expected output.')
  }

  await page.goto(`${route.baseUrl}/tools?tool=timestamp`, { waitUntil: 'networkidle' })
  await page.locator('#timestamp-input').fill('not-a-timestamp')
  await page.locator('.tool-panel__actions button').first().click()
  await page.waitForTimeout(120)
  if (!(await page.locator('#timestamp-input-error[role="alert"]').count())) {
    addFailure(failures, route, viewport, 'tools-timestamp-error', 'Timestamp invalid input did not expose role="alert" error text.')
  }
}

async function checkBookmarks(page, route, viewport, failures) {
  const search = page.locator('#bookmark-search')
  if (!(await search.count())) {
    addFailure(failures, route, viewport, 'bookmarks-search', 'Bookmark search input was not found.')
    return
  }

  const searchName = await search.evaluate((element) => {
    const label = document.querySelector(`label[for="${element.id}"]`)
    return `${element.getAttribute('aria-label') || ''} ${label?.textContent || ''}`.trim()
  })
  if (!searchName) addFailure(failures, route, viewport, 'bookmarks-search-label', 'Bookmark search input has no label or aria-label.')

  const filterCount = await page.locator('.bookmarks-controls__filters button').count()
  if (filterCount === 0) addFailure(failures, route, viewport, 'bookmarks-filters', 'Bookmark filter controls were not found.')
}

async function checkSettings(page, route, viewport, failures) {
  const controls = await page.locator('main input[type="radio"], main input[type="file"], main button').count()
  if (controls === 0) addFailure(failures, route, viewport, 'settings-controls', 'No Settings controls found.')

  const fileInputsWithoutLabel = await page.locator('input[type="file"]').evaluateAll((inputs) =>
    inputs.filter((input) => {
      const id = input.getAttribute('id')
      return !input.closest('label') && !(id && document.querySelector(`label[for="${CSS.escape(id)}"]`))
    }).length,
  )
  if (fileInputsWithoutLabel > 0) addFailure(failures, route, viewport, 'settings-file-label', `${fileInputsWithoutLabel} file input(s) lack a label.`)

  const clearAllButton = page.locator('[data-qa="settings-clear-all-button"]')
  if (!(await clearAllButton.count())) {
    addFailure(
      failures,
      route,
      viewport,
      'settings-clear-selector',
      'Clear-all action is missing the stable QA selector.',
      '[data-qa="settings-clear-all-button"]',
    )
    return
  }

  await clearAllButton.evaluate((button) => {
    window.localStorage.setItem(
      'lifeboard.bookmarks',
      JSON.stringify({
        version: 1,
        bookmarks: [
          {
            id: 'qa-settings-dialog-bookmark',
            title: 'QA dialog bookmark',
            url: 'https://example.com',
            category: null,
            note: null,
            pinned: false,
            createdAt: '2026-07-07T00:00:00.000Z',
            updatedAt: '2026-07-07T00:00:00.000Z',
          },
        ],
      }),
    )
    button.dispatchEvent(new CustomEvent('qa-storage-seeded'))
  })
  await page.reload({ waitUntil: 'networkidle' })
  await page.locator('[data-qa="settings-clear-all-button"]').click()
  const dialog = page.locator('[data-qa="settings-confirmation-dialog"]')

  if (!(await dialog.count()) || !(await dialog.evaluate((element) => element.open).catch(() => false))) {
    addFailure(
      failures,
      route,
      viewport,
      'settings-dialog-open',
      'Clear-all action did not open the confirmation dialog.',
      '[data-qa="settings-confirmation-dialog"]',
    )
    return
  }

  const dialogAudit = await dialog.evaluate((element) => ({
    labelledBy: element.getAttribute('aria-labelledby') || '',
    describedBy: element.getAttribute('aria-describedby') || '',
    activeSelector: document.activeElement?.getAttribute('data-qa') || '',
    acknowledgementExists: Boolean(document.querySelector('[data-qa="settings-confirmation-acknowledgement"]')),
    confirmDisabled: document.querySelector('[data-qa="settings-confirmation-confirm-button"]')?.hasAttribute('disabled') ?? false,
  }))

  if (!dialogAudit.labelledBy || !dialogAudit.describedBy) {
    addFailure(failures, route, viewport, 'settings-dialog-name', 'Confirmation dialog is missing label or description references.')
  }
  if (dialogAudit.activeSelector !== 'settings-confirmation-cancel-button') {
    addFailure(failures, route, viewport, 'settings-dialog-focus', `Expected cancel button focus, got "${dialogAudit.activeSelector}".`)
  }
  if (!dialogAudit.acknowledgementExists || !dialogAudit.confirmDisabled) {
    addFailure(failures, route, viewport, 'settings-dialog-acknowledgement', 'Clear-all dialog must require acknowledgement before confirming.')
  }

  await page.locator('[data-qa="settings-confirmation-cancel-button"]').click()
  const dialogClosed = await dialog.evaluate((element) => !element.open).catch(() => true)
  const focusReturned = await clearAllButton.evaluate((button) => document.activeElement === button).catch(() => false)

  if (!dialogClosed) addFailure(failures, route, viewport, 'settings-dialog-close', 'Cancel did not close the confirmation dialog.')
  if (!focusReturned) addFailure(failures, route, viewport, 'settings-dialog-focus-return', 'Cancel did not return focus to the triggering clear-all action.')
}

async function checkSettingsDataSources(page, route, viewport, failures) {
  const rows = await page.locator('main a[href^="http"], main [aria-label*="Open"], main [aria-label*="source"], main [aria-label*="licence"]').count()
  if (rows === 0) addFailure(failures, route, viewport, 'data-source-rows', 'No data source links or labelled rows were found.')

  const labelledStatusCount = await page.locator('main [aria-label]').count()
  if (labelledStatusCount === 0) addFailure(failures, route, viewport, 'data-source-labels', 'No labelled data source status or link elements found.')
}

async function checkNotFound(page, route, viewport, failures) {
  const recoveryActions = await page.locator('main a[href], main button').count()
  if (recoveryActions === 0) addFailure(failures, route, viewport, 'not-found-recovery', 'No NotFound recovery action found.')
}

async function runRouteSpecificChecks(page, route, viewport, failures) {
  if (route.name === 'Home') await checkHome(page, route, viewport, failures)
  if (route.name === 'Calendar') await checkCalendar(page, route, viewport, failures)
  if (route.name === 'Weather') await checkWeather(page, route, viewport, failures)
  if (route.name === 'WeatherLongRange' || route.name === 'WeatherLongRangeNoLocation') {
    const target = route.name === 'WeatherLongRange'
      ? page.locator('main h2#long-range-daily-title')
      : page.locator('main [role="status"] h2')
    if (!(await target.isVisible())) {
      addFailure(failures, route, viewport, 'long-range-state-heading', 'Expected a visible H2 for the forecast state.')
    } else if (route.name === 'WeatherLongRange') {
      await checkWeatherLongRangeFailure(page, route, viewport, failures)
    }
  }
  if (route.name === 'Todos') await checkTodos(page, route, viewport, failures)
  if (route.name === 'Tools') await checkTools(page, route, viewport, failures)
  if (route.name === 'Bookmarks') await checkBookmarks(page, route, viewport, failures)
  if (route.name === 'Settings') await checkSettings(page, route, viewport, failures)
  if (route.name === 'SettingsDataSources') await checkSettingsDataSources(page, route, viewport, failures)
  if (route.name === 'NotFound') await checkNotFound(page, route, viewport, failures)
}

async function checkAxe(page, route, viewport, failures, scope = '') {
  await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') })
  const violations = await page.evaluate(async (childScopedSeparately) => {
    const results = childScopedSeparately ? await globalThis.axe.run(document, { iframes: false }) : await globalThis.axe.run()
    return results.violations
      .filter(({ impact }) => impact === 'serious' || impact === 'critical')
      .map(({ id, impact, help, nodes }) => ({
        id, impact, help, targets: nodes.map(({ target }) => target.join(' ')),
      }))
  }, route.name === 'Weather')

  for (const { id, impact, help, targets } of violations) {
    addFailure(failures, route, viewport, 'axe:' + id, (scope ? scope + ' ' : '') + impact + ': ' + help, targets.join(', '))
  }
}

async function run() {
  const startedAt = Date.now()
  const { chromium } = loadPlaywright()
  const preview = await startPreview()
  const browser = await chromium.launch({ headless: true, ...(process.env.QA_CHROMIUM ? { executablePath: process.env.QA_CHROMIUM } : { channel: process.env.QA_BROWSER_CHANNEL || undefined }) })
  const failures = []
  const results = []
  let consoleErrorCount = 0

  writeInfo('QA route accessibility regression baseline')
  writeInfo(`Mode: ${CI_OUTPUT ? 'ci' : 'local'}`)
  writeInfo(`Routes: ${ROUTES.map((route) => route.path).join(', ')}`)
  writeInfo(`Viewports: ${VIEWPORTS.map((viewport) => `${viewport.name}:${viewport.width}x${viewport.height}`).join(', ')}`)
  writeInfo(`Weather overflow viewports: ${WEATHER_OVERFLOW_VIEWPORTS.map((viewport) => `${viewport.name}:${viewport.width}x${viewport.height}`).join(', ')}`)
  writeInfo('Checks: landmarks, h1, skip link, overflow, console errors, active nav, tablists, forms, dialogs, route-specific smoke, reduced motion.')

  try {
    const allViewports = [...VIEWPORTS, ...WEATHER_OVERFLOW_VIEWPORTS]

    for (const viewport of allViewports) {
      for (const routeConfig of ROUTES) {
        const isWeatherExtraViewport =
          WEATHER_OVERFLOW_VIEWPORTS.some((extraViewport) => extraViewport.name === viewport.name)

        if (isWeatherExtraViewport && routeConfig.name !== 'Weather') {
          continue
        }

        const route = {
          ...routeConfig,
          baseUrl: preview.baseUrl,
          url: `${preview.baseUrl}${routeConfig.path}`,
        }
        const context = await browser.newContext({
          viewport: { width: viewport.width, height: viewport.height },
          colorScheme: COLOR_SCHEME,
          forcedColors: FORCED_COLORS,
          reducedMotion: REDUCED_MOTION,
        })
        const page = await context.newPage()
        const consoleErrors = []
        const failuresBeforeRoute = failures.length

        page.on('console', (message) => {
          if (message.type() === 'error') consoleErrors.push(message.text())
        })
        page.on('pageerror', (error) => {
          consoleErrors.push(error.message)
        })

        if (route.name.startsWith('Weather')) {
          await seedWeatherLoadedRoute(page, { missingLocation: route.name === 'WeatherLongRangeNoLocation' })
        }
        if (route.name === 'Calendar') {
          await seedCalendarRoute(page)
        }

        await checkCommon(page, route, viewport, failures)
        await checkAxe(page, route, viewport, failures)
        if (ARGS.has('--weather-evidence') && route.name === 'Weather' && ['desktop', 'mobile'].includes(viewport.name)) {
          await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0) })
          const evidenceDir = path.resolve('.qa', 'lifeboard-weather-loaded')
          fs.mkdirSync(evidenceDir, { recursive: true })
          await page.screenshot({
            path: path.join(evidenceDir, viewport.name + '-' + COLOR_SCHEME + '.png'),
            fullPage: true,
            animations: 'disabled',
          })
        }
        await runRouteSpecificChecks(page, route, viewport, failures)

        for (const error of consoleErrors) {
          addFailure(failures, route, viewport, 'console-error', error)
        }
        consoleErrorCount += consoleErrors.length

        const routeFailures = failures.slice(failuresBeforeRoute)
        const status = routeFailures.length > 0 ? 'FAIL' : 'PASS'
        results.push({
          status,
          route: route.name,
          path: route.path,
          viewport: viewport.name,
          checksFailed: routeFailures.length,
        })
        writeInfo(`${status} [${viewport.name}] ${route.name} ${route.path}${routeFailures.length ? ` (${routeFailures.length} failure(s))` : ''}`)

        await context.close()
      }
    }
  } finally {
    await browser.close()
    if (preview.owned) stopPreview()
  }

  const total = (ROUTES.length * VIEWPORTS.length) + WEATHER_OVERFLOW_VIEWPORTS.length
  const failedCombos = results.filter((result) => result.status === 'FAIL').length
  const passedCombos = total - failedCombos
  const summary = {
    status: failures.length > 0 ? 'FAIL' : 'PASS',
    colorScheme: COLOR_SCHEME,
    forcedColors: FORCED_COLORS,
    reducedMotion: REDUCED_MOTION,
    totalRouteViewports: total,
    passedRouteViewports: passedCombos,
    failedRouteViewports: failedCombos,
    failureCount: failures.length,
    consoleErrorCount,
    durationMs: Date.now() - startedAt,
    routes: ROUTES.map((route) => route.path),
    viewports: VIEWPORTS.map((viewport) => ({
      name: viewport.name,
      width: viewport.width,
      height: viewport.height,
    })),
    routeSpecificViewports: {
      Weather: WEATHER_OVERFLOW_VIEWPORTS.map((viewport) => ({
        name: viewport.name,
        width: viewport.width,
        height: viewport.height,
      })),
    },
    checks: [
      'main',
      'h1',
      'skip-link',
      'horizontal-overflow',
      'console-errors',
      'active-navigation',
      'tablists',
      'forms',
      'dialogs',
      'route-specific-smoke',
      'reduced-motion',
      'axe-serious-and-critical',
    ],
    limitations: [
      'business workflows remain smoke-level only',
      'Vite chunk-size warnings are build-time P2 follow-up items',
    ],
    results,
    failures,
  }

  if (JSON_OUTPUT) {
    console.log(JSON.stringify(summary, null, 2))
  } else if (failures.length > 0) {
    writeError(`\nFAIL route accessibility regression baseline (${passedCombos}/${total} route-viewports passed, ${failures.length} failure(s))`)
    for (const failure of failures) {
      const selector = failure.selector ? ` :: ${failure.selector}` : ''
      writeError(`- [${failure.viewport}] ${failure.route} ${failure.path} :: ${failure.check} :: ${failure.reason}${selector}`)
    }
  } else {
    writeInfo(`\nPASS route accessibility regression baseline (${passedCombos}/${total} route-viewports, ${summary.durationMs} ms)`)
    writeInfo(`Console errors: ${consoleErrorCount}`)
  }

  writeSummaryFile(summary, OUTPUT_PATH)

  if (failures.length > 0) process.exitCode = 1
}

process.once('SIGINT', () => {
  stopPreview()
  process.exit(130)
})
process.once('SIGTERM', () => {
  stopPreview()
  process.exit(143)
})

run().catch((error) => {
  stopPreview()
  console.error(`FAIL route accessibility regression baseline: ${error.stack || error.message}`)
  process.exit(1)
})
