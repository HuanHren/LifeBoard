import type { NormalizedWeatherEffect } from './weatherEffectTypes'

export interface EffectCollider {
  id: string
  x: number
  y: number
  width: number
  height: number
}

interface Point { x: number; y: number }

export type EffectParticleKind = 'rain' | 'snow' | 'sleet' | 'hail' | 'dust' | 'wind'
export interface EffectParticle extends Point {
  id: number
  kind: EffectParticleKind
  phase: 'falling' | 'dripping' | 'bouncing'
  prevX: number
  prevY: number
  vx: number
  vy: number
  radius: number
  alpha: number
  age: number
  life: number
  bounces: number
  mass: number
}

export interface EffectDeposit extends Point {
  id: number
  cardId: string | null
  radius: number
  alpha: number
  amount: number
  age: number
  life: number
  fraction: number
  phase: 'holding' | 'sliding' | 'resting'
}

export interface EffectSnowPack {
  cardId: string | null
  x: number
  y: number
  width: number
  heights: number[]
}

export interface EffectRipple extends Point {
  id: number
  radius: number
  alpha: number
  age: number
  life: number
}

export interface EffectStrike extends Point {
  id: number
  cardId: string | null
  alpha: number
  age: number
  life: number
  paths: Point[][]
}

export type EffectQuality = 'low' | 'medium' | 'high'
export interface WeatherEffectSimulationState {
  width: number
  height: number
  cards: readonly EffectCollider[]
  weather: NormalizedWeatherEffect
  elapsedSeconds: number
  readonly visualSeed: number
  waterLevel: number
  snowLevel: number
  dustLevel: number
  fog: number
  draining: boolean
  drainStrength: number
  drainX: number
  drainY: number
  hasDrainable: boolean
  lightningCount: number
  thunderFlash: number
  reducedMotion: boolean
  quality: EffectQuality
  cardHits: { top: number; side: number; bottom: number }
  particles: EffectParticle[]
  beads: EffectDeposit[]
  snowDrifts: EffectDeposit[]
  snowPacks: EffectSnowPack[]
  hailstones: EffectDeposit[]
  dustDeposits: EffectDeposit[]
  ripples: EffectRipple[]
  strikes: EffectStrike[]
  fractures: EffectStrike[]
}

const CLEAR: NormalizedWeatherEffect = {
  type: 'clear', intensity: 0, rainRate: 0, snowRate: 0, windSpeed: 0,
  windDirection: 0, thunder: false, dustRate: 0, visibility: 10_000,
}
const MAX_STEP = 0.05
const MAX_WATER_HEIGHT = 0.98
const CHANNELS: readonly EffectParticleKind[] = ['rain', 'snow', 'sleet', 'hail', 'dust', 'wind']
const CAPACITY = { low: 65, medium: 135, high: 220 }
const DENSITY = { low: 0.46, medium: 0.74, high: 1 }
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
const positive = (value: number) => Number.isFinite(value) ? Math.max(0, value) : 0
const blend = (value: number, target: number, speed: number, dt: number) =>
  value + (target - value) * (1 - Math.exp(-speed * dt))

/** Intersect the whole swept segment with the earliest real card top; never convert a side hit into a top hit. */
export function findCardTopCollision(
  x0: number, y0: number, x1: number, y1: number, cards: readonly EffectCollider[],
) {
  if (y1 <= y0) return null
  let result: { cardId: string; x: number; y: number; time: number } | null = null
  for (const card of cards) {
    if (y0 > card.y || y1 < card.y || card.width <= 0 || card.height <= 0) continue
    const time = (card.y - y0) / (y1 - y0)
    if (result && time >= result.time) continue
    const x = x0 + (x1 - x0) * time
    if (x < card.x || x > card.x + card.width) continue
    result = { cardId: card.id, x, y: card.y, time }
  }
  return result
}

export interface EffectCardCollision extends Point {
  cardId: string
  centerX: number
  centerY: number
  normalX: number
  normalY: number
  side: 'top' | 'right' | 'bottom' | 'left' | 'corner'
  time: number
}

/** Earliest approach of a swept disk to the true slab, including rounded radius at corners. */
export function findCardCollision(
  x0: number, y0: number, x1: number, y1: number, radius: number, cards: readonly EffectCollider[],
): EffectCardCollision | null {
  const r = positive(radius)
  const dx = x1 - x0, dy = y1 - y0
  const length = dx * dx + dy * dy
  if (!Number.isFinite(length) || length <= 1e-12) return null
  const epsilon = 1e-7
  let result: EffectCardCollision | null = null
  let best = 1 + epsilon
  for (const card of cards) {
    const l = card.x, t = card.y, rr = l + card.width, b = t + card.height
    if (!(card.width > 0 && card.height > 0) ||
        Math.max(x0, x1) < l - r || Math.min(x0, x1) > rr + r ||
        Math.max(y0, y1) < t - r || Math.min(y0, y1) > b + r) continue
    const nx0 = x0 - clamp(x0, l, rr), ny0 = y0 - clamp(y0, t, b)
    // A layout shift may put a particle inside the card. Its exit is not an impact.
    if (nx0 * nx0 + ny0 * ny0 < r * r - epsilon || (r === 0 && x0 > l && x0 < rr && y0 > t && y0 < b)) continue
    const accept = (
      time: number, x: number, y: number, nx: number, ny: number, side: EffectCardCollision['side'],
    ) => {
      if (time < -epsilon || time > 1 + epsilon || time >= best || dx * nx + dy * ny >= epsilon) return
      time = clamp(time, 0, 1)
      best = time
      result = { cardId: card.id, x, y, centerX: x + nx * r, centerY: y + ny * r,
        normalX: nx, normalY: ny, side, time }
    }
    if (dy !== 0) {
      const top = dy > 0
      const y = top ? t : b
      const time = (y + (top ? -r : r) - y0) / dy
      const x = x0 + dx * time
      if (x >= l - epsilon && x <= rr + epsilon) accept(time, x, y, 0, top ? -1 : 1, top ? 'top' : 'bottom')
    }
    if (dx !== 0) {
      const left = dx > 0
      const x = left ? l : rr
      const time = (x + (left ? -r : r) - x0) / dx
      const y = y0 + dy * time
      if (y >= t - epsilon && y <= b + epsilon) accept(time, x, y, left ? -1 : 1, 0, left ? 'left' : 'right')
    }
    if (r === 0) continue
    for (const [cx, xdir] of [[l, -1], [rr, 1]] as const) {
      for (const [cy, ydir] of [[t, -1], [b, 1]] as const) {
        const fx = x0 - cx, fy = y0 - cy
        const dot = fx * dx + fy * dy
        const discriminant = dot * dot - length * (fx * fx + fy * fy - r * r)
        if (discriminant < 0) continue
        const time = (-dot - Math.sqrt(discriminant)) / length
        if (time < -epsilon || time > 1 + epsilon || time >= best) continue
        const nx = (fx + dx * time) / r, ny = (fy + dy * time) / r
        if (nx * xdir >= -epsilon && ny * ydir >= -epsilon) accept(time, cx, cy, nx, ny, 'corner')
      }
    }
  }
  return result
}

function seededRandom(seed: number) {
  let value = seed | 0 || 0x53a9f191
  return () => {
    value ^= value << 13
    value ^= value >>> 17
    value ^= value << 5
    return (value >>> 0) / 4_294_967_296
  }
}

function trim<T>(items: T[], limit: number) {
  if (items.length > limit) items.splice(0, items.length - limit)
}

/** Pure viewport-local simulation. Call from one animation clock, never from rendering. */
export function createWeatherEffectSimulation(seed = 0x75686231) {
  const random = seededRandom(seed)
  const state: WeatherEffectSimulationState = {
    width: 0, height: 0, cards: [], weather: CLEAR, elapsedSeconds: 0, visualSeed: seed >>> 0,
    waterLevel: 0, snowLevel: 0, dustLevel: 0, fog: 0, draining: false,
    drainStrength: 0, drainX: 0, drainY: 0, hasDrainable: false,
    lightningCount: 0, thunderFlash: 0, reducedMotion: false, quality: 'high',
    cardHits: { top: 0, side: 0, bottom: 0 }, particles: [], beads: [], snowDrifts: [], snowPacks: [], hailstones: [], dustDeposits: [],
    ripples: [], strikes: [], fractures: [],
  }
  let nextId = 1
  let wind = 0
  let nextStrike = 2 + random() * 3
  let drainFraction = 0.56
  let drainQuietTime = 0
  const cooldown = new Map<string, number>()
  const cardsById = new Map<string, EffectCollider>()
  const roofRunoff = new Map<string, { amount: number; delay: number }>()
  const snowProfiles = new Map<string | null, EffectSnowPack>()
  const activeFractures: EffectStrike[] = []
  const localFractures = new Map<number, { center: Point; paths: Point[][] }>()
  const rates = { rain: 0, snow: 0, sleet: 0, hail: 0, dust: 0, wind: 0 }
  const budgets = { ...rates }
  const deposits = [state.beads, state.snowDrifts, state.hailstones, state.dustDeposits]

  function floorY() {
    return Math.max(0, state.height - state.waterLevel - 1)
  }

  function updateDrainable() {
    state.hasDrainable = state.waterLevel >= 1 || state.snowLevel >= 1 ||
      [...snowProfiles.values()].some((pack) => pack.heights.some((height) => height >= 0.55))
  }

  function resize(width: number, height: number, cards: readonly EffectCollider[]) {
    width = positive(width)
    height = positive(height)
    if (width < 1 || height < 1) return
    const ratioX = state.width > 0 ? width / state.width : 1
    const ratioY = state.height > 0 ? height / state.height : 1
    cardsById.clear()
    state.cards = cards.filter((card) => card.id && Number.isFinite(card.x) && Number.isFinite(card.y) &&
      positive(card.width) > 0 && positive(card.height) > 0).map((card) => ({ ...card }))
    for (const card of state.cards) cardsById.set(card.id, card)
    for (const key of cooldown.keys()) if (!cardsById.has(key)) cooldown.delete(key)
    for (const key of roofRunoff.keys()) if (!cardsById.has(key)) roofRunoff.delete(key)
    state.width = width
    state.height = height
    state.waterLevel = Math.min(state.waterLevel * ratioY, height * MAX_WATER_HEIGHT)
    state.snowLevel = Math.min(state.snowLevel * ratioY, height * 0.12)
    const ground = snowProfiles.get(null)
    if (ground && ratioY !== 1) ground.heights = ground.heights.map((depth) => Math.min(depth * ratioY, height * 0.12))
    state.drainX = width * drainFraction
    updateSnowGeometry()
    // Drain is part of the stage, not part of its moving water surface.
    state.drainY = Math.max(0, height - Math.min(64, Math.max(16, height * 0.1)))
    for (const particle of state.particles) {
      particle.x *= ratioX
      particle.y *= ratioY
      // Geometry changes do not form a movement segment.
      particle.prevX = particle.x
      particle.prevY = particle.y
    }
    for (const group of deposits) {
      for (let i = group.length - 1; i >= 0; i--) {
        const item = group[i]!
        const anchor = item.cardId === null ? null : cardsById.get(item.cardId)
        if (item.cardId !== null && !anchor) { group.splice(i, 1); continue }
        item.x = anchor ? anchor.x + item.fraction * anchor.width : width * item.fraction
        item.y = anchor?.y ?? floorY()
      }
    }
    // Airborne bolts stay in the coordinate frame where they fired; cracks
    // are on cards and are projected from their locally normalized paths.
    syncFractureGeometry()
    for (const ripple of state.ripples) {
      ripple.x *= ratioX
      ripple.y = floorY()
    }
    updateDrainable()
  }

  function thunderChance(weather: NormalizedWeatherEffect) {
    return weather.appearance
      ? clamp(positive(weather.appearance.thunderProbability), 0, 1)
      : weather.thunder || weather.type === 'thunderstorm' ? 0.8 : 0
  }

  function setWeather(weather: NormalizedWeatherEffect, reducedMotion = false, quality: EffectQuality = 'high') {
    const wasThunder = thunderChance(state.weather) > 0
    state.weather = weather.appearance
      ? { ...weather, appearance: { ...weather.appearance } } : { ...weather }
    state.reducedMotion = reducedMotion
    state.quality = quality
    const chance = thunderChance(weather)
    if (!wasThunder && chance > 0) nextStrike = 1.4 + (1 - chance) * 5 + random() * 2.6
    if (reducedMotion) {
      state.strikes.length = 0
      state.fractures.length = 0
      activeFractures.length = 0
      localFractures.clear()
      state.thunderFlash = 0
    }
    trim(state.particles, CAPACITY[quality])
  }

  function setDrainAnchor(x: number) {
    if (Number.isFinite(x) && state.width > 0) {
      drainFraction = clamp(x / state.width, 0.13, 0.87)
      state.drainX = state.width * drainFraction
    }
  }

  function toggleDrain(x?: number) {
    if (x !== undefined) setDrainAnchor(x)
    if (state.draining) {
      state.draining = false
      return
    }
    if (!state.hasDrainable) return
    state.draining = true
    drainQuietTime = 0
  }

  function clearAccumulations() {
    for (const group of deposits) group.length = 0
    roofRunoff.clear()
    snowProfiles.clear()
    state.snowPacks.length = 0
    state.ripples.length = 0
    state.fractures.length = 0
    activeFractures.length = 0
    localFractures.clear()
    state.waterLevel = 0
    state.snowLevel = 0
    state.dustLevel = 0
    state.draining = false
    state.drainStrength = 0
    updateDrainable()
  }

  function emitParticle(kind: EffectParticleKind, start?: Point, mass = 1) {
    if (state.particles.length >= CAPACITY[state.quality] - (start ? 0 : 8)) return false
    const motion = state.reducedMotion ? 0.56 : 1
    const x = start?.x ?? random() * (state.width + 150) - 75 - wind * 0.3
    const y = start?.y ?? -3 - random() * 65
    const speed = kind === 'rain' ? 420 + random() * 300
      : kind === 'sleet' ? 220 + random() * 160
        : kind === 'hail' ? 310 + random() * 170
          : kind === 'snow' ? 31 + random() * 42 : 10 + random() * 45
    const radius = kind === 'rain' ? 0.75 + random() * 0.7
      : kind === 'hail' ? 1.5 + random() * 2.5
        : kind === 'snow' ? 1 + random() * 2.5 : 0.7 + random() * 1.5
    state.particles.push({
      id: nextId++, kind, x, y, prevX: x, prevY: y, vx: (wind + random() * 25 - 12) * motion,
      vy: (start ? 85 + random() * 70 : speed) * motion, radius, alpha: 0.66,
      age: 0, life: kind === 'snow' || kind === 'dust' || kind === 'wind' ? 25 : 9,
      bounces: kind === 'hail' ? 2 + Math.floor(random() * 2) : 0,
      phase: start ? 'dripping' : 'falling', mass,
    })
    return true
  }

  function updateSnowGeometry() {
    state.snowPacks.length = 0
    for (const [id, pack] of snowProfiles) {
      const card = id === null ? undefined : cardsById.get(id)
      if (id !== null && !card) continue
      pack.x = card?.x ?? 0
      pack.y = card?.y ?? Math.max(0, state.height - 1)
      pack.width = card?.width ?? state.width
      state.snowPacks.push(pack)
    }
  }

  function addSnowToProfile(card: EffectCollider | undefined, x: number, radius: number) {
    const id = card?.id ?? null
    let pack = snowProfiles.get(id)
    if (!pack) {
      if (snowProfiles.size >= 24) {
        for (const key of snowProfiles.keys()) {
          if (key !== null && !cardsById.has(key)) { snowProfiles.delete(key); break }
        }
        if (snowProfiles.size >= 24) return
      }
      pack = { cardId: id, x: card?.x ?? 0, y: card?.y ?? state.height - 1,
        width: card?.width ?? state.width, heights: Array<number>(38).fill(0) }
      snowProfiles.set(id, pack)
      state.snowPacks.push(pack)
    }
    const at = clamp((x - pack.x) / Math.max(1, pack.width), 0, 1) * (pack.heights.length - 1)
    const index = Math.round(at)
    const cap = card ? Math.min(36, 7 + card.height * 0.29) : state.height * 0.12
    for (let i = Math.max(0, index - 2); i <= Math.min(pack.heights.length - 1, index + 2); i++) {
      const weight = Math.max(0, 1 - Math.abs(i - at) / 2.5)
      const densityLoss = DENSITY[state.quality]
      pack.heights[i] = Math.min(cap, pack.heights[i]! + radius * weight * (0.36 + random() * 0.4) / densityLoss)
    }
  }

  function sampleSnow(pack: EffectSnowPack, x: number) {
    const index = clamp((x - pack.x) / Math.max(1, pack.width), 0, 1) * (pack.heights.length - 1)
    const low = Math.floor(index)
    const fraction = index - low
    return pack.heights[low]! * (1 - fraction) + (pack.heights[low + 1] ?? pack.heights[low]!) * fraction
  }

  function snowTemperature() {
    const weather = state.weather
    return weather.appearance?.temperature ??
      (weather.type === 'snow' || weather.type === 'sleet' ? -3 : 12)
  }

  function updateSnow(dt: number) {
    if (snowProfiles.size === 0) return
    const heat = Math.max(0, snowTemperature() - 0.5)
    const meltRate = heat > 0 ? 0.4 + Math.min(6, heat * 0.16) : 0
    let floorHeight = 0
    for (const [id, pack] of snowProfiles) {
      let melted = 0, left = 0
      const rate = state.draining ? 27 + meltRate : meltRate
      for (let i = 0; i < pack.heights.length; i++) {
        const depth = pack.heights[i]!
        const loss = Math.min(depth, rate * dt)
        pack.heights[i] = depth - loss
        melted += loss
        left += depth - loss
      }
      const mean = left / pack.heights.length
      const liquid = melted / pack.heights.length * 0.42
      if (id === null) {
        floorHeight = mean
        state.waterLevel += liquid
      } else {
        const anchor = cardsById.get(id)
        if (liquid > 0 && anchor) holdRoofRunoff(anchor, liquid * 8)
      }
      if (left <= 0.001) {
        snowProfiles.delete(id)
        const index = state.snowPacks.indexOf(pack)
        if (index >= 0) state.snowPacks.splice(index, 1)
      }
    }
    state.snowLevel = floorHeight
  }

  function traceSnowSurface(particle: EffectParticle, waterline: number) {
    if (particle.kind !== 'snow' || particle.y <= particle.prevY) return null
    let earliest: { time: number; x: number; cardId: string | null } | null = null
    for (const pack of state.snowPacks) {
      if (Math.max(particle.x, particle.prevX) < pack.x || Math.min(particle.x, particle.prevX) > pack.x + pack.width) continue
      const y0 = pack.y - sampleSnow(pack, particle.prevX) - particle.radius
      const y1 = pack.y - sampleSnow(pack, particle.x) - particle.radius
      if (pack.y - y1 <= particle.radius + 0.1 || y1 > waterline) continue
      const start = particle.prevY - y0, end = particle.y - y1
      if (start > 0 || end < 0 || end <= start) continue
      const time = -start / (end - start)
      const x = particle.prevX + (particle.x - particle.prevX) * time
      if (x < pack.x || x > pack.x + pack.width || (earliest && time >= earliest.time)) continue
      earliest = { time, x, cardId: pack.cardId }
    }
    return earliest
  }

  function depositInto(
    group: EffectDeposit[], anchor: EffectCollider | undefined, x: number, amount: number,
    life: number, radius: number, cap: number,
  ) {
    const cardId = anchor?.id ?? null
    const y = anchor?.y ?? floorY()
    const left = anchor?.x ?? 0
    const width = Math.max(1, anchor?.width ?? state.width)
    const position = clamp(x, left, left + width)
    const near = group.find((item) => item.cardId === cardId && item.phase !== 'sliding' &&
      Math.abs(item.x - position) < Math.max(4, item.radius + radius + 1))
    if (near) {
      const accepted = Math.min(amount, 9 - near.amount)
      near.amount += accepted
      near.radius = Math.min(12, Math.sqrt(near.radius ** 2 + radius ** 2 * 0.66))
      near.life = Math.max(near.life, near.age + life * 0.28)
      return accepted
    }
    group.push({
      id: nextId++, cardId, x: position, y, amount, radius, age: 0, life,
      alpha: 0.72, fraction: (position - left) / width,
      phase: group === state.beads ? 'holding' : 'resting',
    })
    trim(group, cap)
    return amount
  }

  function holdRoofRunoff(card: EffectCollider, amount: number) {
    if (amount <= 0) return
    const current = roofRunoff.get(card.id)
    if (current) current.amount = Math.min(180, current.amount + amount)
    else roofRunoff.set(card.id, { amount, delay: 0.42 + random() * 0.48 })
  }

  function releaseRoofRunoff(dt: number) {
    for (const [id, runoff] of roofRunoff) {
      const card = cardsById.get(id)
      if (!card) { roofRunoff.delete(id); continue }
      runoff.delay -= dt
      if (runoff.delay > 0) continue
      // A roof-surface film hangs briefly, then exits via a lip drop. It may
      // land on another roof; the bottom level changes only on floor impact.
      if (runoff.amount < 0.75) {
        runoff.amount = Math.max(0, runoff.amount - dt * 0.32)
        if (runoff.amount === 0) roofRunoff.delete(id)
        continue
      }
      const margin = Math.min(20, card.width * 0.16)
      const left = Math.abs(wind) > 24 ? wind > 0 : random() < 0.5
      const x = clamp(left ? card.x + margin : card.x + card.width - margin, 3, Math.max(3, state.width - 3))
      const mass = Math.min(12, runoff.amount)
      if (!emitParticle('rain', { x, y: card.y + 2 }, mass)) continue
      runoff.amount -= mass
      runoff.delay = 0.075 + random() * 0.055
      if (runoff.amount < 0.01) roofRunoff.delete(id)
    }
  }

  function addRipple(x: number, radius: number) {
    if (state.reducedMotion) return
    state.ripples.push({ id: nextId++, x, y: floorY(), radius, alpha: 0.62, age: 0, life: 0.5 + random() * 0.7 })
    trim(state.ripples, 54)
  }

  function land(particle: EffectParticle, card: EffectCollider | undefined): boolean {
    const { kind, x, radius } = particle
    if (kind === 'rain' || kind === 'sleet') {
      if (card) {
        const liquid = particle.mass * (kind === 'sleet' ? 0.45 : 1)
        const beadMass = depositInto(state.beads, card, x, liquid * 0.12, 2.2 + random() * 3, radius * 1.4, 84)
        holdRoofRunoff(card, Math.max(0, liquid * 0.99 - beadMass))
      } else {
        const strength = state.weather.appearance?.rainRate ?? state.weather.intensity
        const intensity = clamp(positive(strength), 0, 1)
        const fillRate = 0.06 + 0.77 * intensity ** 1.42
        // Rate is mostly viewport-independent, with modest compensation for wide card roofs.
        const viewportFactor = clamp(0.86 + state.width / 5000, 0.91, 1.14) /
          clamp(state.width / 720, 0.65, 1.65)
        state.waterLevel += particle.mass * (kind === 'sleet' ? 0.24 : 0.55) * fillRate * viewportFactor / DENSITY[state.quality]
        addRipple(x, radius)
      }
    } else if (kind === 'snow') {
      depositInto(state.snowDrifts, card, x, 0.7, 10 + random() * 16, radius * 1.25, 66)
      addSnowToProfile(card, x, radius)
    } else if (kind === 'hail') {
      if (particle.bounces > 0 && Math.abs(particle.vy) > 38) {
        particle.bounces--
        particle.y = (card?.y ?? floorY()) - radius - 0.2
        particle.vy = -Math.min(155, Math.abs(particle.vy) * 0.43)
        particle.vx *= 0.72
        particle.phase = 'bouncing'
        return true
      }
      depositInto(state.hailstones, card, x, 1.2, 5 + random() * 9, radius, 63)
    } else if (kind === 'dust') {
      depositInto(state.dustDeposits, card, x, 0.11, 18 + random() * 22, radius * 1.2, 49)
      if (!card) state.dustLevel += 0.004 / DENSITY[state.quality]
    }
    return false
  }
  function updateParticles(dt: number) {
    const floor = floorY()
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const particle = state.particles[i]!
      particle.age += dt
      const { kind } = particle
      const sway = kind === 'snow' || kind === 'dust' || kind === 'wind'
        ? Math.sin(particle.age * 2.7 + particle.id * 0.91) * (kind === 'snow' ? 21 : 34) : 0
      const targetVx = (wind + sway) * (state.reducedMotion ? 0.52 : 1) * (particle.phase === 'dripping' ? 0.24 : 1)
      const pulling = state.draining && floor - particle.y < 48 && floor - particle.y > -1
      particle.vx = blend(particle.vx, targetVx + (pulling ? clamp((state.drainX - particle.x) * 1.8, -90, 90) : 0), 2.3, dt)
      if (kind === 'hail' || particle.phase === 'dripping') particle.vy += (state.reducedMotion ? 430 : 760) * dt
      particle.prevX = particle.x
      particle.prevY = particle.y
      particle.x += particle.vx * dt
      if (particle.phase === 'dripping') particle.x = clamp(particle.x, 1, Math.max(1, state.width - 1))
      particle.y += particle.vy * dt
      particle.alpha = (state.reducedMotion ? 0.42 : 0.76) * Math.min(1, particle.age * 9, Math.max(0, particle.life - particle.age) * 3)
      const floorCenter = floor - particle.radius
      const groundTime = particle.y >= floorCenter && particle.vy > 0
        ? clamp((floorCenter - particle.prevY) / Math.max(0.000001, particle.y - particle.prevY), 0, 1)
        : Infinity
      const hit = kind === 'wind' ? null : findCardCollision(
        particle.prevX, particle.prevY, particle.x, particle.y, particle.radius, state.cards,
      )
      const cap = traceSnowSurface(particle, floor)
      if (cap && cap.time <= groundTime && (!hit || cap.time < hit.time)) {
        particle.x = cap.x
        if (cap.cardId !== null) state.cardHits.top++
        land(particle, cap.cardId === null ? undefined : cardsById.get(cap.cardId))
        state.particles.splice(i, 1)
        continue
      }
      if (hit && hit.time <= groundTime && hit.y <= floor) {
        const card = cardsById.get(hit.cardId)
        particle.x = hit.centerX + hit.normalX * 0.2
        particle.y = hit.centerY + hit.normalY * 0.2
        const roof = hit.side === 'top' || (hit.side === 'corner' && hit.normalY < -0.72)
        const approach = particle.vx * hit.normalX + particle.vy * hit.normalY
        if (roof) state.cardHits.top++
        else if (hit.normalY > 0.72) state.cardHits.bottom++
        else state.cardHits.side++
        if (kind === 'hail' && particle.bounces > 0 && approach < -28) {
          particle.bounces--
          particle.vx = clamp((particle.vx - 1.44 * approach * hit.normalX) * 0.82, -210, 210)
          particle.vy = clamp((particle.vy - 1.44 * approach * hit.normalY) * 0.82, -155, 320)
          particle.phase = 'bouncing'
        } else if (roof && card) {
          if (!land(particle, card)) state.particles.splice(i, 1)
        } else {
          // Lower along the genuine edge; side and underside hits never create roof deposits.
          particle.vx -= Math.min(approach, 0) * hit.normalX * 1.18
          particle.vy = Math.max(25, particle.vy - Math.min(approach, 0) * hit.normalY * 1.18)
          if (kind === 'rain' || kind === 'sleet') particle.phase = 'dripping'
        }
        continue
      }
      if (groundTime !== Infinity && kind !== 'wind') {
        particle.x = particle.prevX + (particle.x - particle.prevX) * groundTime
        if (particle.x < -6 || particle.x > state.width + 6 || !land(particle, undefined)) state.particles.splice(i, 1)
        continue
      }
      if (particle.age >= particle.life || particle.x < -200 || particle.x > state.width + 200 || particle.y > state.height + 10) {
        state.particles.splice(i, 1)
      }
    }
  }

  function updateDeposits(dt: number) {
    const { weather } = state
    const frozen = weather.type === 'snow' || weather.type === 'sleet' || weather.type === 'hail' ||
      (weather.appearance?.snowRate ?? 0) > 0 || (weather.appearance?.hailRate ?? 0) > 0
    for (const group of deposits) {
      for (let i = group.length - 1; i >= 0; i--) {
        const item = group[i]!
        const anchor = item.cardId === null ? undefined : cardsById.get(item.cardId)
        if (item.cardId !== null && !anchor) { group.splice(i, 1); continue }
        if (!anchor) item.y = floorY()
        const snowDrain = state.draining && group === state.snowDrifts
        const onFloorDrain = snowDrain && !anchor
        const ice = group === state.snowDrifts || group === state.hailstones
        const thermalMelt = Math.min(1, positive((weather.appearance?.temperature ?? 0) - 1) / 24)
        const retainedSnow = group === state.snowDrifts && !snowDrain && snowTemperature() <= 0.5
        const melting = ice && (!frozen || (item.age > 2.2 && thermalMelt > 0))
        const speed = snowDrain ? 12 : melting ? 2.3 + thermalMelt * 2 : 1
        item.age += retainedSnow ? 0 : dt * speed
        if (group === state.beads && anchor) {
          if (item.phase === 'holding' && item.age >= Math.min(1.4, item.life * 0.35) && item.amount >= 1.6) {
            item.phase = 'sliding'
            item.life = Math.max(item.life, item.age + 1.2)
          }
          if (item.phase === 'sliding') {
            const direction = Math.abs(wind) > 10 ? Math.sign(wind) : item.fraction > 0.5 ? 1 : -1
            item.x += direction * (42 + Math.min(48, Math.abs(wind)) + item.amount * 3) * dt
            item.fraction = (item.x - anchor.x) / anchor.width
            if (item.fraction <= 0 || item.fraction >= 1) {
              holdRoofRunoff(anchor, item.amount)
              group.splice(i, 1)
              continue
            }
          }
        } else if (onFloorDrain) {
          const previous = item.x
          item.x = blend(item.x, state.drainX, 2.2, dt)
          item.fraction += (item.x - previous) / Math.max(1, state.width)
          if (Math.abs(item.x - state.drainX) < 12) { group.splice(i, 1); continue }
        }
        if (group === state.hailstones && melting) {
          // Ice softens into liquid rather than disappearing at a weather boundary.
          state.waterLevel += dt * item.amount * (anchor ? 0.022 : 0.045)
        }
        item.alpha = (state.reducedMotion ? 0.54 : 0.84) * clamp((item.life - item.age) * 0.65, 0, 1)
        if (item.age >= item.life) group.splice(i, 1)
      }
    }
  }

  function updateDrain(dt: number) {
    state.drainStrength = blend(state.drainStrength, state.draining ? 1 : 0, state.draining ? 7 : 5, dt)
    if (!state.draining && state.drainStrength <= 0.002) state.drainStrength = 0
    if (state.draining) {
      // Rate bound exceeds worst-case full-quality precipitation input (and density-adjusted low quality).
      state.waterLevel = Math.max(0, state.waterLevel - (32 + state.drainStrength * 64) * dt)
      if (state.waterLevel < 0.6 && state.snowLevel < 0.6 &&
          ![...snowProfiles.values()].some((pack) => pack.heights.some((depth) => depth > 1.8))) {
        drainQuietTime += dt
        if (drainQuietTime >= 0.3) {
          state.waterLevel = 0
          state.snowLevel = 0
          state.draining = false
        }
      } else drainQuietTime = 0
    } else {
      const { weather } = state
      const liquidInput = weather.appearance ? weather.appearance.rainRate > 0 :
        weather.rainRate > 0 || weather.type === 'rain' || weather.type === 'thunderstorm'
      if (!liquidInput) state.waterLevel = Math.max(0, state.waterLevel - dt * 0.19)
      if (weather.type !== 'dust' && !(weather.appearance && weather.appearance.dustRate > 0)) {
        state.dustLevel = Math.max(0, state.dustLevel - dt * (liquidInput ? 0.026 : 0.005))
      }
    }
    state.waterLevel = clamp(state.waterLevel, 0, state.height * MAX_WATER_HEIGHT)
    state.snowLevel = clamp(state.snowLevel, 0, state.height * 0.12)
    state.dustLevel = clamp(state.dustLevel, 0, 1)
    updateDrainable()
  }

  function syncFractureGeometry() {
    state.fractures.length = 0
    for (const item of activeFractures) {
      const card = item.cardId === null ? undefined : cardsById.get(item.cardId)
      const local = localFractures.get(item.id)
      if (!card || !local) continue
      const css = (point: Point) => ({ x: card.x + point.x * card.width, y: card.y + point.y * card.height })
      const center = css(local.center)
      item.x = center.x
      item.y = center.y
      item.paths = local.paths.map((path) => path.map(css))
      state.fractures.push(item)
    }
  }

  function strike(card: EffectCollider) {
    const left = Math.max(4, card.x), right = Math.min(state.width - 4, card.x + card.width)
    const x = left + (right - left) * (0.22 + random() * 0.56)
    const y = card.y
    const fromX = clamp(x + (random() - 0.5) * Math.min(400, state.width * 0.58), 0, state.width)
    const path: Point[] = [{ x: fromX, y: 0 }]
    for (let part = 1; part < 8; part++) {
      path.push({ x: fromX + (x - fromX) * part / 8 + (random() - 0.5) * 45, y: y * part / 8 })
    }
    path.push({ x, y })
    const branch = path[3 + Math.floor(random() * 3)]!
    const branchEndX = branch.x + (random() < 0.5 ? -1 : 1) * (24 + random() * 65)
    state.strikes.push({
      id: nextId++, cardId: card.id, x, y, alpha: 1, age: 0, life: 0.33,
      paths: [path, [{ ...branch }, { x: (branch.x + branchEndX) / 2 + 5, y: branch.y + 16 }, { x: branchEndX, y: branch.y + 39 }]],
    })
    const fissures = Array.from({ length: 4 }, (_, segment): Point[] => {
      const spread = (segment - 1.5) * (9 + random() * 16)
      const endY = y + Math.min(card.height * 0.72, 24 + random() * 43)
      const endX = clamp(x + spread * 2, card.x + 2, card.x + card.width - 2)
      return [{ x, y }, { x: clamp(x + spread * 0.7, card.x + 2, card.x + card.width - 2), y: (y + endY) / 2 }, { x: endX, y: endY }]
    })
    const fracture = { id: nextId++, cardId: card.id, x, y, alpha: 0.86, age: 0, life: 16 + random() * 5, paths: fissures }
    const local = (point: Point) => ({ x: (point.x - card.x) / card.width, y: (point.y - card.y) / card.height })
    activeFractures.push(fracture)
    localFractures.set(fracture.id, { center: local(fracture), paths: fissures.map((path) => path.map(local)) })
    if (activeFractures.length > 6) localFractures.delete(activeFractures.shift()!.id)
    syncFractureGeometry()
    state.lightningCount++
    state.thunderFlash = 0.22
    cooldown.set(card.id, state.elapsedSeconds + 7 + random() * 4)
    trim(state.strikes, 3)
  }

  function updateTransient(dt: number) {
    for (let i = state.ripples.length - 1; i >= 0; i--) {
      const ripple = state.ripples[i]!
      ripple.age += dt
      ripple.radius += dt * 32
      ripple.alpha = 0.6 * clamp(1 - ripple.age / ripple.life, 0, 1)
      ripple.y = floorY()
      if (ripple.age >= ripple.life) state.ripples.splice(i, 1)
    }
    for (let i = state.strikes.length - 1; i >= 0; i--) {
      const item = state.strikes[i]!
      item.age += dt
      item.alpha = 0.88 * clamp(1 - item.age / item.life, 0, 1) ** 2
      if (item.age >= item.life) state.strikes.splice(i, 1)
    }
    for (let i = activeFractures.length - 1; i >= 0; i--) {
      const item = activeFractures[i]!
      item.age += dt
      item.alpha = 0.88 * clamp(1 - (item.age - 3.2) / (item.life - 3.2), 0, 1) ** 1.25
      if (item.age >= item.life) {
        activeFractures.splice(i, 1)
        localFractures.delete(item.id)
        const visible = state.fractures.indexOf(item)
        if (visible >= 0) state.fractures.splice(visible, 1)
      }
    }
    state.thunderFlash *= Math.exp(-11 * dt)
    if (state.thunderFlash < 0.002) state.thunderFlash = 0
    const chance = thunderChance(state.weather)
    if (state.reducedMotion || chance === 0) return
    nextStrike -= dt
    if (nextStrike > 0) return
    const eligible = state.cards.filter((card) =>
      card.height > 16 && Math.min(state.width, card.x + card.width) - Math.max(0, card.x) > 26 &&
      card.y > 12 && card.y < state.height - 8 &&
      (cooldown.get(card.id) ?? 0) <= state.elapsedSeconds)
    const card = eligible[Math.floor(random() * eligible.length)]
    if (card) strike(card)
    nextStrike = card ? 3.2 + (1 - chance) * 14 + random() * 4 : 0.8
  }

  function updateEmission(dt: number) {
    const w = state.weather
    const intensity = clamp(positive(w.intensity), 0, 1)
    const rain = positive(w.rainRate)
    const snow = positive(w.snowRate)
    const windSpeed = positive(w.windSpeed)
    const windDirection = (Number.isFinite(w.windDirection) ? w.windDirection : 0) * Math.PI / 180
    wind = blend(wind, clamp(-Math.sin(windDirection) * windSpeed * 6, -170, 170), 1.6, dt)
    const mixed = w.type === 'sleet'
    const rainy = w.type === 'rain' || w.type === 'thunderstorm' || mixed
    const snowy = w.type === 'snow' || mixed
    const appearance = w.appearance
    const amount = (rate: number) => clamp(positive(rate), 0, 1)
    const rainLoad = appearance ? amount(appearance.rainRate) : 0
    const snowLoad = appearance ? amount(appearance.snowRate) : 0
    const hailLoad = appearance ? amount(appearance.hailRate) : 0
    const dustLoad = appearance ? amount(appearance.dustRate) : 0
    // Visibility adjusts concentration only for explicitly active obscuring effects.
    // Keep the calibrated full-visibility baseline and cap extreme visual density.
    const obscurity = appearance ? 1 - amount(appearance.visibility) : 0
    const target = {
      rain: appearance ? 82 * rainLoad ** 0.73 : rainy ? (mixed ? 0.48 : 1) * (12 + intensity * 35 + Math.min(rain, 25) * 1.36) : 0,
      snow: appearance ? 36 * snowLoad ** 0.72 : snowy ? (mixed ? 0.63 : 1) * (6 + intensity * 18 + Math.min(snow, 8) * 1.5) : 0,
      sleet: mixed ? appearance ? 19 * Math.sqrt(rainLoad * snowLoad) : 4 + intensity * 15 : 0,
      hail: appearance ? 30 * hailLoad ** 0.72 : w.type === 'hail' ? 5 + intensity * 21 : 0,
      dust: appearance ? 24 * dustLoad ** 0.85 * (1 + 0.42 * obscurity) : w.type === 'dust' ? 6 + Math.max(amount(w.dustRate), intensity) * 16 : 0,
      wind: appearance ? (w.type === 'wind' ? 9 * amount(appearance.windSpeed) :
        9 * clamp((amount(appearance.windSpeed) - 0.28) / 0.72, 0, 1)) : w.type === 'wind' ? 3 + intensity * 6 : 0,
    }
    const fogTarget = appearance ? Math.min(0.95, 0.88 * amount(appearance.fogDensity) * (1 + 0.4 * obscurity))
      : w.type === 'fog' ? clamp(0.2 + intensity * 0.55 + (w.visibility > 0 ? 0.18 * (1 - clamp(w.visibility / 2500, 0, 1)) : 0), 0, 0.88) : 0
    state.fog = blend(state.fog, state.reducedMotion ? fogTarget * 0.7 : fogTarget, 0.62, dt)
    if (state.fog < 0.001) state.fog = 0
    const density = DENSITY[state.quality] * (state.reducedMotion ? 0.53 : 1) * clamp(state.width / 720, 0.65, 1.65)
    for (const kind of CHANNELS) {
      rates[kind] = blend(rates[kind], target[kind] * density, 2.4, dt)
      if (rates[kind] < 0.03) { rates[kind] = 0; budgets[kind] = 0; continue }
      budgets[kind] = Math.min(4, budgets[kind] + rates[kind] * dt)
      while (budgets[kind] >= 1) {
        budgets[kind]--
        emitParticle(kind)
      }
    }
  }

  function step(dtSeconds: number) {
    if (!Number.isFinite(dtSeconds) || dtSeconds <= 0 || state.width < 1 || state.height < 1) return
    const duration = Math.min(dtSeconds, MAX_STEP)
    const substeps = Math.ceil(duration * 120)
    const stepSeconds = duration / substeps
    for (let i = 0; i < substeps; i++) {
      state.elapsedSeconds += stepSeconds
      updateEmission(stepSeconds)
      updateParticles(stepSeconds)
      updateDeposits(stepSeconds)
      updateSnow(stepSeconds)
      releaseRoofRunoff(stepSeconds)
      updateDrain(stepSeconds)
      updateTransient(stepSeconds)
    }
  }

  return { state, resize, setWeather, step, toggleDrain, setDrainAnchor, clearAccumulations }
}
