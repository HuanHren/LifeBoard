import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const dist = fileURLToPath(new URL('../dist/', import.meta.url))
const root = resolve(dist)
const types = new Map([
  ['.html', 'text/html'], ['.js', 'text/javascript'], ['.css', 'text/css'],
  ['.svg', 'image/svg+xml'], ['.avif', 'image/avif'], ['.webp', 'image/webp'],
  ['.png', 'image/png'], ['.woff2', 'font/woff2'],
])
const keyboardOnly = process.argv.includes('--keyboard')
const todo = 'QA round-trip task'
const bookmark = 'QA round-trip bookmark'
const countdown = 'QA round-trip countdown'
const url = 'https://example.test/lifeboard-round-trip'
const qa = (name) => '[data-qa="' + name + '"]'

// Serve the existing production bundle on a random loopback port. Never use a
// user's app session or browser profile for this deliberately destructive test.
await readFile(resolve(root, 'index.html'))
const server = createServer(async (request, response) => {
  try {
    const path = new URL(request.url, 'http://127.0.0.1').pathname
    if (path.startsWith('/api/')) {
      response.writeHead(503, { 'Content-Type': 'application/json' }).end('{}')
      return
    }
    const file = resolve(root, '.' + path)
    if (file !== root && !file.startsWith(root + sep)) {
      response.writeHead(403).end()
      return
    }
    const target = extname(file) ? file : resolve(root, 'index.html')
    const contents = await readFile(target)
    response.writeHead(200, {
      'Content-Type': types.get(extname(target)) ?? 'application/octet-stream',
    }).end(contents)
  } catch {
    response.writeHead(404).end()
  }
})
await new Promise((resolve, reject) => {
  server.once('error', reject)
  server.listen(0, '127.0.0.1', resolve)
})
const base = 'http://127.0.0.1:' + server.address().port
let browser
try {
  browser = await chromium.launch({
    ...(process.env.QA_BROWSER_CHANNEL ? { channel: process.env.QA_BROWSER_CHANNEL } : {}),
  })
  const context = await browser.newContext({
    ...(keyboardOnly ? { viewport: { width: 390, height: 844 } } : {}),
    locale: 'en-US', acceptDownloads: true, reducedMotion: 'reduce', serviceWorkers: 'block',
  })
  await context.route('**/*', (route) =>
    new URL(route.request().url()).origin === base ? route.continue() : route.abort(),
  )
  const page = await context.newPage()
  page.setDefaultTimeout(8_000)
  const pageErrors = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  const visit = async (path, selector) => {
    await page.goto(base + path)
    await page.locator(selector).waitFor({ state: 'attached' })
  }
  const confirm = async () => {
    const dialog = page.locator(qa('settings-confirmation-dialog'))
    await dialog.waitFor()
    const acknowledgement = dialog.locator(qa('settings-confirmation-acknowledgement'))
    if (await acknowledgement.isVisible()) await acknowledgement.check()
    await dialog.locator(qa('settings-confirmation-confirm-button')).click()
    await dialog.waitFor({ state: 'hidden' })
  }
  const checkData = async (present) => {
    for (const [path, field, value] of [
      ['/todos', '#task-title', todo], ['/todos', '#task-title', countdown],
      ['/bookmarks', '#bookmark-title', bookmark],
    ]) {
      await visit(path, field)
      await page.reload()
      await page.locator(field).waitFor()
      if (path === '/todos') await page.getByRole('button', { name: /^All/ }).click()
      const match = page.getByText(value, { exact: true }).first()
      if (present) await match.waitFor()
      else assert.equal(await match.count(), 0, path + ' still contains cleared data')
    }
  }

  if (keyboardOnly) {
    await visit('/app', '.mobile-bottom-nav button[aria-controls="app-mobile-more"]')
    const menu = page.locator('.mobile-bottom-nav button[aria-controls="app-mobile-more"]')
    await menu.press('Enter')
    const panel = page.locator('#app-mobile-more')
    await panel.waitFor()
    const close = panel.locator('button').first()
    assert.ok(await close.evaluate((node) => node === document.activeElement), 'Mobile menu opening focus')
    await page.keyboard.press('Shift+Tab')
    assert.ok(await panel.evaluate((node) => node.contains(document.activeElement)), 'Mobile menu traps focus')
    await page.keyboard.press('Escape')
    await panel.waitFor({ state: 'hidden' })
    assert.ok(await menu.evaluate((node) => node === document.activeElement), 'Mobile menu Escape returns focus')
    console.log('PASS mobile menu open, focus trap, Escape and focus restoration')

    await context.route('https://geocoding-api.open-meteo.com/v1/search?**', (route) => route.fulfill({
      json: { results: [
        { id: 101, name: 'Testville', country: 'United States', admin1: 'Minnesota', latitude: 44.8, longitude: -93.4, timezone: 'America/Chicago' },
        { id: 102, name: 'Testville North', country: 'United States', admin1: 'Wisconsin', latitude: 45.2, longitude: -91.4, timezone: 'America/Chicago' },
      ] },
      headers: { 'access-control-allow-origin': '*' },
    }))
    await visit('/weather/cities', '#weather-city-search')
    const field = page.locator('#weather-city-search')
    await field.fill('Testville')
    await field.press('Enter')
    const options = page.locator('[data-weather-search-option]')
    await options.first().waitFor()
    assert.equal(await options.count(), 2)
    await field.press('ArrowDown')
    assert.ok(await options.first().evaluate((node) => node === document.activeElement), 'First result receives focus')
    await page.keyboard.press('End')
    assert.ok(await options.last().evaluate((node) => node === document.activeElement), 'End moves to last result')
    await page.keyboard.press('Escape')
    await options.first().waitFor({ state: 'hidden' })
    assert.ok(await field.evaluate((node) => node === document.activeElement), 'Escaping results should restore focus to input')
    console.log('PASS city search list keyboard navigation, dismissal and focus restoration')
  } else {
    await visit('/todos', '#task-title')
    await page.locator('#task-title').fill(todo)
    await page.locator('form').filter({ has: page.locator('#task-title') })
      .locator('[type=submit]').click()
    await page.getByRole('button', { name: /^All/ }).click()
    await page.getByText(todo, { exact: true }).first().waitFor()

    await page.getByRole('button', { name: 'Add countdown', exact: true }).first().click()
    await page.locator('#countdown-title-new').fill(countdown)
    const date = new Date()
    date.setDate(date.getDate() + 14)
    await page.locator('#countdown-date-new').fill(date.toISOString().slice(0, 10))
    await page.locator('form').filter({ has: page.locator('#countdown-title-new') })
      .locator('[type=submit]').click()
    await page.getByText(countdown, { exact: true }).first().waitFor()

    await visit('/bookmarks', '#bookmark-title')
    await page.locator('#bookmark-title').fill(bookmark)
    await page.locator('#bookmark-url').fill(url)
    await page.locator('form').filter({ has: page.locator('#bookmark-title') })
      .locator('[type=submit]').click()
    await page.getByText(bookmark, { exact: true }).first().waitFor()
    await checkData(true)

    await visit('/settings', 'input[type=file]')
    const exported = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Export LifeBoard data', exact: true }).click()
    const download = await exported
    const exportPath = await download.path()
    assert.ok(exportPath, 'Expected browser to save the backup')
    const contents = await readFile(exportPath)
    const parsed = JSON.parse(contents.toString('utf8'))
    assert.equal(parsed.format, 'lifeboard-backup')
    assert.ok(parsed.data.todos.payload.tasks.some((task) => task.title === todo))
    assert.ok(parsed.data.todos.payload.countdowns.some((item) => item.title === countdown))
    assert.ok(parsed.data.bookmarks.payload.bookmarks.some((item) => item.title === bookmark && item.url === url))

    await page.locator(qa('settings-clear-all-button')).click()
    await confirm()
    await checkData(false)

    await visit('/settings', 'input[type=file]')
    await page.locator('input[type=file]').setInputFiles({
      name: download.suggestedFilename(), mimeType: 'application/json', buffer: contents,
    })
    await page.getByRole('button', { name: 'Review replacement', exact: true }).click()
    await confirm()
    await checkData(true)
  }
  assert.deepEqual(pageErrors, [], 'Unexpected uncaught browser errors')
  if (!keyboardOnly) console.log('PASS: Todo, Countdown, and Bookmark survived reload, backup download, clear, restore, and final reload.')
} finally {
  await browser?.close()
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
}
