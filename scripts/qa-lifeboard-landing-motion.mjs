import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const server = await createServer({ server: { host: '127.0.0.1', port: 4186, strictPort: false, watch: null } })
try {
  await server.listen()
  const { port } = server.httpServer.address()
  const origin = 'http://127.0.0.1:' + port
  const browser = await chromium.launch({
    ...(process.env.LIFEBOARD_QA_CHANNEL || process.platform === 'win32'
      ? { channel: process.env.LIFEBOARD_QA_CHANNEL || 'msedge' } : {}),
    headless: true,
  })
  try {
    for (const failImport of [true, false]) {
      const context = await browser.newContext({ viewport: { width: 1366, height: 900 } })
      try {
        const page = await context.newPage()
        const errors = []
        page.on('pageerror', (error) => errors.push(error.message))
        let release
        let requestSeen
        const importRequested = new Promise((resolve) => { requestSeen = resolve })
        const allowImport = new Promise((resolve) => { release = resolve })
        await page.route('**/*', async (route) => {
          const url = new URL(route.request().url())
          if (url.origin !== origin) return route.abort()
          if (/\/gsap\.js$/.test(url.pathname)) {
            requestSeen()
            await allowImport
            if (failImport) return route.abort()
          }
          return route.continue()
        })
        await page.goto(origin, { waitUntil: 'domcontentloaded' })
        await page.locator('[data-motion-state="loading"]').waitFor()
        await Promise.race([importRequested, new Promise((_, reject) => {
          const timer = setTimeout(() => reject(new Error('GSAP import was not intercepted')), 5000)
          timer.unref()
        })])
        if (failImport) {
          release()
          await page.locator('[data-motion-state="static"]').waitFor({ timeout: 5000 })
          assert.equal(await page.locator('.pin-spacer').count(), 0)
        } else {
          await page.setViewportSize({ width: 800, height: 900 })
          await page.locator('[data-motion-state="static"]').waitFor({ timeout: 5000 })
          await page.setViewportSize({ width: 1366, height: 900 })
          await page.locator('[data-motion-state="loading"]').waitFor({ timeout: 5000 })
          release()
          await page.locator('[data-motion-state="ready"]').waitFor({ timeout: 5000 })
          assert.equal(await page.locator('.pin-spacer').count(), 1)
          await page.emulateMedia({ reducedMotion: 'reduce' })
          await page.locator('[data-motion-state="static"]').waitFor({ timeout: 5000 })
          assert.equal(await page.locator('.pin-spacer').count(), 0, 'reduced motion reverts all active pins')
        }
        assert.deepEqual(errors, [])
      } finally {
        await context.close()
      }
    }
    console.log('Landing motion: failed import falls back; responsive import race and reduced-motion cleanup passed.')
  } finally {
    await browser.close()
  }
} finally {
  await server.close()
}
