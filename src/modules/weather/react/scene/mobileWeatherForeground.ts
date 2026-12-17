import type { WeatherConfig, WeatherType } from '../weatherTypes'

type Point = { x: number; y: number }
type Box = Point & { width: number; height: number }
type Kind = 'card' | 'button'
type Roof = Box & { kind: Kind }
type DropKind = 'rain' | 'snow' | 'hail'

const COLLIDERS = '[data-weather-foreground-collider="card"], [data-weather-foreground-collider="button"]'
const PROTECTED = '[data-weather-foreground-protect]'
const TAU = Math.PI * 2
const MAX_PIXELS = 1_350_000
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value))
const sumScale = (value: number | undefined) => Number.isFinite(value) ? Math.max(0, value ?? 0) : 0
const PRECIPITATING = new Set<WeatherType>(['rainy', 'snowy', 'hail', 'icy'])

export function foregroundParcelCount(weather: WeatherType, config: WeatherConfig) {
  if (!PRECIPITATING.has(weather)) return 0
  const rain = sumScale(config.particleCount)
  const hail = sumScale(config.hailCount)
  if (weather === 'hail') return Math.round(Math.min(36, rain * .23 + hail * .45))
  return Math.round(Math.min(60, rain * (weather === 'rainy' ? .42 : weather === 'snowy' ? .34 : .25)))
}

export function measureForegroundBacking(width: number, height: number, dpr: number) {
  if (!(width > 0 && height > 0) || !Number.isFinite(width) || !Number.isFinite(height)) return { width: 1, height: 1 }
  const useful = Number.isFinite(dpr) ? Math.max(1, Math.min(1.5, dpr)) : 1
  const scale = Math.min(useful, Math.sqrt(MAX_PIXELS / (width * height)))
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) }
}

export function projectForegroundBead(box: Box, u: number, v: number): Point {
  return { x: box.x + box.width * u, y: box.y + box.height * v }
}

export function collideForegroundTop<T extends Roof>(before: Point, after: Point, roofs: readonly T[]) {
  if (!(after.y > before.y)) return null
  let hit: { card: T; x: number; y: number; t: number } | null = null
  for (const card of roofs) {
    if (card.width <= 0 || card.height <= 0 || card.y < before.y || card.y > after.y) continue
    const t = (card.y - before.y) / (after.y - before.y)
    const x = before.x + (after.x - before.x) * t
    if (x < card.x || x > card.x + card.width || hit && (hit.t < t || (hit.t === t && hit.card.kind === 'button'))) continue
    hit = { card, x, y: card.y, t }
  }
  return hit
}

type Drop = Point & { vx: number; vy: number; speed: number; size: number; shade: number; kind: DropKind; phase: number }
type Bead = { u: number; v: number; size: number; age: number; life: number; slide: number }
type Splash = { u: number; age: number; direction: number; style: number }
type Track = Roof & { node: HTMLElement; seen: boolean; settled: Bead[]; ripples: Splash[]; snow: number[]; seedBudget: number }

function ellipse(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, rotation = 0) {
  ctx.beginPath()
  ctx.ellipse(x, y, Math.max(.1, rx), Math.max(.1, ry), rotation, 0, TAU)
}

function createSeed() {
  let value = 0x6d35c84f
  return () => {
    value ^= value << 13
    value ^= value >>> 17
    value ^= value << 5
    return (value >>> 0) / 4294967296
  }
}

function intersects(box: Box, width: number, height: number, halo = 0) {
  return box.y + box.height >= -halo && box.y <= height + halo && box.x + box.width >= -halo && box.x <= width + halo
}

/** Transparent mobile weather pass. Its caller owns the existing scene clock. */
export function createMobileWeatherForeground(canvas: HTMLCanvasElement, root: HTMLElement, weather: WeatherType) {
  const ctx = canvas.getContext('2d')
  const view = canvas.ownerDocument.defaultView
  if (!ctx || !view) return { frame() {}, dispose() {} }

  const mobile = view.matchMedia('(max-width: 767px)')
  const reduced = view.matchMedia('(prefers-reduced-motion: reduce)')
  const random = createSeed()
  const tracks = new Map<HTMLElement, Track>()
  const drops: Drop[] = []
  let visible: Track[] = []
  let exclusion: Box[] = []
  let clipping: Path2D[] = []
  let width = 0
  let height = 0
  let geometryDirty = true
  let structureDirty = true
  let hasFrame = false
  let last: number | undefined
  let elapsed = 0
  let disposed = false

  function invalidate() { geometryDirty = true }
  function invalidateStructure() { structureDirty = true; invalidate() }
  const resize = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(invalidate) : null
  const changes = typeof MutationObserver !== 'undefined' ? new MutationObserver(invalidateStructure) : null
  resize?.observe(canvas)
  resize?.observe(root)
  changes?.observe(root, { subtree: true, childList: true, attributes: true,
    attributeFilter: ['data-weather-foreground-collider', 'data-weather-foreground-protect', 'open', 'hidden'] })

  function viewportBox(node: HTMLElement, origin: DOMRect): Box {
    const box = node.getBoundingClientRect()
    return { x: box.left - origin.left, y: box.top - origin.top, width: box.width, height: box.height }
  }

  let protection: HTMLElement[] = []
  const watchedProtectors = new Set<HTMLElement>()
  function reconcile() {
    structureDirty = false
    const found = new Set(root.querySelectorAll<HTMLElement>(COLLIDERS))
    for (const [node] of tracks) {
      if (found.has(node)) continue
      if (!watchedProtectors.has(node)) resize?.unobserve(node)
      tracks.delete(node)
    }
    for (const node of found) {
      const kind = node.getAttribute('data-weather-foreground-collider') === 'button' ? 'button' : 'card'
      const current = tracks.get(node)
      if (current) {
        current.kind = kind
        continue
      }
      tracks.set(node, { node, kind, x: 0, y: 0, width: 0, height: 0,
        seen: false, settled: [], ripples: [], snow: Array<number>(12).fill(0), seedBudget: 0 })
      resize?.observe(node)
    }
    protection = [...root.querySelectorAll<HTMLElement>(PROTECTED)]
    const protectSet = new Set(protection)
    for (const node of watchedProtectors) {
      if (protectSet.has(node)) continue
      if (!tracks.has(node)) resize?.unobserve(node)
      watchedProtectors.delete(node)
    }
    for (const node of protectSet) {
      if (watchedProtectors.has(node)) continue
      watchedProtectors.add(node)
      resize?.observe(node)
    }
  }

  function measure() {
    geometryDirty = false
    if (structureDirty) reconcile()
    const origin = canvas.getBoundingClientRect()
    width = origin.width
    height = origin.height
    if (!(width > 0 && height > 0)) return
    const backing = measureForegroundBacking(width, height, view!.devicePixelRatio)
    if (backing.width !== canvas.width) canvas.width = backing.width
    if (backing.height !== canvas.height) canvas.height = backing.height
    visible = []
    for (const track of tracks.values()) {
      Object.assign(track, viewportBox(track.node, origin))
      if (track.width < 6 || track.height < 8 || !intersects(track, width, height, 14)) continue
      visible.push(track)
    }
    exclusion = protection.map((node) => viewportBox(node, origin)).filter((box) =>
      box.width > 0 && box.height > 0 && intersects(box, width, height))
    // Separate holes intersect one another, so overlapping protected titles never cancel by parity.
    clipping = typeof Path2D === 'undefined' ? [] : exclusion.map((box) => {
      const path = new Path2D()
      path.rect(0, 0, width, height)
      path.rect(box.x - 3, box.y - 3, box.width + 6, box.height + 6)
      return path
    })
  }

  function wipe() {
    if (hasFrame) {
      ctx!.setTransform(1, 0, 0, 1, 0, 0)
      ctx!.clearRect(0, 0, canvas.width, canvas.height)
    }
    hasFrame = false
  }

  function restartActivity() { suspend() }
  mobile.addEventListener('change', restartActivity)
  reduced.addEventListener('change', restartActivity)
  view.addEventListener('scroll', invalidate, { capture: true, passive: true })
  view.addEventListener('resize', invalidate, { passive: true })
  view.visualViewport?.addEventListener('resize', invalidate, { passive: true })
  view.visualViewport?.addEventListener('scroll', invalidate, { passive: true })

  function release(drop: Drop, duringFirstFrame: boolean) {
    const n = random()
    drop.kind = weather === 'snowy' ? 'snow' : weather === 'icy' ? (n > .65 ? 'hail' : 'snow')
      : weather === 'hail' && n > .34 ? 'hail' : 'rain'
    drop.x = random() * (width + 30) - 15
    drop.y = duringFirstFrame ? random() * height : -8 - random() * 36
    // A near-camera portion enters view lower than the distant sheet. Its
    // actual swept path can reach a nested button below its enclosing card.
    if (!duringFirstFrame && random() < .18) {
      const button = visible.find((track) => track.kind === 'button' && track.y > 20 && track.y < height - 4)
      if (button) {
        drop.x = button.x + button.width * forSide()
        drop.y = button.y - (5 + random() * 34)
      }
    }
    drop.speed = random()
    drop.vx = 0
    drop.vy = 0
    drop.size = .55 + random() * (drop.kind === 'rain' ? .6 : drop.kind === 'hail' ? 1.6 : 1.25)
    drop.shade = random()
    drop.phase = random() * TAU
  }

  function addBead(track: Track, u: number, v: number, natural: boolean) {
    const max = track.kind === 'button' ? 15 : 10
    if (track.settled.length >= max) track.settled.splice(0, 1)
    track.settled.push({ u, v, size: .65 + random() * (track.kind === 'button' ? 1.7 : 1.23),
      age: natural ? .2 : .33 + random() * .9, life: 6 + random() * 11, slide: random() > .64 ? .13 + random() * .3 : 0 })
  }

  function seedWetRails(track: Track, strength: number, dt: number, frozen: boolean) {
    if (!track.seen) {
      track.seen = true
      const wetButton = weather === 'rainy' && track.kind === 'button'
      const initial = wetButton ? 9 : track.kind === 'button' ? 7 : 4
      if (frozen) {
        for (let i = 0; i < track.snow.length; i += 1) {
          if (random() > .38) track.snow[i] = .11 + random() * .74 * strength
        }
      } else {
        for (let i = 0; i < initial; i += 1) {
          // Wet the empty CTA face as well as the edges. Glyphs are clipped separately.
          const u = wetButton ? .12 + (i + random() * .7) / initial * .76
            : i % 2 ? .83 + random() * .13 : .035 + random() * .14
          const v = track.kind === 'button' ? .14 + random() * .68 : .016 + random() * .1
          addBead(track, u, v, false)
        }
      }
    }
    if (frozen) return
    track.seedBudget += dt * (.08 + strength * .9) * (track.kind === 'button' ? 1.5 : 1)
    if (track.seedBudget >= 1) {
      track.seedBudget -= 1
      const u = weather === 'rainy' && track.kind === 'button' ? .18 + random() * .68 : forSide()
      const v = track.kind === 'button' ? .17 + random() * .55 : .027 + random() * .16
      addBead(track, u, v, true)
    }
  }

  function forSide() { return random() > .5 ? .81 + random() * .15 : .04 + random() * .15 }

  function updateDrops(config: WeatherConfig, dt: number) {
    const wind = clamp(Number.isFinite(config.wind) ? config.wind : 0, -3, 3)
    const speed = clamp(Number.isFinite(config.speed) ? config.speed : 1, .16, 4)
    for (const drop of drops) {
      const before = { x: drop.x, y: drop.y }
      drop.vx = drop.kind === 'snow' ? wind * 9 + Math.sin(elapsed * .85 + drop.phase) * 22 : wind * (14 + drop.speed * 8)
      drop.vy = drop.kind === 'rain' ? (490 + drop.speed * 330) * speed
        : drop.kind === 'hail' ? (300 + drop.speed * 260) * speed : (30 + drop.speed * 46) * speed
      drop.x += dt * drop.vx
      drop.y += dt * drop.vy
      const hit = collideForegroundTop(before, drop, visible)
      if (hit) {
        const { card } = hit
        const u = clamp((hit.x - card.x) / card.width, .02, .98)
        if (drop.kind === 'snow') {
          const cell = Math.min(card.snow.length - 1, Math.round(u * (card.snow.length - 1)))
          card.snow[cell] = Math.min(4.5, (card.snow[cell] ?? 0) + .16 + drop.size * .27)
        } else {
          const v = clamp((drop.size + 1.3) / card.height, .015, .18)
          addBead(card, u, v, true)
          if (card.ripples.length >= 4) card.ripples.shift()
          card.ripples.push({ u, age: 0, direction: random() > .5 ? 1 : -1, style: drop.shade })
        }
        release(drop, false)
      } else if (drop.y > height + 16 || drop.x < -72 || drop.x > width + 72) release(drop, false)
    }
  }

  function drawBeads(c: CanvasRenderingContext2D, track: Track, dt: number) {
    const wetButton = weather === 'rainy' && track.kind === 'button'
    for (let i = track.settled.length - 1; i >= 0; i -= 1) {
      const drop = track.settled[i]!
      drop.age += dt
      if (drop.age >= drop.life) { track.settled.splice(i, 1); continue }
      const run = drop.age > 2 && drop.slide > 0 ? (drop.age - 2) * drop.slide : 0
      const { x, y } = projectForegroundBead(track, drop.u, drop.v)
      const by = Math.min(track.y + track.height - 3, y + run)
      const fade = clamp(Math.min(drop.age * 3.5, (drop.life - drop.age) / 2), 0, 1)
      c.globalAlpha = fade * (track.kind === 'button' ? .69 : .57)
      c.fillStyle = '#0b2030'
      ellipse(c, x + .41, by + .39, drop.size * 1.04, drop.size * .76)
      c.fill()
      c.fillStyle = '#bfeffc'
      c.globalAlpha = fade * (wetButton ? .67 : .52)
      ellipse(c, x - .27, by - .33, Math.max(.42, drop.size * (wetButton ? .62 : .46)),
        Math.max(.27, drop.size * (wetButton ? .36 : .3)), -.35)
      c.fill()
      if (run > .15) {
        c.strokeStyle = '#c5eefa'
        c.globalAlpha = fade * .27
        c.lineWidth = .53
        c.beginPath()
        c.moveTo(x, by)
        c.lineTo(x + .18, Math.max(track.y + 2, by - Math.min(9, 1.7 + run * 2.6)))
        c.stroke()
      }
    }
    for (let i = track.ripples.length - 1; i >= 0; i -= 1) {
      const splash = track.ripples[i]!
      splash.age += dt
      const t = splash.age / .34
      if (t >= 1) { track.ripples.splice(i, 1); continue }
      const x = track.x + splash.u * track.width
      const y = track.y
      c.globalAlpha = (1 - t) * .66
      c.strokeStyle = '#d2f1ff'
      c.lineWidth = .67
      ellipse(c, x, y + .54, (1.7 + splash.style) * (1 + t * 3.4), .38 + t * .48)
      c.stroke()
      for (let i = 1; i <= 3; i += 1) {
        const side = i % 2 ? 1 : -1
        const radius = .62 - t * .24 + splash.style * .2
        c.fillStyle = '#e9f8ff'
        ellipse(c, x + side * (1.2 + t * (4 + i)) * splash.direction, y - Math.sin(t * Math.PI) * (1.7 + i * .92), radius, radius)
        c.fill()
      }
    }
  }

  function drawSnowRails(c: CanvasRenderingContext2D, track: Track, dt: number, warmth: number) {
    const y = track.y + .42
    const bins = track.snow
    const pieces = bins.length - 1
    for (let i = 0; i < bins.length; i += 1) {
      if (warmth > 0) bins[i] = Math.max(0, (bins[i] ?? 0) - dt * Math.min(.2, warmth * .026))
    }
    const max = Math.max(...bins)
    if (max <= .08) return
    const x0 = track.x + 1
    const gap = (track.width - 2) / pieces
    c.globalAlpha = clamp(max * .36, .2, .78)
    c.fillStyle = '#e2f4ff'
    c.beginPath()
    c.moveTo(x0, y + .33)
    c.lineTo(x0, y - (bins[0] ?? 0))
    for (let i = 1; i <= pieces; i += 1) {
      const x = x0 + gap * i
      c.quadraticCurveTo(x - gap * .42, y - (bins[i - 1] ?? 0), x, y - (bins[i] ?? 0))
    }
    c.lineTo(x0 + gap * pieces, y + .33)
    c.closePath()
    c.fill()
    for (let i = 0; i <= pieces; i += 1) {
      const peak = bins[i] ?? 0
      if (peak < .28) continue
      const x = x0 + gap * (i + (i % 2 ? -.18 : .15))
      c.globalAlpha = clamp(.21 + peak * .14, 0, .61)
      c.fillStyle = '#f6fcff'
      ellipse(c, x, y - peak * .68, .74, .47)
      c.fill()
    }
  }

  function paintDrop(c: CanvasRenderingContext2D, drop: Drop) {
    if (drop.y < 0) return
    if (drop.kind === 'rain') {
      const reach = 4 + drop.speed * 9
      const dx = drop.vx * .022
      c.strokeStyle = '#d0f4ff'
      c.globalAlpha = .28 + drop.shade * .38
      c.lineWidth = .58 + drop.size * .34
      c.beginPath()
      c.moveTo(drop.x, drop.y)
      c.lineTo(drop.x - dx, drop.y - reach)
      c.stroke()
      if (drop.shade > .66) {
        c.strokeStyle = '#5f9dad'
        c.globalAlpha = .27
        c.lineWidth = .58
        c.beginPath()
        c.moveTo(drop.x + .62, drop.y + .48)
        c.lineTo(drop.x - dx + .78, drop.y - reach * .86)
        c.stroke()
      }
    } else {
      c.fillStyle = drop.kind === 'hail' ? '#cdeaff' : '#f8fcff'
      c.globalAlpha = (drop.kind === 'hail' ? .47 : .5) + drop.shade * .34
      ellipse(c, drop.x, drop.y, drop.size, drop.size * (drop.kind === 'hail' ? .7 : .89), drop.phase)
      c.fill()
    }
  }

  function cutExclusions(c: CanvasRenderingContext2D) {
    if (clipping.length === exclusion.length) {
      for (const path of clipping) c.clip(path, 'evenodd')
      return
    }
    for (const box of exclusion) {
      c.beginPath()
      c.rect(0, 0, width, height)
      c.rect(box.x - 3, box.y - 3, box.width + 6, box.height + 6)
      c.clip('evenodd')
    }
  }

  function suspend() {
    wipe()
    if (canvas.dataset.active) delete canvas.dataset.active
    last = undefined
    geometryDirty = true
  }

  function frame(now: number, config: WeatherConfig, motion: boolean) {
    if (disposed) return
    const count = foregroundParcelCount(weather, config)
    if (!count || !motion || !mobile.matches || reduced.matches || canvas.ownerDocument.visibilityState === 'hidden') {
      suspend()
      return
    }
    if (!canvas.dataset.active) {
      canvas.dataset.active = 'true'
      geometryDirty = true
    }
    if (geometryDirty) measure()
    if (!(width > 0 && height > 0)) return
    const dt = last === undefined ? 1 / 60 : clamp((now - last) / 1000, 0, .05)
    last = Number.isFinite(now) ? now : undefined
    elapsed += dt
    const strength = clamp(count / 40, .3, 1)
    const frozen = weather === 'snowy' || weather === 'icy'
    for (const track of visible) seedWetRails(track, strength, dt, frozen)
    if (drops.length > count) drops.length = count
    const first = drops.length === 0
    while (drops.length < count) {
      const drop = { x: 0, y: 0, vx: 0, vy: 0, kind: 'rain', size: 1, speed: 0, phase: 0, shade: 0 } as Drop
      release(drop, first)
      drops.push(drop)
    }
    updateDrops(config, dt)

    // One transparent pass. Subtract all protected regions before painting any marks.
    ctx!.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0)
    ctx!.clearRect(0, 0, width, height)
    ctx!.save()
    try {
      cutExclusions(ctx!)
      ctx!.lineCap = 'round'
      for (const track of visible) {
        if (frozen) drawSnowRails(ctx!, track, dt, Number.isFinite(config.temperature) ? config.temperature : 0)
        drawBeads(ctx!, track, dt)
      }
      for (const drop of drops) paintDrop(ctx!, drop)
    } finally {
      ctx!.restore()
    }
    hasFrame = true
  }

  return {
    frame,
    dispose() {
      disposed = true
      suspend()
      tracks.clear()
      drops.length = 0
      visible.length = 0
      exclusion.length = 0
      clipping.length = 0
      protection.length = 0
      watchedProtectors.clear()
      resize?.disconnect()
      changes?.disconnect()
      mobile.removeEventListener('change', restartActivity)
      reduced.removeEventListener('change', restartActivity)
      view!.removeEventListener('scroll', invalidate, true)
      view!.removeEventListener('resize', invalidate)
      view!.visualViewport?.removeEventListener('resize', invalidate)
      view!.visualViewport?.removeEventListener('scroll', invalidate)
    },
  }
}
