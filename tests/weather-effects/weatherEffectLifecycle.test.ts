import { describe, expect, it } from 'vitest'
import { hasWeatherEffectMotion } from '@/modules/weather/effects/weatherEffectLifecycle'
import { normalizeWeatherEffect, normalizeWeatherEffectsConfig } from '@/modules/weather/effects/normalizeWeatherEffects'

const clean = normalizeWeatherEffect({
  type: 'clear',
  intensity: 0,
  appearance: normalizeWeatherEffectsConfig({ weatherType: 'clear', cloudCover: 0, cloudDensity: 1 }),
})
const inactive = {
  weather: clean, draining: false, drainStrength: 0, motionTail: 0,
  hasTransient: false, hasAccumulation: false,
}

describe('single weather frame continuation', () => {
  it('stops when truly idle even with cloud density but no cloud cover', () => {
    expect(hasWeatherEffectMotion(inactive)).toBe(false)
  })

  it('lets a closing dry drain fade to exact zero, then stops', () => {
    expect(hasWeatherEffectMotion({ ...inactive, drainStrength: .002 })).toBe(true)
    expect(hasWeatherEffectMotion({ ...inactive, draining: true })).toBe(true)
    expect(hasWeatherEffectMotion(inactive)).toBe(false)
  })

  it.each(['rainRate', 'snowRate', 'hailRate', 'fogDensity', 'dustRate', 'windSpeed', 'thunderProbability'] as const)(
    'keeps channel %s independent of overall effect intensity', (channel) => {
      const weather = { ...clean, appearance: normalizeWeatherEffectsConfig({ ...clean.appearance, [channel]: .4 }) }
      expect(hasWeatherEffectMotion({ ...inactive, weather })).toBe(true)
    },
  )

  it('keeps transition and transient tails but not inactive appearance-only fog blockers', () => {
    expect(hasWeatherEffectMotion({ ...inactive, motionTail: .1 })).toBe(true)
    expect(hasWeatherEffectMotion({ ...inactive, hasTransient: true })).toBe(true)
    expect(hasWeatherEffectMotion({ ...inactive, hasAccumulation: true })).toBe(true)
    const lowVisibility = { ...clean, appearance: normalizeWeatherEffectsConfig({ ...clean.appearance, visibility: .2 }) }
    expect(hasWeatherEffectMotion({ ...inactive, weather: lowVisibility })).toBe(false)
  })
})
