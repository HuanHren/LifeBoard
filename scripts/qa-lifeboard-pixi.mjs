import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const server = await createServer({ server: { host: '127.0.0.1', port: 4179, strictPort: false, watch: null } })
await server.listen()
const { port } = server.httpServer.address()
const origin = 'http://127.0.0.1:' + port
const browser = await chromium.launch({
  ...(process.env.LIFEBOARD_QA_CHANNEL || process.platform === 'win32'
    ? { channel: process.env.LIFEBOARD_QA_CHANNEL || 'msedge' }
    : {}),
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})
try {
  const componentUrl = '/src/modules/weather/renderers/pixi/WeatherPixiLayer.vue'
  for (const initiallyReady of [false, true]) {
    const context = await browser.newContext({ viewport: { width: 1120, height: 800 } })
    try {
      const page = await context.newPage()
      const errors = []
      page.on('pageerror', (error) => errors.push(error.message))
      const vueResponse = await page.request.get(origin + '/src/main.ts')
      assert.equal(vueResponse.ok(), true)
      const vueUrl = (await vueResponse.text()).match(/from\s+"([^"]*\/vue\.js(?:\?[^"]+)?)"/)?.[1]
      assert.ok(vueUrl, 'Vite must provide the same optimized Vue module to both the harness and component')
      await page.route('**/qa-pixi-runtime.html', (route) => route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><html lang="en"><meta charset="utf-8"><title>Pixi runtime QA</title>
          <div id="mount" style="position:relative;width:480px;height:260px"></div><div style="height:180vh"></div>
          <script type="module">
            import { createApp, h, shallowRef } from "${vueUrl}"
            import Layer from "${componentUrl}"
            window.webglProbes = 0
            const getContext = HTMLCanvasElement.prototype.getContext
            HTMLCanvasElement.prototype.getContext = function (name, ...args) {
              if (name === 'webgl2' && args.length === 0) window.webglProbes += 1
              return getContext.call(this, name, ...args)
            }
            const imageElement = shallowRef(null)
            const visualKey = shallowRef('partly-cloudy-day')
            const image = document.createElement('canvas')
            image.width = 300
            image.height = 150
            const ctx = image.getContext('2d')
            ctx.fillStyle = '#c5d5dd'
            ctx.fillRect(0, 0, 300, 150)
            async function makePoster() {
              const poster = new Image()
              poster.src = image.toDataURL()
              await poster.decode()
              return poster
            }
            const poster = await makePoster()
            if (${initiallyReady}) imageElement.value = poster
            const app = createApp({ render: () => h(Layer, { enabled: true, imageElement: imageElement.value, visualKey: visualKey.value }) })
            app.mount('#mount')
            window.qa = {
              ready: () => { imageElement.value = poster },
              change: () => { visualKey.value = 'partly-cloudy-night' },
              unmount: () => app.unmount(),
            }
          </script></html>`,
      }))
      await page.goto(origin + '/qa-pixi-runtime.html')
      await page.waitForFunction(() => window.qa)
      if (!initiallyReady) {
        await page.waitForFunction(() => window.__lifeboardWeatherSceneRuntimeDebug?.snapshot().currentGeneration === 0)
        assert.equal(await page.evaluate(() => window.webglProbes), 0)
        await page.evaluate(() => window.qa.ready())
      }
      await page.waitForFunction(() => document.querySelector('.weather-pixi-layer canvas'))
      const snapshot = () => page.evaluate(() => ({ ...window.__lifeboardWeatherSceneRuntimeDebug.snapshot(), webglProbes: window.webglProbes }))
      const initial = await snapshot()
      assert.equal(initial.webglProbes, 1, 'one WebGL capability probe for the first ready scene')
      assert.equal(initial.applicationCreateCount, 1, 'one Pixi application for the first ready scene')
      assert.equal(initial.canvasCount, 1)
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
      await page.waitForFunction(() => window.__lifeboardWeatherSceneRuntimeDebug.snapshot().pauseCount > 0, undefined, { timeout: 5000 })
      const offscreen = await snapshot()
      assert.equal(offscreen.applicationCreateCount, 1, 'offscreen pause retains the renderer')
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.waitForFunction((count) => window.__lifeboardWeatherSceneRuntimeDebug.snapshot().resumeCount > count, offscreen.resumeCount, { timeout: 5000 })
      await page.evaluate(() => window.qa.change())
      await page.waitForFunction(() => {
        const info = window.__lifeboardWeatherSceneRuntimeDebug?.snapshot()
        return info?.sceneBuildCount === 2 && info.canvasCount === 1
      })
      const changed = await snapshot()
      assert.equal(changed.webglProbes, 2, 'one extra WebGL capability probe after scene switch')
      assert.equal(changed.applicationCreateCount, 2, 'one extra Pixi application after scene switch')
      assert.equal(changed.applicationDestroyCount, 1)
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.waitForFunction(() => window.__lifeboardWeatherSceneRuntimeDebug.snapshot().tickerCallbackCount === 0)
      assert.equal((await snapshot()).applicationCount, 0, 'reduced motion releases rather than merely pauses Pixi')
      await page.evaluate(() => window.qa.unmount())
      const released = await snapshot()
      assert.equal(released.canvasCount, 0)
      assert.equal(released.applicationCount, 0)
      assert.equal(released.tickerCallbackCount, 0)
      assert.deepEqual(errors, [])
      console.log(JSON.stringify({ initiallyReady, first: initial.applicationCreateCount, switched: changed.applicationCreateCount, finalLive: released.applicationCount, pageErrors: errors }))
    } finally {
      await context.close()
    }
  }
} finally {
  await browser.close()
  await server.close()
}
