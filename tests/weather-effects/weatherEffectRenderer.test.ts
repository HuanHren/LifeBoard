import { describe, expect, it } from 'vitest'
import { createWeatherEffectRenderer } from '../../src/modules/weather/effects/weatherEffectRenderer'
import { createWeatherEffectSimulation } from '../../src/modules/weather/effects/weatherEffectSimulation'

function fixture(cloudCover = .05, cloudDensity = .25, isNight = false, seed = 404) {
  const simulation = createWeatherEffectSimulation(seed)
  simulation.resize(390, 640, [{ id: 'hero', x: 10, y: 20, width: 370, height: 340 }])
  const state = simulation.state
  state.weather = {
    ...state.weather,
    appearance: {
      weatherType: 'clear', cloudCover, cloudDensity, isNight, windDirection: 210,
      rainRate: 0, snowRate: 0, hailRate: 0, windSpeed: 0, fogDensity: 0, dustRate: 0,
      thunderProbability: 0, visibility: 1, temperature: 19,
    },
  }
  return state
}

function inspect(state: ReturnType<typeof fixture>, renderer = createWeatherEffectRenderer()) {
  const calls: unknown[][] = []
  const ctx = new Proxy({}, {
    get(_target, key) {
      return (...args: unknown[]) => {
        calls.push([key, ...args])
        if (String(key).includes('Gradient')) {
          return { addColorStop(...stop: unknown[]) { calls.push(['stop', ...stop]) } }
        }
      }
    },
    set(_target, key, value: unknown) {
      calls.push(['set', key, typeof value === 'object' ? 'gradient' : value])
      return true
    },
  }) as CanvasRenderingContext2D
  renderer.render(ctx, state)
  return {
    calls,
    gradients: calls.filter(([key]) => key === 'stop'),
    puffs: calls.filter(([key]) => key === 'scale'),
    fills(color: string) {
      return calls.some(([key, field, value]) => key === 'set' && field === 'fillStyle' && value === color)
    },
  }
}

describe('procedural weather artwork', () => {
  it('draws seeded sunny and starry sky within the hero bounds and preserves the canvas state', () => {
    const day = inspect(fixture())
    const night = inspect(fixture(.05, .25, true))
    expect(day.calls).toContainEqual(['roundRect', 10, 20, 370, 340, 22.2])
    expect(day.calls.filter(([op]) => op === 'save')).toHaveLength(
      day.calls.filter(([op]) => op === 'restore').length,
    )
    expect(day.fills('#fff0ba')).toBe(true)
    expect(night.fills('#e1eaff')).toBe(true)
    expect(night.fills('#d7e8ff')).toBe(true)
    expect(night.fills('#fff0ba')).toBe(false)
    expect(night.calls).toEqual(inspect(fixture(.05, .25, true)).calls)
    expect(night.calls).not.toEqual(inspect(fixture(.05, .25, true, 405)).calls)
  })

  it('keeps faint sky available in Preview without a live forecast hero', () => {
    const setup = fixture(.05, .25, true)
    setup.cards = [{ id: 'city-setup', x: 10, y: 35, width: 370, height: 220 }]
    const withCard = inspect(setup)
    expect(withCard.calls).toContainEqual(['roundRect', 10, 35, 370, 220, 22.2])
    expect(withCard.fills('#e1eaff')).toBe(true)
    setup.cards = []
    const noCard = inspect(setup)
    expect(noCard.calls.some(([op, x, y]) => op === 'roundRect' && Number(x) > setup.width / 2 && y === 0)).toBe(true)
    expect(noCard.fills('#e1eaff')).toBe(true)
    expect(noCard.gradients).not.toEqual(withCard.gradients)
  })

  it('increases actual cloud geometry with coverage, scales thickness independently, and respects explicit zero in a storm', () => {
    const counts = [0, .35, .64, 1].map((cover) => inspect(fixture(cover)).puffs.length)
    expect(counts.every((value, i) => i === 0 || value > (counts[i - 1] ?? 0))).toBe(true)
    const thin = inspect(fixture(.65, .05)).puffs
    const dense = inspect(fixture(.65, .95)).puffs
    expect(thin).toHaveLength(dense.length)
    expect(dense).not.toEqual(thin)
    const storm = fixture(0, .95)
    storm.weather = { ...storm.weather, type: 'thunderstorm' }
    expect(inspect(storm).puffs.length).toBe(counts[0])
    storm.weather = { ...storm.weather, appearance: undefined }
    expect(inspect(storm).puffs.length).toBeGreaterThan(counts[1] ?? 0)
  })

  it('shows weather-specific static marks without time changes when motion is reduced', () => {
    const frozen = fixture()
    frozen.weather = { ...frozen.weather, type: 'rain', intensity: .65, appearance: undefined }
    frozen.reducedMotion = true
    const rain = inspect(frozen)
    expect(rain.calls).toContainEqual(['set', 'strokeStyle', '#99cde5'])
    frozen.elapsedSeconds = 600
    expect(inspect(frozen).calls).toEqual(rain.calls)
    frozen.weather = { ...frozen.weather, type: 'snow' }
    expect(inspect(frozen).calls).toContainEqual(['set', 'strokeStyle', '#ebf8ff'])
  })

  it('composes explicit static channels, independent fog, and retained dust in clear conditions', () => {
    const state = fixture(0)
    state.reducedMotion = true
    state.weather = { ...state.weather, appearance: { ...state.weather.appearance!, rainRate: .75, snowRate: .7, hailRate: .6, windSpeed: .1, fogDensity: .65 } }
    state.dustLevel = .55
    const { calls, fills } = inspect(state)
    expect(calls).toContainEqual(['set', 'strokeStyle', '#99cde5'])
    expect(calls).toContainEqual(['set', 'strokeStyle', '#ebf8ff'])
    expect(calls).toContainEqual(['set', 'strokeStyle', '#88b1d5'])
    expect(calls).toContainEqual(['set', 'strokeStyle', '#a4cdd4'])
    expect(fills('#b2d9e2')).toBe(true)
    expect(fills('#d4a371')).toBe(true)
  })

  it('keeps the world bolt outside the card clip and heals only the clipped decor', () => {
    const state = fixture()
    state.strikes.push({ id: 1, cardId: 'hero', x: 120, y: 94, age: .09, life: .6, alpha: .9,
      paths: [[{ x: 200, y: -28 }, { x: 154, y: 36 }, { x: 120, y: 94 }]] })
    state.fractures.push({ id: 2, cardId: 'hero', x: 120, y: 94, age: 1.2, life: 20, alpha: .7,
      paths: [[{ x: 120, y: 94 }, { x: 122, y: 124 }, { x: 105, y: 170 }]] })
    state.thunderFlash = .8
    const active = inspect(state)
    const clipEnd = active.calls.findLastIndex(([method]) => method === 'clip')
    const worldStart = active.calls.findIndex(([method, x, y]) => method === 'moveTo' && x === 200 && y === -28)
    expect(worldStart).toBeGreaterThan(clipEnd)
    expect(active.fills('#51383e')).toBe(true)
    expect(active.fills('#f1d8bd')).toBe(true)
    expect(active.calls.some(([method, x, y, , , , radius]) => method === 'createRadialGradient' && x === 120 && y === 94 && Number(radius) > 70)).toBe(true)
    state.reducedMotion = true
    const still = inspect(state)
    expect(still.calls).not.toContainEqual(['moveTo', 200, -28])
    expect(still.calls).not.toContainEqual(['set', 'strokeStyle', '#dce8ff'])
    expect(still.fills('#f1d8bd')).toBe(true)
  })

  it('does not paint a flash for storms without a live strike', () => {
    const state = fixture()
    state.weather = { ...state.weather, type: 'thunderstorm' }
    const idle = inspect(state)
    state.thunderFlash = 1
    expect(inspect(state).calls).toEqual(idle.calls)
    state.strikes.push({ id: 1, cardId: 'hero', x: 120, y: 94, age: .09, life: .6, alpha: .9,
      paths: [[{ x: 200, y: -28 }, { x: 120, y: 94 }]] })
    state.reducedMotion = true
    const still = inspect(state)
    expect(still.calls).not.toContainEqual(['moveTo', 200, -28])
    expect(still.calls).not.toContainEqual(['stop', 0, 'rgba(182,205,250,.32)'])
  })

  it('displaces only underwater highlights over time and draws the drain at the chosen origin', () => {
    const state = fixture()
    state.waterLevel = 550
    state.drainX = 175
    state.drainY = 90
    state.drainStrength = .75
    state.draining = true
    const first = inspect(state)
    const caustic = first.calls.filter(([method]) => method === 'bezierCurveTo')
    expect(caustic.length).toBeGreaterThan(6)
    expect(first.fills('#0e273e')).toBe(true)
    expect(first.calls.some(([method, x, y]) => method === 'ellipse' && x === 175 && y === 90)).toBe(true)
    state.elapsedSeconds = 1.3
    expect(inspect(state).calls.filter(([method]) => method === 'bezierCurveTo')).not.toEqual(caustic)
    expect(inspect(state).calls.some(([method, field]) => method === 'set' && field === 'filter')).toBe(false)
  })

  it('draws joined roof and floor snow fields and distinct crystal topologies', () => {
    const state = fixture(0)
    state.snowPacks = [
      { cardId: 'hero', x: 10, y: 20, width: 370, heights: [3, 12, 7, 17] },
      { cardId: null, x: 0, y: 640, width: 390, heights: [7, 9, 12, 6] },
    ]
    const packed = inspect(state)
    expect(packed.calls).toContainEqual(['moveTo', 10, 20])
    expect(packed.calls).toContainEqual(['moveTo', 0, 640])
    expect(packed.calls.filter(([method]) => method === 'quadraticCurveTo')).toHaveLength(6)
    state.snowPacks = []
    const counts = [0, 1, 2].map((id) => {
      state.particles = [{ id, kind: 'snow', phase: 'falling', age: 0, life: 3, radius: 2, alpha: .7,
        x: 40, y: 90, prevX: 40, prevY: 80, vx: 0, vy: 30, bounces: 0 }]
      return inspect(state).calls.filter(([method]) => method === 'lineTo').length
    })
    expect(new Set(counts).size).toBe(3)
  })

  it('takes a smooth intermediate step at nightfall and snaps only for reduced motion', () => {
    const renderer = createWeatherEffectRenderer()
    const day = inspect(fixture(), renderer)
    const dusk = fixture(.05, .25, true)
    dusk.elapsedSeconds = .06
    const transition = inspect(dusk, renderer)
    const night = inspect(fixture(.05, .25, true))
    expect(transition.gradients).not.toEqual(day.gradients)
    expect(transition.gradients).not.toEqual(night.gradients)
    dusk.reducedMotion = true
    expect(inspect(dusk, renderer).calls).toEqual(night.calls)
    dusk.elapsedSeconds = 21
    expect(inspect(dusk, renderer).calls).toEqual(night.calls)
  })
})
