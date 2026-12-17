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
      rainRate: 0, snowRate: 0, hailRate: 0, windSpeed: .2, fogDensity: 0, dustRate: 0,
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

  it('increases actual cloud geometry with coverage, scales thickness independently, and forces storm density', () => {
    const counts = [0, .35, .64, 1].map((cover) => inspect(fixture(cover)).puffs.length)
    expect(counts.every((value, i) => i === 0 || value > (counts[i - 1] ?? 0))).toBe(true)
    const thin = inspect(fixture(.65, .05)).puffs
    const dense = inspect(fixture(.65, .95)).puffs
    expect(thin).toHaveLength(dense.length)
    expect(dense).not.toEqual(thin)
    const storm = fixture(.05, .05)
    storm.weather = { ...storm.weather, type: 'thunderstorm' }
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
    expect(inspect(frozen).fills('#e5f4fd')).toBe(true)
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
