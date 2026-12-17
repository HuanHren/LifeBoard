import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { preview } from 'vite'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const HOST = '127.0.0.1'
const WINDOWS = process.platform === 'win32'

function fixture(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, relativePath), 'utf8'))
}

function runBuild(enabled) {
  const outDir = path.join(ROOT, '.qa', enabled ? 'current-location-xiaomi-on' : 'current-location-xiaomi-off')
  const env = { ...process.env, VITE_XIAOMI_WEATHER_ENABLED: String(enabled) }
  const ts = spawnSync(process.execPath, [path.join(ROOT, 'node_modules/vue-tsc/bin/vue-tsc.js'), '-b'], {
    cwd: ROOT, env, stdio: 'inherit', windowsHide: true,
  })
  if (ts.status !== 0) throw new Error('Type checking the location build failed.')
  const result = spawnSync(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', outDir], {
    cwd: ROOT, env, stdio: 'inherit', windowsHide: true,
  })
  if (result.status !== 0) throw new Error('The weather location production build failed.')
  return outDir
}

async function startPreview(outDir) {
  const instance = await preview({ root: ROOT, build: { outDir }, preview: { host: HOST, port: 0 } })
  const address = instance.httpServer.address()
  if (typeof address !== 'object' || address === null) throw new Error('No QA preview address')
  return {
    url: `http://${HOST}:${address.port}`,
    stop: () => new Promise((resolve, reject) => instance.httpServer.close((error) => error ? reject(error) : resolve())),
  }
}

function capabilityState(raw, key) {
  if (!Object.hasOwn(raw, key)) return 'missing'
  const value = raw[key]
  if (value === null) return 'null'
  if (Array.isArray(value)) return value.length ? 'available' : 'empty-array'
  if (typeof value === 'object') return Object.keys(value).length ? 'available' : 'empty-object'
  return 'available'
}

function xiaomiAllEnvelope() {
  const raw = fixture('tests/weather-xiaomi/fixtures/all.success.json')
  const paths = {
    current: 'current', hourly: 'forecastHourly', daily: 'forecastDaily', aqi: 'aqi',
    minutely: 'minutely', alerts: 'alerts', indices: 'indices', typhoon: 'typhoon',
    yesterday: 'yesterday', preHour: 'preHour', sourceMaps: 'sourceMaps',
    brandInfo: 'brandInfo', updateTime: 'updateTime',
  }
  return {
    ok: true,
    provider: 'xiaomi',
    operation: 'all',
    data: raw,
    meta: {
      receivedAt: '2026-07-15T08:00:00.000Z',
      upstreamStatus: 200,
      capabilities: Object.fromEntries(
        Object.entries(paths).map(([name, key]) => [name, capabilityState(raw, key)]),
      ),
    },
  }
}

function openMeteoFixture() {
  const hours = Array.from({ length: 48 }, (_, index) => {
    const date = index < 24 ? '15' : '16'
    return `2026-07-${date}T${String(index % 24).padStart(2, '0')}:00`
  })
  const days = Array.from({ length: 15 }, (_, index) =>
    `2026-07-${String(index + 15).padStart(2, '0')}`)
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

function reversePayload({ foreign = false, secondCity = false } = {}) {
  if (foreign) {
    return {
      countryCode: 'US', countryName: 'United States', principalSubdivision: 'California',
      city: 'San Francisco', locality: 'San Francisco', localityInfo: { administrative: [] },
    }
  }
  if (secondCity) {
    return {
      countryCode: 'CN', countryName: '中国', principalSubdivision: '上海市',
      city: '上海市', locality: '黄浦区',
      localityInfo: { administrative: [
        { name: '上海市', adminLevel: 4 }, { name: '黄浦区', adminLevel: 8 },
      ] },
    }
  }
  return {
    countryCode: 'CN', countryName: '中国', principalSubdivision: '河南省',
    city: '开封市', locality: '尉氏县',
    localityInfo: { administrative: [
      { name: '河南省', adminLevel: 4 }, { name: '开封市', adminLevel: 6 },
      { name: '尉氏县', adminLevel: 8 },
    ] },
  }
}

function searchEnvelope(query, multiple = false) {
  const primary = query === '黄浦区'
    ? {
        affiliation: '上海市, 上海, 中国', key: 'sanitized-shanghai-city',
        latitude: '31.230000', locationKey: 'sanitized-shanghai-location',
        longitude: '121.470000', name: '黄浦区', timeZoneShift: 28800000,
      }
    : {
        affiliation: '开封市, 河南, 中国', key: 'sanitized-kaifeng-city',
        latitude: '34.410000', locationKey: 'sanitized-weishi-location',
        longitude: '114.200000', name: query === '开封市' ? '开封市' : '尉氏县',
        timeZoneShift: 28800000,
      }
  const data = multiple
    ? [
        { ...primary, locationKey: 'sanitized-alternate-station', latitude: '34.470000', longitude: '114.220000' },
        { ...primary, affiliation: '昆明市, 云南, 中国', locationKey: 'sanitized-distant-location', latitude: '25.040000', longitude: '102.710000' },
        primary,
      ]
    : [primary]
  return {
    ok: true, provider: 'xiaomi', operation: 'search', data: { results: data },
    meta: { receivedAt: '2026-07-15T08:00:00.000Z', upstreamStatus: 200 },
  }
}

async function installRoutes(page, options = {}) {
  const state = {
    reverse: 0, search: 0, all: 0, openMeteo: 0, upstream: 0,
    allLocationKeys: [], errors: [], consoleMessages: [], releaseReverse: null,
  }
  page.on('console', (message) => {
    state.consoleMessages.push(message.text())
    if (message.type() === 'error') state.errors.push(message.text())
  })
  page.on('pageerror', (error) => state.errors.push(error.message))
  page.on('request', (request) => {
    if (/weatherapi\.market\.xiaomi\.com/i.test(request.url())) state.upstream += 1
  })
  await page.route('https://api.bigdatacloud.net/data/reverse-geocode-client?*', async (route) => {
    state.reverse += 1
    const requestUrl = new URL(route.request().url())
    const secondCity = Number(requestUrl.searchParams.get('latitude')) < 33
    const delayed = options.delayFirstReverse && state.reverse === 1
    if (delayed) await new Promise((resolve) => { state.releaseReverse = resolve })
    try { await route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify(reversePayload({ foreign: options.foreign, secondCity })),
    }) } catch (error) { if (!delayed) throw error }
  })
  await page.route('**/api/weather/xiaomi/search?*', async (route) => {
    state.search += 1
    const query = new URL(route.request().url()).searchParams.get('q') ?? ''
    await route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify(options.noCandidate ? { ...searchEnvelope(query), data: { results: [] } } : searchEnvelope(query, options.multiple)),
    })
  })
  await page.route('**/api/weather/xiaomi/all?*', async (route) => {
    state.all += 1
    state.allLocationKeys.push(new URL(route.request().url()).searchParams.get('locationKey'))
    await route.fulfill({
      status: 200, contentType: 'application/json', body: JSON.stringify(xiaomiAllEnvelope()),
    })
  })
  await page.route('https://api.open-meteo.com/**', async (route) => {
    state.openMeteo += 1
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(openMeteoFixture()) })
  })
  await page.route('https://air-quality-api.open-meteo.com/**', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ hourly: { time: ['2026-07-15T08:00'], pm10: [10], pm2_5: [5], carbon_monoxide: [100], nitrogen_dioxide: [5], sulphur_dioxide: [2], ozone: [40], us_aqi: [20] } }),
  }))
  return state
}

async function createContext(browser, baseUrl, width, locale = 'zh-CN', { preference = null, permissionDenied = false } = {}) {
  const context = await browser.newContext({
    viewport: { width, height: width === 390 ? 844 : 900 },
    permissions: ['geolocation'],
    geolocation: { latitude: 34.411, longitude: 114.193 },
  })
  const page = await context.newPage()
  const origin = new URL(baseUrl).origin
  // Allow app assets only. Every geocoder/forecast route must be fulfilled by a fixture.
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    return url.origin === origin && !url.pathname.startsWith('/api/') ? route.continue() : route.abort()
  })
  await page.addInitScript(({ selectedLocale, preference, permissionDenied }) => {
    localStorage.setItem('lifeboard.language', selectedLocale)
    if (preference) localStorage.setItem('lifeboard.weather.provider', preference)
    if (permissionDenied) {
      Object.defineProperty(navigator.geolocation, 'getCurrentPosition', {
        value: (_onSuccess, onError) => onError({ code: 1 }),
      })
    }
  }, { selectedLocale: locale, preference, permissionDenied })
  return { context, page, origin: baseUrl }
}

async function noOverflow(page) {
  return !(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth))
}

async function assertSafe(page, state) {
  const surfaces = await page.evaluate(() => ({
    html: document.documentElement.outerHTML,
    localStorage: Object.entries(localStorage),
    sessionStorage: Object.entries(sessionStorage),
  }))
  const serialized = JSON.stringify({ surfaces, console: state.consoleMessages })
  for (const marker of [
    'weatherapi.market.xiaomi.com', 'sourceMaps.clientInfo', '"appKey":', '"sign":',
    '"OAID":', '"oaid":', '"device":', '_vercel_jwt', 'x-vercel-protection-bypass',
  ]) {
    if (serialized.includes(marker)) throw new Error(`W6A client surface exposed ${marker}.`)
  }
  if (state.upstream !== 0) throw new Error('W6A made a direct Xiaomi upstream request.')
}

async function completeCandidateConfirmation(page) {
  const firstRadio = page.locator('[data-qa="xiaomi-current-location-candidate-0"]')
  await firstRadio.waitFor()
  const confirm = page.locator('[data-qa="xiaomi-current-location-confirm"]')
  if (await confirm.isEnabled()) throw new Error('W6A preselected a Xiaomi candidate.')
  await firstRadio.focus()
  await firstRadio.press('Space')
  if (!await confirm.isEnabled()) throw new Error('W6A candidate confirmation did not become available.')
  await confirm.focus()
  await confirm.press('Enter')
  await page.locator('#weather-hero-title').waitFor()
}

async function verifyPrimaryFlow(browser, baseUrl, width) {
  const { context, page } = await createContext(browser, baseUrl, width)
  const state = await installRoutes(page)
  await page.goto(`${baseUrl}/weather/cities`, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-qa="weather-use-current-location"]').click()
  await page.locator('[data-qa="xiaomi-current-location-dialog"]').waitFor()
  await page.locator('[data-qa="xiaomi-current-location-cancel"]').click()
  if (state.reverse !== 0 || state.search !== 0 || state.all !== 0) {
    throw new Error(`${width}: cancel before consent triggered a provider request.`)
  }

  await page.locator('[data-qa="weather-use-current-location"]').click()
  await page.locator('[data-qa="xiaomi-current-location-continue"]').click()
  try {
    await page.getByText('尉氏县', { exact: true }).first().waitFor()
  } catch {
    const visible = (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 500)
    throw new Error(`${width}: candidate did not render; reverse=${state.reverse}, search=${state.search}, all=${state.all}, errors=${state.errors.join(' | ')}, visible=${visible}`)
  }
  if (state.reverse !== 1 || state.search !== 1) {
    throw new Error(`${width}: expected one reverse and one district search request.`)
  }
  await completeCandidateConfirmation(page)
  if (state.all !== 1) throw new Error(`${width}: expected one Xiaomi all request.`)
  await page.waitForFunction(() => document.querySelector('#weather-hero-title')?.textContent?.includes('河南省 · 开封市 · 尉氏县'))
  const firstStored = await page.evaluate(() => JSON.parse(localStorage.getItem('lifeboard-weather-location') ?? '{}'))
  if (firstStored.latitude !== 34.411 || firstStored.longitude !== 114.193) {
    throw new Error(`${width}: candidate coordinates replaced the GPS coordinates.`)
  }

  await page.goto(`${baseUrl}/app`, { waitUntil: 'domcontentloaded' })
  await page.getByText(/尉氏县/).first().waitFor()
  if (state.search !== 1) throw new Error(`${width}: Home navigation repeated Xiaomi search.`)

  await context.setGeolocation({ latitude: 31.231, longitude: 121.471 })
  await page.goto(`${baseUrl}/weather/cities`, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-qa="weather-use-current-location"]').click()
  await page.locator('[data-qa="xiaomi-current-location-continue"]').click()
  await page.getByText('黄浦区', { exact: true }).first().waitFor()
  await completeCandidateConfirmation(page)
  if (state.all !== 2 || state.allLocationKeys[0] === state.allLocationKeys[1]) {
    throw new Error(`${width}: a second GPS location reused the old Xiaomi locationKey.`)
  }
  if (!await noOverflow(page)) throw new Error(`${width}: horizontal overflow.`)
  if (state.errors.length) throw new Error(`${width}: console or page errors ${state.errors.length}.`)
  await assertSafe(page, state)
  await context.close()
  return { width, reverseRequests: state.reverse, searchRequests: state.search, allRequests: state.all }
}

async function verifyMultipleCandidates(browser, baseUrl) {
  const { context, page } = await createContext(browser, baseUrl, 390)
  const state = await installRoutes(page, { multiple: true })
  await page.goto(`${baseUrl}/weather/cities`, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-qa="weather-use-current-location"]').click()
  await page.locator('[data-qa="xiaomi-current-location-continue"]').click()
  await page.locator('[data-qa^="xiaomi-current-location-candidate-"]').first().waitFor()
  const count = await page.locator('[data-qa^="xiaomi-current-location-candidate-"]').count()
  if (count !== 2) throw new Error(`W6A multiple-candidate flow displayed ${count} candidates.`)
  if (await page.locator('[data-qa="xiaomi-current-location-confirm"]').isEnabled()) {
    throw new Error('W6A multiple-candidate flow auto-selected a candidate.')
  }
  if (state.all !== 0) throw new Error('W6A loaded weather before candidate confirmation.')
  await context.close()
  return { candidates: count, allBeforeConfirmation: state.all }
}


async function verifyNamedOpenMeteo(browser, baseUrl, variant) {
  const locale = variant === 'language' ? 'en-US' : 'zh-CN'
  const { context, page } = await createContext(browser, baseUrl, 390, locale)
  try {
    const state = await installRoutes(page, { foreign: variant === 'foreign', noCandidate: variant === 'no-candidate' })
    await page.goto(`${baseUrl}/weather/cities`, { waitUntil: 'domcontentloaded' })
    await page.locator('[data-qa="weather-use-current-location"]').click()
    const consent = page.locator('[data-qa="xiaomi-current-location-continue"]')
    await consent.waitFor()
    if (state.reverse || state.openMeteo) throw new Error('A provider was called before consent.')
    await consent.click()
    const hero = page.locator('#weather-hero-title')
    await hero.waitFor()
    const label = (await hero.textContent()) ?? ''
    const named = variant === 'foreign'
      ? /San Francisco/.test(label)
      : /河南省/.test(label) && /开封市/.test(label) && /尉氏县/.test(label)
    if (!named) throw new Error('The Weather hero did not show the confirmed administrative area.')
    if (state.reverse !== 1 || state.all !== 0 || state.openMeteo < 1) {
      throw new Error('The supported forecast did not use one approved area lookup.')
    }
    if (state.search !== (variant === 'no-candidate' ? 2 : 0)) {
      throw new Error('The Xiaomi search exceeded or missed its expected gates.')
    }
    if (state.errors.length) throw new Error('A fallback flow logged a browser error.')
    await assertSafe(page, state)
    return { case: variant, areaVisible: named, reverse: state.reverse, xiaomiSearch: state.search, xiaomiForecast: state.all }
  } finally { await context.close() }
}

async function verifyPreferencesAndDenial(browser, baseUrl) {
  for (const preference of [null, 'openMeteo']) {
    const { context, page } = await createContext(browser, baseUrl, 390, 'zh-CN', { preference, permissionDenied: !preference })
    try {
      const state = await installRoutes(page)
      await page.goto(`${baseUrl}/settings`)
      const xiaomi = page.getByRole('radio', { name: /小米天气/ })
      await xiaomi.waitFor()
      if ((await xiaomi.isChecked()) !== (preference === null)) throw new Error('Wrong fresh or saved forecast preference.')
      await page.goto(`${baseUrl}/weather/cities`)
      await page.locator('[data-qa="weather-use-current-location"]').click()
      if (!preference) {
        await page.getByRole('alert').getByText(/位置权限被拒绝/).waitFor()
        if (state.reverse || state.search || state.all || state.openMeteo) throw new Error('Permission denial sent a weather request.')
      } else {
        await page.locator('[data-qa="xiaomi-current-location-continue"]').click()
        await completeCandidateConfirmation(page)
        const storedPreference = await page.evaluate(() => localStorage.getItem('lifeboard.weather.provider'))
        if (state.all !== 1 || storedPreference !== preference) throw new Error('One-time Xiaomi selection mutated the saved preference.')
      }
      if (state.errors.length) throw new Error('The preference flow logged a browser error.')
      await assertSafe(page, state)
    } finally { await context.close() }
  }
  return { freshDefaultXiaomi: true, savedPreferencePreserved: true, deniedNoLookup: true }
}

async function verifyCancelledResponse(browser, baseUrl) {
  const { context, page } = await createContext(browser, baseUrl, 390)
  const state = await installRoutes(page, { delayFirstReverse: true })
  try {
    await page.goto(`${baseUrl}/weather/cities`)
    const button = page.locator('[data-qa="weather-use-current-location"]')
    await button.click()
    await page.locator('[data-qa="xiaomi-current-location-continue"]').click()
    const deadline = Date.now() + 5000
    while (!state.releaseReverse && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 25))
    if (!state.releaseReverse) throw new Error('Expected a deferred first lookup.')
    await page.keyboard.press('Escape')
    await page.locator('[data-qa="xiaomi-current-location-dialog"]').waitFor({ state: 'hidden' })
    await context.setGeolocation({ latitude: 31.231, longitude: 121.471 })
    await button.click()
    await page.locator('[data-qa="xiaomi-current-location-continue"]').click()
    await completeCandidateConfirmation(page)
    state.releaseReverse()
    const label = await page.locator('#weather-hero-title').textContent()
    if (!label?.includes('黄浦区') || state.search !== 1 || state.all !== 1) throw new Error('A cancelled lookup replaced the fresh device area.')
    if (state.errors.length) throw new Error('Cancellation logged a browser error.')
    await assertSafe(page, state)
    return { lateResultIgnored: true }
  } finally {
    state.releaseReverse?.()
    await context.close()
  }
}

async function main() {
  const browser = await chromium.launch({ headless: true, ...(WINDOWS ? { channel: 'msedge' } : {}) })
  try {
    const externalBase = process.env.QA_BASE_URL
    const enabled = externalBase
      ? { url: new URL(externalBase).origin, stop: async () => {} }
      : await startPreview(runBuild(true))
    let output
    try {
      const widths = []
      for (const width of [390, 768, 1440]) widths.push(await verifyPrimaryFlow(browser, enabled.url, width))
      output = {
        widths,
        multiple: await verifyMultipleCandidates(browser, enabled.url),
        outsideChina: await verifyNamedOpenMeteo(browser, enabled.url, 'foreign'),
        unsupportedLanguage: await verifyNamedOpenMeteo(browser, enabled.url, 'language'),
        unmatched: await verifyNamedOpenMeteo(browser, enabled.url, 'no-candidate'),
        preferences: await verifyPreferencesAndDenial(browser, enabled.url),
        cancellation: await verifyCancelledResponse(browser, enabled.url),
      }
    } finally { await enabled.stop() }
    if (!externalBase) {
      const disabled = await startPreview(runBuild(false))
      try {
        output.flagDisabled = await verifyNamedOpenMeteo(browser, disabled.url, 'disabled')
      } finally { await disabled.stop() }
    }
    process.stdout.write(JSON.stringify({ status: 'passed', ...output }, null, 2) + '\n')
  } finally { await browser.close() }
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
})
