import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { preview } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const baseline = process.env.QA_HERO_HOME_BASELINE === '1'
const artifacts = path.join(root, '.qa/lifeboard-hero-home', baseline ? 'before' : 'after')
const outDir = path.resolve(root, process.env.QA_HERO_HOME_DIST ?? 'dist')
const variants = [
  { width: 320, height: 760, locale: 'en-US', colorScheme: 'light' },
  { width: 390, height: 844, locale: 'zh-CN', colorScheme: 'light' },
  { width: 390, height: 844, locale: 'zh-CN', colorScheme: 'dark' },
  { width: 768, height: 900, locale: 'en-US', colorScheme: 'dark' },
  { width: 1440, height: 1000, locale: 'en-US', colorScheme: 'light' },
  { width: 1440, height: 1000, locale: 'en-US', colorScheme: 'dark' },
]
await mkdir(artifacts, { recursive: true })
const server = await preview({ root, build: { outDir }, preview: { host: '127.0.0.1', port: 0 } })
let browser
try {
  const url = 'http://127.0.0.1:' + server.httpServer.address().port
  browser = await chromium.launch(process.platform === 'win32' ? { channel: 'msedge' } : {})
  const surfaces = {}
  for (const { width, height, locale, colorScheme } of variants) {
    const variant = [width, locale, colorScheme].join('-')
    const context = await browser.newContext({ viewport: { width, height }, locale, colorScheme, reducedMotion: 'reduce', serviceWorkers: 'block' })
    try {
      await context.route('**/*', (route) => {
        const requestUrl = new URL(route.request().url())
        return requestUrl.origin === url && !requestUrl.pathname.startsWith('/api/')
          ? route.continue()
          : route.abort()
      })
      const page = await context.newPage()
      const errors = []
      page.on('pageerror', (error) => errors.push(error.message))
      function checkPage() {
        return page.evaluate(() => ({
          theme: document.documentElement.dataset.theme,
          horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
        }))
      }
      await page.goto(url, { waitUntil: 'networkidle' })
      await page.locator('.landing-hero h1').waitFor()
      assert.deepEqual(await checkPage(), { theme: colorScheme, horizontalOverflow: false })
      const ctas = page.locator('.landing-hero__actions').getByRole('link')
      assert.deepEqual(await ctas.evaluateAll((anchors) => anchors.map((anchor) => anchor.getAttribute('href'))), ['/app', '/weather'])
      if (!baseline) {
        const card = page.locator('.landing-workspace-preview')
        assert.equal(await card.getAttribute('aria-hidden'), 'true')
        assert.equal(await card.locator('a, button, input, [tabindex], img').count(), 0)
        const bar = await card.evaluate((element) => {
          const { left, right, width: cardWidth } = element.getBoundingClientRect()
          const labelsFit = [...element.querySelectorAll('p')].every((item) => item.scrollWidth <= item.clientWidth + 1)
          return { left, right, cardWidth, labelsFit, background: getComputedStyle(element).backgroundColor }
        })
        assert.ok(bar.left >= 0 && bar.right <= width && bar.cardWidth >= 220 && bar.labelsFit, JSON.stringify(bar))
        if (width === 1440) surfaces[colorScheme] = bar.background
      }
      await page.screenshot({ path: path.join(artifacts, 'landing-' + variant + '.png') })
      await ctas.last().focus()
      await ctas.last().press('Enter')
      await page.waitForURL(url + '/weather')
      await page.goto(url, { waitUntil: 'networkidle' })
      await ctas.first().focus()
      await ctas.first().press('Enter')
      await page.waitForURL(url + '/app')
      await page.locator('#home-title').waitFor()
      assert.deepEqual(await checkPage(), { theme: colorScheme, horizontalOverflow: false })
      const rail = page.locator('.workspace-hero__rail')
      assert.equal(await rail.locator('dt').count(), 4)
      assert.equal(await rail.locator('dd').count(), 4)
      const dimensions = await rail.evaluate((element) => ({
        height: Math.round(element.getBoundingClientRect().height),
        columns: getComputedStyle(element).gridTemplateColumns.split(' ').length,
        labelsFit: [...element.querySelectorAll('dt, dd')].every((item) => item.scrollWidth <= item.clientWidth + 1),
      }))
      assert.equal(dimensions.columns, width <= 608 ? 2 : 4)
      assert.equal(dimensions.labelsFit, true)
      if (!baseline && width === 390) {
        assert.ok(dimensions.height <= 130, JSON.stringify(dimensions))
        const focusAction = await page.locator('.home-focus-empty a').boundingBox()
        assert.ok(focusAction && focusAction.y + focusAction.height <= height - 65, JSON.stringify(focusAction))
      }
      await page.screenshot({ path: path.join(artifacts, 'home-' + variant + '.png') })
      assert.deepEqual(errors, [])
      console.log(variant + ' Landing / Home, rail=' + dimensions.height + 'px')
    } finally {
      await context.close()
    }
  }
  if (!baseline) assert.notEqual(surfaces.light, surfaces.dark)
  console.log('PASS: ' + variants.length + ' viewport/locale/theme combinations; keyboard CTA navigation and no uncaught errors')
} finally {
  await browser?.close()
  await new Promise((resolve, reject) => server.httpServer.close((error) => error ? reject(error) : resolve()))
}
