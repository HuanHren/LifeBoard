import { describe, expect, it } from 'vitest'
import { createWeatherEffectSimulation, findCardTopCollision, type EffectCollider } from '../../src/modules/weather/effects/weatherEffectSimulation'
import type { NormalizedWeatherEffect, WeatherEffectsConfig } from '../../src/modules/weather/effects/weatherEffectTypes'

const cards: EffectCollider[] = [
  { id: 'hidden-lower', x: 50, y: 280, width: 340, height: 80 },
  { id: 'first', x: 20, y: 100, width: 410, height: 75 },
]
const create = (seed = 23) => {
  const sim = createWeatherEffectSimulation(seed)
  sim.resize(480, 550, cards)
  return sim
}
const simulate = (sim: ReturnType<typeof create>, seconds: number) => {
  for (let i = 0; i < seconds * 60; i++) sim.step(1 / 60)
}
function weather(type: NormalizedWeatherEffect['type'], intensity = 1, wind = 0): NormalizedWeatherEffect {
  return {
    type, intensity, windSpeed: Math.abs(wind) * 10, windDirection: wind < 0 ? 90 : 270,
    rainRate: ['rain', 'thunderstorm', 'sleet'].includes(type) ? 15 : 0,
    snowRate: ['snow', 'sleet'].includes(type) ? 4 : 0,
    thunder: type === 'thunderstorm', dustRate: type === 'dust' ? intensity : 0, visibility: 10_000,
  }
}

describe('swept weather collision', () => {
  it('picks the first card top by intersection time even when velocity crosses many cards', () => {
    expect(findCardTopCollision(80, 15, 420, 360, cards)).toMatchObject({ cardId: 'first', y: 100 })
    expect(findCardTopCollision(-300, 20, -200, 300, cards)).toBeNull()
    expect(findCardTopCollision(80, 180, 90, 50, cards)).toBeNull()
    expect(findCardTopCollision(80, 150, 90, 270, cards)).toBeNull()
  })
})

describe('weather effect state', () => {
  it('keeps seeded motion deterministic and responsive to directional wind', () => {
    const first = create()
    const second = create()
    for (const sim of [first, second]) {
      sim.setWeather(weather('rain', 0.8, -1))
      simulate(sim, 4)
    }
    expect(first.state).toEqual(second.state)
    expect(first.state.particles.some((particle) => particle.vx < 0)).toBe(true)
    expect(first.state.beads.length).toBeGreaterThan(0)
    expect(new Set(first.state.beads.map((bead) => bead.cardId)).has('first')).toBe(true)
  })

  it('anchors retained card deposits by ID on movement and removes vanished colliders', () => {
    const sim = create()
    sim.setWeather(weather('rain'))
    simulate(sim, 6)
    const anchored = sim.state.beads.find((bead) => bead.cardId === 'first')
    expect(anchored).toBeDefined()
    const originalY = anchored!.y
    sim.resize(510, 620, [{ ...cards[1]!, y: 153 }])
    expect(sim.state.beads.find((bead) => bead.id === anchored!.id)?.y).toBeCloseTo(originalY + 53)
    sim.resize(510, 620, [])
    expect(sim.state.beads.every((bead) => bead.cardId === null)).toBe(true)
  })

  it('keeps mixed precipitation discrete and snow/hail residuals melt after switching to clear', () => {
    const sim = create()
    sim.setWeather(weather('sleet'))
    simulate(sim, 5)
    expect(sim.state.particles.some((particle) => particle.kind === 'rain')).toBe(true)
    expect(sim.state.particles.some((particle) => particle.kind === 'snow')).toBe(true)
    sim.setWeather(weather('hail'))
    simulate(sim, 8)
    expect(sim.state.hailstones.length).toBeGreaterThan(0)
    const initial = sim.state.hailstones.length
    sim.setWeather(weather('clear', 0))
    simulate(sim, 25)
    expect(sim.state.hailstones.length).toBeLessThan(initial)
    expect(sim.state.waterLevel).toBeGreaterThan(0)
  })

  it('drains a bounded flood faster than heavy rain fills it and preserves ongoing precipitation', () => {
    const sim = create()
    sim.setWeather(weather('rain'))
    simulate(sim, 150)
    const wet = sim.state.waterLevel
    expect(wet).toBeGreaterThan(0.1)
    expect(wet).toBeGreaterThanOrEqual(sim.state.height * 0.95)
    expect(wet).toBeLessThanOrEqual(sim.state.height * 0.98)
    expect(sim.state.drainY).toBeGreaterThan(0)
    expect(sim.state.hasDrainable).toBe(true)
    sim.resize(480, 770, cards)
    expect(sim.state.waterLevel / sim.state.height).toBeCloseTo(wet / 550)
    sim.toggleDrain(105)
    expect(sim.state.drainX).toBeCloseTo(105)
    simulate(sim, 4)
    expect(sim.state.waterLevel).toBeLessThan(wet)
    expect(sim.state.particles.length).toBeGreaterThan(0)
    simulate(sim, 15)
    expect(sim.state.draining).toBe(false)
    expect(sim.state.drainStrength).toBeLessThan(0.02)
    expect(sim.state.particles.length).toBeGreaterThan(0)
    sim.clearAccumulations()
    expect(sim.state.waterLevel).toBe(0)
  })

  it('keeps the visible drain centered near the stage bottom at every water level', () => {
    const sim = create()
    const bottomCenter = sim.state.height - 55
    expect(sim.state.drainY).toBeCloseTo(bottomCenter)
    sim.setWeather(weather('rain'))
    simulate(sim, 10)
    expect(sim.state.waterLevel).toBeGreaterThan(0)
    expect(sim.state.waterLevel).toBeLessThan(sim.state.height * 0.8)
    expect(sim.state.drainY).toBeCloseTo(bottomCenter)
    simulate(sim, 130)
    expect(sim.state.waterLevel).toBeGreaterThan(sim.state.height * 0.95)
    expect(sim.state.drainY).toBeCloseTo(bottomCenter)
    sim.toggleDrain()
    simulate(sim, 2)
    expect(sim.state.draining).toBe(true)
    expect(sim.state.drainY).toBeCloseTo(bottomCenter)
    sim.resize(480, 770, cards)
    expect(sim.state.drainY).toBeCloseTo(706)
    sim.clearAccumulations()
    expect(sim.state.drainY).toBeCloseTo(706)
  })

  it('routes roof runoff through almost full-width stacked cards before building a drainable flood', () => {
    const width = 1350
    const height = 883
    const stacked = [
      { id: 'hero', x: 4, y: 46, width: 1342, height: 210 },
      { id: 'hourly', x: 4, y: 281, width: 1342, height: 180 },
      { id: 'daily', x: 4, y: 495, width: 1342, height: 125 },
      { id: 'details', x: 4, y: 650, width: 1342, height: 180 },
    ]
    const controls: WeatherEffectsConfig = {
      weatherType: 'rain', cloudCover: 1, cloudDensity: 1, rainRate: 0.6, snowRate: 0,
      hailRate: 0, windSpeed: 0.3, windDirection: 215, fogDensity: 0, dustRate: 0,
      thunderProbability: 0, visibility: 0.7, temperature: 17, isNight: false,
    }
    const storm = create()
    const drizzle = create()
    for (const [sim, rainRate] of [[storm, 0.6], [drizzle, 0.12]] as const) {
      sim.resize(width, height, stacked)
      sim.setWeather({ ...weather('rain'), windSpeed: 9, windDirection: 215, appearance: { ...controls, rainRate } })
    }
    simulate(storm, 125)
    simulate(drizzle, 125)
    expect(storm.state.waterLevel).toBeGreaterThan(height * 0.95)
    expect(drizzle.state.waterLevel).toBeLessThan(height * 0.3)
    expect(storm.state.particles.some((drop) => drop.kind === 'rain')).toBe(true)
    storm.toggleDrain()
    simulate(storm, 15)
    expect(storm.state.draining).toBe(false)
    expect(storm.state.waterLevel).toBeLessThan(height * 0.2)
    expect(storm.state.particles.some((drop) => drop.kind === 'rain')).toBe(true)
  })

  it('crossfades fog, leaves slow dust deposits, and clears durable surface state on demand', () => {
    const sim = create()
    sim.setWeather({ ...weather('fog'), visibility: 260 })
    simulate(sim, 5)
    expect(sim.state.fog).toBeGreaterThan(0.6)
    const opaque = sim.state.fog
    sim.setWeather(weather('dust'))
    expect(sim.state.fog).toBe(opaque)
    simulate(sim, 25)
    expect(sim.state.fog).toBeLessThan(0.01)
    expect(sim.state.dustDeposits.length).toBeGreaterThan(0)
    expect(sim.state.dustLevel).toBeGreaterThan(0)
    expect(sim.state.hasDrainable).toBe(false)
    sim.toggleDrain()
    expect(sim.state.draining).toBe(false)
    const oldParticles = sim.state.particles
    sim.clearAccumulations()
    expect(sim.state.dustLevel).toBe(0)
    expect(sim.state.dustDeposits).toHaveLength(0)
    expect(sim.state.particles).toBe(oldParticles)
  })

  it('keeps pure unmelted hail out of the drain while card snow can be melted', () => {
    const hail = create()
    hail.setWeather(weather('hail'))
    simulate(hail, 9)
    expect(hail.state.hailstones.length).toBeGreaterThan(0)
    expect(hail.state.hasDrainable).toBe(false)
    const snow = create()
    snow.resize(480, 550, [{ ...cards[1]!, x: -100, width: 680 }])
    snow.setWeather(weather('snow'))
    simulate(snow, 12)
    expect(snow.state.snowDrifts.some((item) => item.cardId === 'first')).toBe(true)
    expect(snow.state.hasDrainable).toBe(true)
    snow.toggleDrain()
    expect(snow.state.draining).toBe(true)
  })

  it('sweeps fast hail onto an actual card, bounces, settles, then melts without moving the roof', () => {
    const sim = create(19)
    const roof = { id: 'hail-roof', x: 0, y: 120, width: 480, height: 120 }
    sim.resize(480, 550, [roof])
    sim.setWeather(weather('hail'))
    let bounced = false
    for (let i = 0; i < 480; i++) {
      sim.step(1 / 120)
      if (sim.state.particles.some((particle) => particle.kind === 'hail' &&
          particle.phase === 'bouncing' && particle.vy < 0 && Math.abs(particle.y - 119.8) < 0.001)) bounced = true
    }
    expect(bounced).toBe(true)
    expect(sim.state.hailstones.some((hail) => hail.cardId === roof.id && hail.y === roof.y)).toBe(true)
    expect(sim.state.waterLevel).toBe(0)
    sim.setWeather(weather('clear', 0))
    simulate(sim, 10)
    expect(sim.state.hailstones).toHaveLength(0)
    expect(sim.state.waterLevel).toBeGreaterThan(0)
  })

  it('honors zero manual rain and lightning and independently drives manual hail and fog', () => {
    const sim = create(859)
    const controls: WeatherEffectsConfig = {
      weatherType: 'thunderstorm', cloudCover: 0.8, cloudDensity: 0.7, rainRate: 0, snowRate: 0,
      hailRate: 1, windSpeed: 0, windDirection: 0, fogDensity: 0.85, dustRate: 0,
      thunderProbability: 0, visibility: 1, temperature: -2, isNight: false,
    }
    sim.setWeather({ ...weather('thunderstorm'), appearance: controls })
    simulate(sim, 12)
    expect(sim.state.particles.some((particle) => particle.kind === 'hail')).toBe(true)
    expect(sim.state.particles.every((particle) => particle.kind !== 'rain')).toBe(true)
    expect(sim.state.fog).toBeGreaterThan(0.65)
    expect(sim.state.lightningCount).toBe(0)
    expect(sim.state.visualSeed).toBe(859)
  })

  it('uses visibility to modulate configured fog and dust without spawning other effects', () => {
    const controls: WeatherEffectsConfig = {
      weatherType: 'fog', cloudCover: 0.7, cloudDensity: 0.7, rainRate: 0, snowRate: 0,
      hailRate: 0, windSpeed: 0, windDirection: 0, fogDensity: 0.45, dustRate: 0.7,
      thunderProbability: 0, visibility: 1, temperature: 15, isNight: false,
    }
    const clearView = create(719)
    const lowVisibility = create(719)
    for (const [sim, visibility] of [[clearView, 1], [lowVisibility, 0.15]] as const) {
      sim.setWeather({ ...weather('fog'), appearance: { ...controls, visibility } })
      simulate(sim, 35)
      expect(sim.state.fog).toBeGreaterThan(0)
      expect(sim.state.particles.every((particle) => particle.kind === 'dust')).toBe(true)
    }
    expect(lowVisibility.state.fog).toBeGreaterThan(clearView.state.fog + 0.04)
    expect(lowVisibility.state.dustLevel).toBeGreaterThan(clearView.state.dustLevel)
    const noConfiguredEffects = create(719)
    noConfiguredEffects.setWeather({
      ...weather('clear'), appearance: { ...controls, weatherType: 'clear', fogDensity: 0, dustRate: 0, visibility: 0 },
    })
    simulate(noConfiguredEffects, 12)
    expect(noConfiguredEffects.state.fog).toBe(0)
    expect(noConfiguredEffects.state.particles).toHaveLength(0)
  })

  it('uses the actual lightning target ID, respects cooldown and heals local fracture paths', () => {
    const sim = create(2)
    sim.setWeather(weather('thunderstorm'))
    const seen: Array<{ time: number; cardId: string | null }> = []
    let last = 0
    for (let i = 0; i < 1600; i++) {
      sim.step(1 / 60)
      if (sim.state.lightningCount === last) continue
      last = sim.state.lightningCount
      const strike = sim.state.strikes.at(-1)!
      const fracture = sim.state.fractures.at(-1)!
      const target = cards.find((card) => card.id === strike.cardId)!
      expect(strike.y).toBe(target.y)
      expect(fracture.cardId).toBe(target.id)
      expect(fracture.paths.flat().every((point) => point.y >= target.y && point.y <= target.y + target.height)).toBe(true)
      const prior = seen.findLast((item) => item.cardId === target.id)
      if (prior) expect(sim.state.elapsedSeconds - prior.time).toBeGreaterThan(7)
      seen.push({ time: sim.state.elapsedSeconds, cardId: strike.cardId })
    }
    expect(seen.length).toBeGreaterThan(1)
    sim.setWeather(weather('clear', 0))
    simulate(sim, 6)
    expect(sim.state.fractures).toHaveLength(0)
    expect(sim.state.strikes).toHaveLength(0)
    expect(sim.state.lightningCount).toBe(last)
  })

  it('limits repeated stress and large time deltas, suppressing lightning when reduced motion is requested', () => {
    const reduced = create()
    const full = create()
    full.setWeather(weather('thunderstorm'))
    reduced.setWeather(weather('thunderstorm'), true, 'low')
    simulate(full, 2)
    simulate(reduced, 2)
    expect(reduced.state.particles.length).toBeLessThan(full.state.particles.length)
    simulate(full, 93)
    simulate(reduced, 93)
    expect(full.state.lightningCount).toBeGreaterThan(0)
    expect(reduced.state.lightningCount).toBe(0)
    expect(reduced.state.strikes).toHaveLength(0)
    full.step(10_000)
    full.step(Number.NaN)
    full.step(-1)
    expect(full.state.particles.length).toBeLessThan(300)
    expect(full.state.ripples.length).toBeLessThan(150)
    expect(full.state.beads.length).toBeLessThan(150)
    expect(full.state.particles.every((particle) => Number.isFinite(particle.x) && Number.isFinite(particle.y))).toBe(true)
  })
})
