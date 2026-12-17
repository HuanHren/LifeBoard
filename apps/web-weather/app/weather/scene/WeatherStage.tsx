'use client'

import { useLayoutEffect, useRef, type RefObject } from 'react'
import { createMobileWeatherForeground } from '../../../../../src/modules/weather/react/scene/mobileWeatherForeground'
import type { WeatherConfig, WeatherType } from '../../../../../src/modules/weather/react/weatherTypes'
import { type resolveWeatherVisual } from '../visualModel'
import CloudDeck from './CloudDeck'
import { createParticleField, rainAngle, type ParticleInput } from './particleField'
import { blendProgress, createQualityMeter, sceneBacking, sceneScroll, sceneStep } from './sceneDynamics'
import './weatherStage.css'

type Visual = ReturnType<typeof resolveWeatherVisual>

interface StageProps {
  weather: WeatherType
  config: WeatherConfig
  visual: Visual
  wind: number
  paused: boolean
  foregroundCanvas: RefObject<HTMLCanvasElement | null>
  onLightningStrike: () => void
}

function fogTexture(document: Document) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas
  let seed = 2134501
  const random = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32)
  for (let i = 0; i < 25; i++) {
    const x = random() * 256, y = 50 + random() * 156, radius = 28 + random() * 43
    const g = ctx.createRadialGradient(x, y, 0, x, y, radius)
    g.addColorStop(0, 'rgba(222,233,244,.20)')
    g.addColorStop(.48, 'rgba(218,230,244,.12)')
    g.addColorStop(1, 'rgba(218,230,244,0)')
    ctx.fillStyle = g
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2)
  }
  return canvas
}

function typeForForeground(props: StageProps) {
  const { visual, weather } = props
  if (visual.kind === 'rain') return 'rainy'
  if (visual.kind === 'snow') return weather === 'icy' ? 'icy' : 'snowy'
  if (visual.kind === 'hail') return 'hail'
  return null
}

export default function WeatherStage(props: StageProps) {
  const sky = useRef<HTMLDivElement>(null), current = useRef<HTMLCanvasElement>(null)
  const previous = useRef<HTMLDivElement>(null), oldCanvas = useRef<HTMLCanvasElement>(null)
  const latest = useRef(props)
  const wake = useRef<() => void>(() => {})
  useLayoutEffect(() => { latest.current = props; wake.current() }, [props])
  useLayoutEffect(() => {
    const root = sky.current, canvas = current.current, old = previous.current, oldFrame = oldCanvas.current
    const ctx = canvas?.getContext('2d')
    if (!root || !canvas || !old || !oldFrame || !ctx) return
    const host = root.closest<HTMLElement>('.wx-experience') ?? root
    const reduce = matchMedia('(prefers-reduced-motion: reduce)')
    const phone = matchMedia('(max-width: 767px)')
    const field = createParticleField()
    const meter = createQualityMeter()
    const layerFog = fogTexture(document)
    const hardware = navigator as Navigator & { deviceMemory?: number }
    const baseLow = (hardware.hardwareConcurrency > 0 && hardware.hardwareConcurrency <= 4) ||
      (hardware.deviceMemory !== undefined && hardware.deviceMemory <= 4)
    const args: ParticleInput = { kind: 'clear', intensity: 'light', wind: 0, temperature: 0, ratio: 1 }
    let downshift = false, id = 0, stopped = false, sizeDirty = true, scrollDirty = true
    let width = 0, height = 0, nowTime: number | undefined, elapsed = 0, lightningAt = -Infinity
    let sinceScene = 0, changeTime: number | null = null, scene = latest.current.visual.scene
    let kind = latest.current.visual.kind
    let foreground: ReturnType<typeof createMobileWeatherForeground> | undefined
    let foregroundType: WeatherType | null = null
    let foregroundLayer: HTMLCanvasElement | null = null

    function onWake() {
      if (!id && !stopped && !document.hidden) id = requestAnimationFrame(paint)
    }
    wake.current = onWake
    function invalidateSize() { sizeDirty = true; onWake() }
    function invalidateScroll() { scrollDirty = true; onWake() }

    function stopForeground(now: number) { foreground?.frame(now, latest.current.config, false) }
    function weatherForeground(now: number, moving: boolean, input: StageProps) {
      const target = phone.matches ? typeForForeground(input) : null
      const layer = target && input.foregroundCanvas.current
      if (!target || !layer) {
        foreground?.dispose(); foreground = undefined; foregroundLayer = null; foregroundType = null
        return
      }
      if (!moving) { stopForeground(now); return }
      if (foregroundType !== target || foregroundLayer !== layer) {
        foreground?.dispose()
        const dashboard = layer.closest<HTMLElement>('[data-qa="live-weather-root"]')
        foreground = dashboard ? createMobileWeatherForeground(layer, dashboard, target) : undefined
        foregroundType = target; foregroundLayer = layer
      }
      const forecast = input.config.particleCount > 0 ? input.config
        : { ...input.config, particleCount: input.visual.intensity === 'light' ? 90 : 190 }
      foreground?.frame(now, forecast, true)
    }

    function scroll() {
      const { scrim, heroOpacity, heroY, barOpacity } = sceneScroll(window.scrollY)
      host.style.setProperty('--wx-scroll-scrim', String(scrim))
      host.style.setProperty('--wx-hero-opacity', String(heroOpacity))
      host.style.setProperty('--wx-hero-y', heroY + 'px')
      host.style.setProperty('--wx-compact-opacity', String(barOpacity))
      scrollDirty = false
    }

    function backs(force = false) {
      const nextWidth = canvas!.clientWidth, nextHeight = canvas!.clientHeight
      if (nextWidth <= 0 || nextHeight <= 0) return false
      const sizing = sceneBacking(nextWidth, nextHeight, window.devicePixelRatio, baseLow || downshift)
      if (nextWidth !== width || nextHeight !== height) field.resize(nextWidth, nextHeight)
      width = nextWidth; height = nextHeight
      if (canvas!.width !== sizing.width) canvas!.width = sizing.width
      if (canvas!.height !== sizing.height) canvas!.height = sizing.height
      if (force || sizeDirty) root!.dataset.dpr = String(sizing.scale)
      sizeDirty = false
      return true
    }

    function settleFade() {
      changeTime = null
      old!.style.opacity = '0'
      if (oldFrame!.width > 1) oldFrame!.width = 1
    }

    function lightning(age: number) {
      if (age < 0 || age > .16) return
      const x = width * .68, y = height * .14
      ctx!.save()
      ctx!.globalAlpha = .33 * Math.sin(Math.PI * (age / .16))
      ctx!.strokeStyle = '#adc2fb'
      ctx!.lineWidth = 1.1
      ctx!.beginPath()
      ctx!.moveTo(x, y); ctx!.lineTo(x + 9, y + 18); ctx!.lineTo(x - 3, y + 27); ctx!.lineTo(x + 13, y + 48)
      ctx!.moveTo(x - 3, y + 27); ctx!.lineTo(x - 17, y + 36); ctx!.lineTo(x - 14, y + 47)
      ctx!.stroke()
      ctx!.restore()
    }

    function paint(now: number) {
      id = 0
      if (stopped || document.hidden) return
      const input = latest.current
      const moving = !input.paused && !reduce.matches
      const dt = moving ? sceneStep(nowTime, now) : 0
      if (moving && nowTime !== undefined) {
        const result = meter.push(now - nowTime)
        if (result !== downshift) { downshift = result; sizeDirty = true }
      }
      nowTime = moving ? now : undefined
      if (scrollDirty) scroll()
      if (sizeDirty && !backs(true)) { if (moving) onWake(); return }
      if (input.visual.scene !== scene || input.visual.kind !== kind) {
        if (moving && width && height) {
          old!.dataset.wxScene = scene
          const former = oldFrame!.getContext('2d')
          if (former) {
            oldFrame!.width = canvas!.width; oldFrame!.height = canvas!.height
            former.drawImage(canvas!, 0, 0)
          }
          old!.style.opacity = '1'
          changeTime = now
        } else settleFade()
        scene = input.visual.scene; kind = input.visual.kind; sinceScene = elapsed
        root!.dataset.weatherKind = kind
      }
      elapsed += dt
      args.kind = kind; args.intensity = input.visual.intensity; args.wind = input.wind
      args.temperature = input.config.temperature; args.ratio = !moving ? .42 : baseLow || downshift ? .65 : 1
      const ratio = args.ratio === 1 ? '1' : args.ratio === .65 ? '.65' : '.42'
      if (root!.dataset.particleRatio !== ratio) root!.dataset.particleRatio = ratio
      const scaleX = canvas!.width / width, scaleY = canvas!.height / height
      ctx!.setTransform(scaleX, 0, 0, scaleY, 0, 0)
      ctx!.clearRect(0, 0, width, height)
      if (kind === 'fog' || kind === 'haze' || kind === 'dust' || kind === 'sand') {
        ctx!.globalAlpha = kind === 'fog' ? .53 : .33
        const drift = Math.sin(elapsed * .07) * width * .13 * (input.wind < 0 ? -1 : 1)
        ctx!.drawImage(layerFog, -width * .22 + drift, -height * .12, width * 1.45, height * .76)
        ctx!.globalAlpha = .14
        ctx!.drawImage(layerFog, -width * .16 - drift, height * .19, width * 1.35, height * .82)
        ctx!.globalAlpha = 1
      }
      field.step(dt, args)
      field.draw(ctx!)
      if (moving && input.visual.thunder && elapsed - sinceScene > 3 && elapsed - lightningAt > 8) {
        lightningAt = elapsed
        input.onLightningStrike()
      }
      if (moving && input.visual.thunder) lightning(elapsed - lightningAt)
      if (changeTime !== null) {
        const t = blendProgress(now - changeTime)
        if (!moving || t >= 1) settleFade()
        else old!.style.opacity = String(1 - t)
      }
      weatherForeground(now, moving, input)
      if (moving && (changeTime !== null || input.visual.thunder || (kind !== 'clear' && kind !== 'cloud' && kind !== 'wind'))) onWake()
      else { nowTime = undefined; meter.reset() }
    }

    function onVisibility() {
      if (document.hidden) {
        if (id) cancelAnimationFrame(id)
        id = 0
        nowTime = undefined
        meter.reset()
        settleFade()
        stopForeground(performance.now())
      } else { sizeDirty = true; onWake() }
    }

    const observe = typeof ResizeObserver === 'function' ? new ResizeObserver(invalidateSize) : null
    observe?.observe(root)
    window.addEventListener('resize', invalidateSize, { passive: true })
    window.visualViewport?.addEventListener('resize', invalidateSize, { passive: true })
    window.addEventListener('scroll', invalidateScroll, { passive: true })
    document.addEventListener('visibilitychange', onVisibility)
    reduce.addEventListener('change', onWake)
    phone.addEventListener('change', invalidateSize)
    scroll()
    onWake()
    return () => {
      stopped = true; wake.current = () => {}
      if (id) cancelAnimationFrame(id)
      foreground?.dispose()
      observe?.disconnect()
      window.removeEventListener('resize', invalidateSize)
      window.visualViewport?.removeEventListener('resize', invalidateSize)
      window.removeEventListener('scroll', invalidateScroll)
      document.removeEventListener('visibilitychange', onVisibility)
      reduce.removeEventListener('change', onWake)
      phone.removeEventListener('change', invalidateSize)
      settleFade()
    }
  }, [])

  return <div ref={sky} className="wx-stage" aria-hidden="true" data-wx-scene={props.visual.scene}
    data-weather-kind={props.visual.kind} data-wx-rain-angle={rainAngle(props.wind, props.visual.intensity)}
    data-qa="react-weather-scene" data-scene-weather={props.weather}>
    <div className="wx-stage__sky wx-scene-backdrop" />
    <CloudDeck visual={props.visual} wind={props.wind} cover={props.config.cloudCover ?? .12} paused={props.paused} />
    <canvas ref={current} data-qa="react-weather-canvas" />
    <div ref={previous} className="wx-stage__previous" aria-hidden="true">
      <div className="wx-stage__sky wx-scene-backdrop" />
      <canvas width="1" height="1" ref={oldCanvas} />
    </div>
    <div className="wx-stage__scroll" />
  </div>
}
