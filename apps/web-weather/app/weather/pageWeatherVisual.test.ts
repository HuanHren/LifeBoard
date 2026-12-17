import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG, type WeatherData } from '../../../../src/modules/weather/react/weatherTypes'
import { activeWeatherVisual } from './pageWeatherVisual'

function live(partial: Partial<WeatherData>): WeatherData {
  return {
    type: 'rainy', temperature: 3, apparentTemperature: 1, isDay: false, sunProgress: -1,
    locationName: 'Fixture', rain: 4, showers: 1, snowfall: 0, precipitation: 5,
    cloudCover: 90, windSpeed: 36, windDirection: 90, windGusts: 42, humidity: 86,
    visibility: 4500, weatherCode: 63, ...partial,
  }
}

describe('active weather scene inputs', () => {
  it('uses canonical live data and signed, unit-correct current crosswind', () => {
    const scene = activeWeatherVisual('rainy', DEFAULT_CONFIG, live({}), { sunrise: '07:06', sunset: '17:08' }, 21, false)
    expect(scene?.visual).toMatchObject({ kind: 'rain', intensity: 'moderate', scene: 'night-rain' })
    expect(scene?.wind).toBeCloseTo(-10)
  })
  it('uses city-local twilight but never supplies an unselected live scene', () => {
    expect(activeWeatherVisual('sunny', DEFAULT_CONFIG, null, null, 21, false)).toBe(null)
    const scene = activeWeatherVisual('sunny', DEFAULT_CONFIG, live({ type: 'sunny', rain: 0, showers: 0, weatherCode: 0 }), {
      sunrise: '2026-06-12T06:15', sunset: '2026-06-12T19:00',
    }, 18.7, false)
    expect(scene?.visual.scene).toBe('twilight-dusk')
  })
  it('does not reuse actual rain in an explicit clear preview', () => {
    const scene = activeWeatherVisual('sunny', { ...DEFAULT_CONFIG, time: 23 }, live({}), null, 13, true)
    expect(scene?.visual.scene).toBe('night-clear')
    expect(scene?.wind).toBe(0)
  })
})
