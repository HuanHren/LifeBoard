import type { NormalizedWeatherEffect } from './weatherEffectTypes'

interface WeatherEffectMotionState {
  readonly weather: NormalizedWeatherEffect
  readonly draining: boolean
  readonly drainStrength: number
  readonly motionTail: number
  readonly hasTransient: boolean
  readonly hasAccumulation: boolean
}

/** Decide whether the current animation frame needs a successor. Visibility and user motion settings are caller gates. */
export function hasWeatherEffectMotion(state: WeatherEffectMotionState) {
  if (state.draining || state.drainStrength > 0 || state.motionTail > 0 || state.hasTransient || state.hasAccumulation) {
    return true
  }
  const appearance = state.weather.appearance
  if (!appearance) return state.weather.intensity > 0
  return appearance.isNight || appearance.cloudCover > 0 ||
    appearance.rainRate > 0 || appearance.snowRate > 0 || appearance.hailRate > 0 ||
    appearance.windSpeed > 0 || appearance.fogDensity > 0 || appearance.dustRate > 0 ||
    appearance.thunderProbability > 0
}
