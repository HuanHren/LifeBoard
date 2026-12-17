import type { EffectParticle, WeatherEffectSimulationState } from './weatherEffectSimulation'

type Point = { x: number; y: number }
type Sprite = OffscreenCanvas
type TextureKind = 'cloud' | 'cloud-shadow' | 'fog' | 'dust' | 'sun' | 'moon'
const TAU = Math.PI * 2
const TEXTURE_SIZE = 128

type SkyAppearance = { night: number; cover: number; density: number; warm: number; wind: number }
type SkyBox = { x: number; y: number; width: number; height: number }
type Color = readonly [number, number, number]

const clamp01 = (value: number) => Math.max(0, Math.min(1, value))
const mix = (a: number, b: number, t: number) => a + (b - a) * t

function mixColor(day: Color, night: Color, ratio: number, alpha: number) {
  return 'rgba(' + day.map((v, i) => Math.round(mix(v, night[i] ?? v, ratio))).join(',') + ',' + alpha + ')'
}

function getSkyAppearance(state: WeatherEffectSimulationState): SkyAppearance {
  const { weather } = state
  const appearance = weather.appearance
  const type = weather.type
  const storm = type === 'thunderstorm'
  const rainy = type === 'rain' || storm || type === 'sleet' || type === 'hail'
  const fallbackCover = type === 'clear' ? .06 : type === 'partly-cloudy' ? .37
    : type === 'overcast' || storm ? .94 : rainy || type === 'snow' ? .75 : .46
  const fallbackDensity = type === 'clear' ? .14 : type === 'partly-cloudy' ? .32
    : weather.intensity * .42 + .36
  const cover = Math.max(storm ? .88 : rainy ? .63 : 0, clamp01(appearance?.cloudCover ?? fallbackCover))
  const density = Math.max(storm ? .84 : rainy ? .58 : 0, clamp01(appearance?.cloudDensity ?? fallbackDensity))
  const direction = (appearance?.windDirection ?? weather.windDirection) * Math.PI / 180
  const speed = appearance ? appearance.windSpeed : Math.min(1, weather.windSpeed / 20)
  return {
    night: appearance?.isNight ? 1 : 0,
    cover,
    density,
    warm: clamp01(((appearance?.temperature ?? 18) + 4) / 43),
    wind: -Math.sin(direction) * (4 + 40 * speed) + 2,
  }
}

function seeded(index: number) {
  const value = Math.sin(index * 127.1 + 311.7) * 43758.5453
  return value - Math.floor(value)
}

function ellipse(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
) {
  ctx.beginPath()
  ctx.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), 0, 0, TAU)
}

function texture(kind: TextureKind, variant: number): Sprite | null {
  if (typeof OffscreenCanvas === 'undefined') return null
  const canvas = new OffscreenCanvas(TEXTURE_SIZE, TEXTURE_SIZE)
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const palettes: Record<TextureKind, [string, string]> = {
    cloud: ['rgba(210,228,242,.22)', 'rgba(154,184,206,0)'],
    'cloud-shadow': ['rgba(55,73,103,.25)', 'rgba(43,63,88,0)'],
    fog: ['rgba(183,220,227,.19)', 'rgba(134,191,202,0)'],
    dust: ['rgba(224,163,100,.18)', 'rgba(202,140,74,0)'],
    sun: ['rgba(255,215,129,.65)', 'rgba(255,208,115,0)'],
    moon: ['rgba(166,198,235,.37)', 'rgba(144,174,230,0)'],
  }
  const [center, edge] = palettes[kind]
  const orb = kind === 'sun' || kind === 'moon'
  const clouds = kind === 'cloud' || kind === 'cloud-shadow'
  for (let i = 0; i < (orb ? 1 : 21); i += 1) {
    const n = i + variant * 137
    const x = orb ? 64 : 28 + seeded(n) * 72
    const y = orb ? 64 : (clouds ? 44 : 37) + seeded(n + 20) * (clouds ? 36 : 52)
    const radius = orb ? 63 : 14 + seeded(n + 51) * 17
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius)
    gradient.addColorStop(0, center)
    gradient.addColorStop(.48, kind === 'sun' ? 'rgba(255,218,164,.18)' : kind === 'moon' ? 'rgba(157,188,225,.09)' : center)
    gradient.addColorStop(1, edge)
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE)
  }
  return canvas
}

function drawPath(ctx: CanvasRenderingContext2D, points: readonly Point[]) {
  const first = points[0]
  if (!first) return
  ctx.moveTo(first.x, first.y)
  for (let i = 1; i < points.length; i += 1) {
    const point = points[i]
    if (point) ctx.lineTo(point.x, point.y)
  }
}

function drawParticle(ctx: CanvasRenderingContext2D, particle: EffectParticle) {
  const { x, y, radius } = particle
  ctx.globalAlpha = Math.max(0, Math.min(.68, particle.alpha))
  switch (particle.kind) {
    case 'rain':
    case 'sleet': {
      const dripping = particle.phase === 'dripping'
      ctx.strokeStyle = particle.kind === 'sleet' ? '#daeff9' : '#a9d9ef'
      ctx.lineWidth = Math.max(.6, radius * (dripping ? .9 : .7))
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x - Math.min(12, Math.max(-12, particle.vx * .026)),
        y - Math.max(dripping ? 2 : 5, Math.min(dripping ? 12 : 34, Math.abs(particle.vy) * .046)))
      ctx.stroke()
      if (dripping) {
        ctx.fillStyle = '#c4e9f5'
        ellipse(ctx, x, y, radius * .6, radius * .97)
        ctx.fill()
      }
      break
    }
    case 'snow':
      ctx.fillStyle = '#f8fcff'
      ellipse(ctx, x, y, radius, radius * .82)
      ctx.fill()
      break
    case 'hail':
      ctx.fillStyle = '#e7f4ff'
      ellipse(ctx, x, y, radius, radius)
      ctx.fill()
      ctx.globalAlpha *= .55
      ctx.strokeStyle = '#78add3'
      ctx.lineWidth = .7
      ctx.stroke()
      break
    case 'dust':
      ctx.fillStyle = '#e8b577'
      ellipse(ctx, x, y, radius * 1.24, radius * .64)
      ctx.fill()
      break
    case 'wind': {
      ctx.strokeStyle = '#c8e6e9'
      ctx.lineWidth = .95
      const span = Math.max(11, Math.min(38, 9 + Math.abs(particle.vx) * .13))
      const direction = particle.vx < 0 ? -1 : 1
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.quadraticCurveTo(x - span * .45 * direction, y + 5, x - span * direction, y + 1)
      ctx.stroke()
      break
    }
  }
}

/** A decorative renderer only: size/DPR, timesteps and all lifetime policy belong to the caller. */
export function createWeatherEffectRenderer() {
  const textures = new Map<string, Sprite | null>()
  let sky: SkyAppearance | undefined
  let previousTime = 0
  let cloudTravel = 0

  function getTexture(kind: TextureKind, variant: number) {
    const key = kind + ':' + variant
    if (!textures.has(key)) textures.set(key, texture(kind, variant))
    return textures.get(key)
  }

  function drawPuff(ctx: CanvasRenderingContext2D, kind: TextureKind, x: number, y: number, width: number, height: number, alpha: number, variant = 0) {
    ctx.globalAlpha = clamp01(alpha)
    const sprite = getTexture(kind, variant)
    if (sprite) {
      ctx.drawImage(sprite, x, y, width, height)
      return
    }
    // Gradients remain soft on platforms without OffscreenCanvas.
    ctx.save()
    ctx.translate(x + width / 2, y + height / 2)
    ctx.scale(width / 2, height / 2)
    const fallbackColors: Record<TextureKind, string> = {
      cloud: '#c1d7e7',
      'cloud-shadow': '#40546f',
      dust: '#dda775',
      fog: '#a9d9ea',
      sun: '#ffd781',
      moon: '#afc7e5',
    }
    const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
    gradient.addColorStop(0, fallbackColors[kind])
    gradient.addColorStop(1, 'transparent')
    ctx.fillStyle = gradient
    ctx.fillRect(-1, -1, 2, 2)
    ctx.restore()
  }

  function advanceSky(state: WeatherEffectSimulationState) {
    const target = getSkyAppearance(state)
    const dt = Math.max(0, Math.min(.08, state.elapsedSeconds - previousTime))
    previousTime = state.elapsedSeconds
    if (!sky || state.reducedMotion) sky = target
    else {
      const k = 1 - Math.exp(-dt * 2.6)
      sky = {
        night: mix(sky.night, target.night, k),
        cover: mix(sky.cover, target.cover, k),
        density: mix(sky.density, target.density, k),
        warm: mix(sky.warm, target.warm, k),
        wind: mix(sky.wind, target.wind, k),
      }
    }
    if (!state.reducedMotion) cloudTravel += dt * sky.wind
    return sky
  }

  function drawCelestial(
    ctx: CanvasRenderingContext2D, box: SkyBox, appearance: SkyAppearance,
    quality: WeatherEffectSimulationState['quality'], seed: number, time: number, emphasis: number,
  ) {
    const { x, y, width, height } = box
    const { night, cover } = appearance
    const celestialVisibility = 1 - Math.pow(cover, 1.6) * .94
    const moonAlpha = night * celestialVisibility * emphasis
    const sunAlpha = (1 - night) * celestialVisibility * emphasis
    const centerX = x + width * (.78 + seeded(seed + 15) * .13)
    const centerY = y + height * (.235 + seeded(seed + 4) * .11)
    const radius = Math.max(12, Math.min(39, width * .043, height * .1))
    if (moonAlpha > .025) {
      const stars = quality === 'low' ? 12 : quality === 'medium' ? 19 : 27
      for (let i = 0; i < stars; i += 1) {
        const n = i * 5 + seed
        const sx = x + width * (.29 + seeded(n + 431) * .69)
        const sy = y + height * (.04 + seeded(n + 832) * .56)
        const size = .55 + seeded(n + 231) * 1.04
        ctx.fillStyle = '#d7e8ff'
        ctx.globalAlpha = moonAlpha * (.25 + seeded(n + 51) * .38 + Math.sin(time * .49 + i) * .055)
        ellipse(ctx, sx, sy, size, size)
        ctx.fill()
      }
      drawPuff(ctx, 'moon', centerX - radius * 4, centerY - radius * 4, radius * 8, radius * 8, moonAlpha * .8)
      ctx.fillStyle = '#e1eaff'
      ctx.globalAlpha = moonAlpha * .82
      ellipse(ctx, centerX, centerY, radius, radius)
      ctx.fill()
      for (let i = 0; i < 5; i += 1) {
        const a = seeded(seed + 771 + i) * TAU
        const r = radius * (.2 + seeded(seed + 541 + i) * .38)
        ctx.globalAlpha = moonAlpha * (.15 + seeded(seed + 691 + i) * .15)
        ctx.fillStyle = '#a2b6cc'
        ellipse(ctx, centerX + Math.cos(a) * r, centerY + Math.sin(a) * r,
          radius * (.095 + seeded(seed + i) * .12), radius * .085)
        ctx.fill()
      }
    }
    if (sunAlpha > .025) {
      drawPuff(ctx, 'sun', centerX - radius * 4.5, centerY - radius * 4.5, radius * 9, radius * 9, sunAlpha * .85)
      ctx.globalAlpha = sunAlpha * .85
      ctx.fillStyle = '#fff0ba'
      ellipse(ctx, centerX, centerY, radius * .83, radius * .83)
      ctx.fill()
      ctx.globalAlpha = sunAlpha * .45
      ctx.fillStyle = '#fff7da'
      ellipse(ctx, centerX - radius * .11, centerY - radius * .11, radius * .6, radius * .6)
      ctx.fill()
      const count = quality === 'low' ? 8 : 16
      for (let i = 0; i < count; i += 1) {
        const n = seed + i * 11
        const mx = x + width * (.5 + seeded(n + 180) * .47) + Math.sin(time * .52 + i) * 8
        const my = y + height * (.19 + seeded(n + 252) * .64) + Math.cos(time * .43 + i) * 6
        ctx.globalAlpha = sunAlpha * (.17 + seeded(n + 13) * .32)
        ctx.fillStyle = '#ffe5ae'
        ellipse(ctx, mx, my, .5 + seeded(n + 269) * 1.4, .6 + seeded(n + 269))
        ctx.fill()
      }
    }
  }

  function drawCloudField(
    ctx: CanvasRenderingContext2D, box: SkyBox, appearance: SkyAppearance,
    quality: WeatherEffectSimulationState['quality'], seed: number, travel: number, emphasis: number,
  ) {
    const { x, y, width, height } = box
    const { cover, density, night } = appearance
    const layers = [0, 1, 2] as const
    const slots = quality === 'low' ? 3 : quality === 'medium' ? 4 : 5
    for (const layer of layers) {
      // Coverage changes how much sky geometry is occupied, not merely the tint.
      const layerLoad = Math.max(0, cover * 1.24 - layer * .12 - .035)
      const activePuffs = layerLoad * slots
      for (let i = 0; i < Math.min(slots, Math.ceil(activePuffs)); i += 1) {
        const n = seed + layer * 101 + i * 11
        const fraction = clamp01(activePuffs - i)
        const p = seeded(n)
        const variant = Math.floor(seeded(n + 43) * 4)
        const cloudWidth = width * ((.19 + layer * .098 + p * .185) * (1 + cover * .48))
        const cloudHeight = height * (.22 + layer * .066 + p * .15) * (.76 + density * .58)
        const margin = width * .04
        const period = width + cloudWidth + margin * 2
        const track = (i / slots + p * .17) * period + travel * (.21 + layer * .36)
        const mx = x + ((track % period + period) % period) - cloudWidth - margin
        const my = y + height * (-.085 + layer * .19 + p * .1)
        const light = (.21 + layer * .055) * fraction * (1 - density * .34) * (1 - night * .44)
        const shadow = (.05 + density * .38 + night * .07) * fraction
        drawPuff(ctx, 'cloud-shadow', mx + cloudWidth * .045, my + cloudHeight * .12,
          cloudWidth * 1.035, cloudHeight * (1 + density * .13), shadow * emphasis, variant)
        drawPuff(ctx, 'cloud', mx, my, cloudWidth, cloudHeight, light * emphasis, variant)
      }
    }
  }

  function drawAtmosphere(ctx: CanvasRenderingContext2D, state: WeatherEffectSimulationState, time: number) {
    const { width, height, weather, quality, reducedMotion } = state
    const current = advanceSky(state)
    const hero = state.cards.find(({ id }) => id === 'hero')
    const backdrop = hero ?? state.cards.find(({ id }) => id === 'city-setup' || id === 'provider-setup' || id === 'forecast-error')
    const box = backdrop ?? { x: width * .51, y: 0, width: width * .49, height: Math.min(height * .38, 205) }
    const emphasis = hero ? 1 : backdrop ? .56 : .27
    const seed = (state.visualSeed ?? 34123) & 0x7fff
    const travel = reducedMotion ? 0 : cloudTravel
    const night = current.night
    const cover = current.cover
    if (box.width >= 2 && box.height >= 2) {
      const { x, y, width: w, height: h } = box
      ctx.save()
      ctx.beginPath()
      if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, Math.min(25, w * .06, h * .2))
      else ctx.rect(x, y, w, h)
      ctx.clip()
      const skyField = ctx.createLinearGradient(x + w * .06, y, x + w * .89, y + h)
      const warmth = current.warm
      const top: Color = [mix(112, 106, warmth), mix(165, 179, warmth), mix(209, 223, warmth)]
      const horizon: Color = [mix(205, 255, warmth), mix(227, 211, warmth), mix(240, 163, warmth)]
      skyField.addColorStop(0, mixColor(top, [35, 58, 98], night, .04 * emphasis))
      skyField.addColorStop(.54, mixColor(top, [31, 57, 98], night, (.19 + cover * .08) * emphasis))
      skyField.addColorStop(1, mixColor(horizon, [84, 104, 149], night, (.35 - cover * .09) * emphasis))
      ctx.globalAlpha = 1
      ctx.fillStyle = skyField
      ctx.fillRect(x, y, w, h)
      drawCelestial(ctx, box, current, quality, seed, time, emphasis)
      drawCloudField(ctx, box, current, quality, seed, travel, emphasis)
      ctx.restore()
    }

    // Ambient carry outside the Hero is deliberately low-strength so data stands out.
    const { type, intensity } = weather
    if (type === 'clear') return
    const layers = quality === 'low' ? 3 : quality === 'medium' ? 5 : 7
    const kind: TextureKind = type === 'dust' ? 'dust' : type === 'fog' ? 'fog' : 'cloud'
    const vapor = kind !== 'cloud'
    const alpha = kind === 'dust' ? .17 + intensity * .13
      : kind === 'fog' ? .09 + state.fog * .21 : .035 + cover * .07
    for (let i = 0; i < layers; i += 1) {
      const p = seeded(seed + i + 321)
      const y = vapor ? height * (.04 + i * .86 / layers) : height * (-.16 + p * .46)
      const puffWidth = width * (vapor ? .91 : .58 + p * .22)
      const range = width + puffWidth * 1.1
      const offset = width * p * 2 + travel * (.35 + seeded(i + 99))
      drawPuff(ctx, kind,
        (offset % range + range) % range - puffWidth * 1.05,
        y + Math.sin(time * .19 + i) * height * .025,
        puffWidth, height * (vapor ? .3 : .4 + p * .14),
        alpha * (.9 + seeded(i + 56) * .32), i % 4)
    }
    if (vapor) {
      ctx.fillStyle = type === 'fog' ? '#b2d9e2' : '#c9955f'
      ctx.globalAlpha = type === 'fog' ? .022 + .06 * state.fog : .018 + .06 * intensity
      ctx.fillRect(0, 0, width, height)
    }
  }

  function traceSurface(ctx: CanvasRenderingContext2D, width: number, y: number, time: number, amplitude: number) {
    const steps = Math.max(1, Math.ceil(Math.min(90, width / 12)))
    for (let i = 0; i <= steps; i += 1) {
      const x = width * i / steps
      const v = y + (Math.sin(x * .024 + time * 2.25) * .7 + Math.sin(x * .051 - time * 1.35) * .3) * amplitude
      if (i === 0) ctx.moveTo(0, v)
      else ctx.lineTo(x, v)
    }
  }

  function drawWater(ctx: CanvasRenderingContext2D, state: WeatherEffectSimulationState, time: number) {
    const { width, height, quality, waterLevel } = state
    if (waterLevel <= .35) return
    const depth = Math.min(height, waterLevel)
    const y = height - depth
    const detail = quality === 'low' ? 8 : quality === 'medium' ? 13 : 19
    const wave = Math.min(5, depth * .22)
    ctx.save()
    ctx.beginPath()
    traceSurface(ctx, width, y, time, wave)
    ctx.lineTo(width, height)
    ctx.lineTo(0, height)
    ctx.closePath()
    ctx.clip()
    // Transparent color, not an opaque filter: forecast text and controls stay visible.
    const tint = ctx.createLinearGradient(0, y, 0, height)
    tint.addColorStop(0, 'rgba(123,221,230,.25)')
    tint.addColorStop(.09, 'rgba(100,200,218,.13)')
    tint.addColorStop(1, 'rgba(28,120,154,.28)')
    ctx.globalAlpha = 1
    ctx.fillStyle = tint
    ctx.fillRect(0, Math.max(0, y - wave), width, depth + wave)
    for (let i = 0; i < detail; i += 1) {
      const x = (seeded(i + 72) * width + time * (6 + i % 4)) % width
      const offsetY = ((seeded(i + 219) - time * (.048 + (i % 4) * .01)) % 1 + 1) % 1
      const bY = y + offsetY * depth
      const radius = .8 + seeded(i + 11) * 2.2
      ctx.globalAlpha = .25 * Math.min(1, depth / 28)
      ctx.strokeStyle = '#b8eef4'
      ctx.lineWidth = .75
      ellipse(ctx, x, bY, radius, radius * 1.1)
      ctx.stroke()
      ctx.globalAlpha = (.12 + .1 * (1 - offsetY)) * Math.min(1, depth / 45)
      ctx.lineWidth = .9
      const span = 16 + seeded(i + 507) * Math.min(100, width * .22)
      ctx.beginPath()
      ctx.moveTo(x - span, bY + 4)
      ctx.quadraticCurveTo(x - span * .27, bY - 8, x, bY)
      ctx.quadraticCurveTo(x + span * .42, bY + 7, x + span, bY - 2)
      ctx.stroke()
    }
    ctx.restore()

    ctx.globalAlpha = .54
    ctx.strokeStyle = '#a7eef2'
    ctx.lineWidth = depth > height * .8 ? 2 : 1.35
    ctx.beginPath()
    traceSurface(ctx, width, Math.max(2, y), time, wave)
    ctx.stroke()
    ctx.globalAlpha = .21
    ctx.strokeStyle = '#4ea6c3'
    ctx.beginPath()
    traceSurface(ctx, width, Math.max(4, y + 4), time + .2, wave)
    ctx.stroke()
  }

  function drawVortex(ctx: CanvasRenderingContext2D, state: WeatherEffectSimulationState, time: number) {
    const power = state.drainStrength
    if (!state.draining && power <= .01) return
    const radius = Math.min(116, Math.max(32, Math.min(state.width, state.height) * .19))
    const x = state.drainX
    const y = state.drainY
    const isDust = state.dustLevel > .01 && state.waterLevel < .5
    const tint = isDust ? '#a66e49' : '#377e9c'
    const highlight = isDust ? '#f5c18d' : '#a3e8ed'
    ctx.fillStyle = tint
    ctx.globalAlpha = power * .16
    ellipse(ctx, x, y, radius * .48, radius * .16)
    ctx.fill()
    const streams = state.quality === 'low' ? 3 : 5
    for (let j = 0; j < streams; j += 1) {
      ctx.beginPath()
      for (let i = 0; i <= 25; i += 1) {
        const progress = i / 25
        const angle = progress * TAU * 1.38 + j / streams * TAU + time * 2.4
        const r = radius * Math.pow(1 - progress, 1.25)
        const sx = x + Math.cos(angle) * r
        const sy = y + Math.sin(angle) * r * .42
        if (i === 0) ctx.moveTo(sx, sy)
        else ctx.lineTo(sx, sy)
      }
      ctx.strokeStyle = j % 2 === 0 ? highlight : tint
      ctx.globalAlpha = power * (j % 2 === 0 ? .37 : .25)
      ctx.lineWidth = j % 2 === 0 ? 1.5 : 1
      ctx.stroke()
    }
    for (let j = 0; j < streams * 2; j += 1) {
      const f = ((seeded(j + 455) - time * .52) % 1 + 1) % 1
      const a = f * TAU * 1.85 + j + time * .9
      const r = radius * f
      ctx.globalAlpha = power * (.42 - f * .23)
      ctx.strokeStyle = highlight
      ellipse(ctx, x + Math.cos(a) * r, y + Math.sin(a) * r * .41, 1.1 + f * 2.2, 1.2 + f * 1.2)
      ctx.stroke()
    }
  }

  function drawSettledMaterial(ctx: CanvasRenderingContext2D, state: WeatherEffectSimulationState) {
    const { width, height, snowLevel, dustLevel, quality } = state
    const steps = quality === 'low' ? 22 : 34
    if (snowLevel > .35 || dustLevel > .01) {
      const isSnow = snowLevel > .35
      const depth = Math.min(36, isSnow ? snowLevel : dustLevel * 16)
      const y = height - depth
      ctx.fillStyle = isSnow ? '#dceef7' : '#d0a478'
      ctx.globalAlpha = isSnow ? .29 : .21
      ctx.beginPath()
      ctx.moveTo(0, height)
      for (let i = 0; i <= steps; i += 1) {
        ctx.lineTo(width * i / steps, y + seeded(i + 411) * Math.min(8, depth * .32))
      }
      ctx.lineTo(width, height)
      ctx.fill()
      ctx.fillStyle = isSnow ? '#f3faff' : '#ebb27a'
      for (let i = 0; i < steps * 2; i += 1) {
        const radius = .5 + seeded(i + 360) * 1.5
        const x = width * seeded(i + 382)
        const sy = y + seeded(i + 610) * depth
        ctx.globalAlpha = .15 + seeded(i + 609) * .28
        ellipse(ctx, x, sy, radius, radius * .64)
        ctx.fill()
      }
    }
    for (const deposit of state.snowDrifts) {
      ctx.globalAlpha = Math.min(.55, deposit.alpha)
      ctx.fillStyle = '#e2f2fa'
      ellipse(ctx, deposit.x, deposit.y, deposit.radius, Math.max(.7, deposit.radius * .23))
      ctx.fill()
      ctx.globalAlpha *= .55
      ctx.fillStyle = '#ffffff'
      for (let i = 0; i < 3; i += 1) {
        const dx = (seeded(deposit.id * 7 + i) * 2 - 1) * deposit.radius * .8
        const dy = seeded(deposit.id * 5 + i) * deposit.radius * .14
        ellipse(ctx, deposit.x + dx, deposit.y - dy, 1.1, .75)
        ctx.fill()
      }
    }
    for (const deposit of state.dustDeposits) {
      ctx.globalAlpha = Math.min(.46, deposit.alpha)
      ctx.fillStyle = '#c4915b'
      ellipse(ctx, deposit.x, deposit.y, deposit.radius, Math.max(.65, deposit.radius * .19))
      ctx.fill()
    }
    for (const stone of state.hailstones) {
      ctx.globalAlpha = Math.min(.7, stone.alpha)
      ctx.fillStyle = '#dcecff'
      ellipse(ctx, stone.x, stone.y, stone.radius, stone.radius * .77)
      ctx.fill()
      ctx.strokeStyle = '#87b3d5'
      ctx.lineWidth = .7
      ctx.stroke()
    }
  }

  function drawImpact(ctx: CanvasRenderingContext2D, state: WeatherEffectSimulationState) {
    for (const scar of state.fractures) {
      const card = state.cards.find(({ id }) => id === scar.cardId)
      const amount = Math.max(0, Math.min(1, scar.alpha))
      if (!card || amount <= .005) continue
      ctx.save()
      ctx.beginPath()
      ctx.rect(card.x, card.y, card.width, card.height)
      ctx.clip()
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.strokeStyle = '#1a171e'
      ctx.globalAlpha = .38 * amount
      ctx.lineWidth = 1.7
      ctx.beginPath()
      for (const branch of scar.paths) drawPath(ctx, branch)
      ctx.stroke()
      // A shallow warm/cool edge suggests a surface crack, not movement of the card itself.
      ctx.translate(.7, .85)
      ctx.strokeStyle = '#edc3a6'
      ctx.globalAlpha = .22 * amount
      ctx.lineWidth = .65
      ctx.beginPath()
      for (const branch of scar.paths) drawPath(ctx, branch)
      ctx.stroke()
      ctx.fillStyle = '#5b4c54'
      ctx.globalAlpha = .15 * amount
      ellipse(ctx, scar.x, scar.y, 10 + amount * 5, 3 + amount * 3)
      ctx.fill()
      ctx.restore()
    }
    if (state.reducedMotion) return
    for (const strike of state.strikes) {
      const card = state.cards.find(({ id }) => id === strike.cardId)
      if (!card) continue
      ctx.save()
      ctx.beginPath()
      ctx.rect(card.x, card.y, card.width, card.height)
      ctx.clip()
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.strokeStyle = '#879db8'
      ctx.lineWidth = 4
      ctx.globalAlpha = Math.min(.26, Math.max(0, strike.alpha) * .29)
      ctx.beginPath()
      for (const branch of strike.paths) drawPath(ctx, branch)
      ctx.stroke()
      ctx.strokeStyle = '#dbe8f8'
      ctx.globalAlpha = Math.min(.54, Math.max(0, strike.alpha) * .59)
      ctx.lineWidth = 1.15
      ctx.stroke()
      ctx.restore()
    }
  }

  function drawWetDetails(ctx: CanvasRenderingContext2D, state: WeatherEffectSimulationState) {
    for (const bead of state.beads) {
      ctx.globalAlpha = Math.min(.55, bead.alpha)
      ctx.fillStyle = '#a7daee'
      ellipse(ctx, bead.x, bead.y, bead.radius, bead.radius * .72)
      ctx.fill()
      ctx.globalAlpha *= .58
      ctx.fillStyle = '#f3fbff'
      ellipse(ctx, bead.x - bead.radius * .23, bead.y - bead.radius * .18, bead.radius * .38, bead.radius * .22)
      ctx.fill()
    }
    if (state.reducedMotion) return
    for (const ripple of state.ripples) {
      const progress = ripple.life > 0 ? Math.min(1, ripple.age / ripple.life) : 1
      const radius = ripple.radius * (.32 + progress * .68)
      ctx.globalAlpha = Math.min(.47, ripple.alpha) * (1 - progress * .7)
      ctx.strokeStyle = '#c5e9f1'
      ctx.lineWidth = .85
      ellipse(ctx, ripple.x, ripple.y, Math.max(.3, radius), Math.max(.4, radius * .24))
      ctx.stroke()
    }
  }

  function drawStillPrecipitation(ctx: CanvasRenderingContext2D, state: WeatherEffectSimulationState) {
    const { width, height, quality, weather, visualSeed } = state
    const { type, appearance } = weather
    const kind = type === 'thunderstorm' ? 'rain' : type
    if (kind !== 'rain' && kind !== 'snow' && kind !== 'sleet' && kind !== 'hail' && kind !== 'dust' && kind !== 'wind') return
    const strength = kind === 'rain' ? appearance?.rainRate
      : kind === 'snow' ? appearance?.snowRate
        : kind === 'sleet' ? Math.max(appearance?.rainRate ?? 0, appearance?.snowRate ?? 0)
          : kind === 'hail' ? appearance?.hailRate : kind === 'dust' ? appearance?.dustRate : appearance?.windSpeed
    const cap = quality === 'low' ? 12 : quality === 'medium' ? 18 : 26
    const count = Math.round(cap * (.31 + .69 * clamp01(strength ?? weather.intensity)))
    for (let i = 0; i < count; i += 1) {
      const n = (visualSeed & 0x7fff) + i * 7
      const x = width * (.05 + seeded(n + 621) * .91)
      const y = height * (.055 + seeded(n + 751) * .86)
      const r = .58 + seeded(n + 318) * 1.08
      ctx.globalAlpha = .11 + seeded(n + 103) * .25
      if (kind === 'rain' || (kind === 'sleet' && i % 2 === 0) || kind === 'wind') {
        ctx.strokeStyle = kind === 'wind' ? '#a4cdd4' : '#99cde5'
        ctx.lineWidth = Math.min(1.1, r * .7)
        ctx.beginPath()
        ctx.moveTo(x, y)
        ctx.lineTo(x - r * (kind === 'wind' ? 7 : 1.7), y + r * (kind === 'wind' ? .7 : 6.9))
        ctx.stroke()
      } else {
        ctx.fillStyle = kind === 'dust' ? '#dbac73' : '#e5f4fd'
        ellipse(ctx, x, y, r * (kind === 'hail' ? 1.35 : 1), r * (kind === 'dust' ? .62 : .84))
        ctx.fill()
        if (kind === 'hail') {
          ctx.strokeStyle = '#88b1d5'
          ctx.lineWidth = .7
          ctx.stroke()
        }
      }
    }
  }

  function render(ctx: CanvasRenderingContext2D, state: WeatherEffectSimulationState) {
    const { width, height } = state
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return
    const time = state.reducedMotion ? 0 : state.elapsedSeconds
    ctx.save()
    try {
      ctx.globalAlpha = 1
      ctx.globalCompositeOperation = 'source-over'
      ctx.clearRect(0, 0, width, height)
      ctx.beginPath()
      ctx.rect(0, 0, width, height)
      ctx.clip()
      ctx.lineCap = 'round'
      drawAtmosphere(ctx, state, time)
      drawSettledMaterial(ctx, state)
      drawWater(ctx, state, time)
      drawWetDetails(ctx, state)
      if (!state.reducedMotion) {
        for (const particle of state.particles) drawParticle(ctx, particle)
        drawVortex(ctx, state, time)
      } else drawStillPrecipitation(ctx, state)
      drawImpact(ctx, state)
    } finally {
      ctx.restore()
    }
  }

  return {
    render,
    dispose() { textures.clear() },
  }
}
