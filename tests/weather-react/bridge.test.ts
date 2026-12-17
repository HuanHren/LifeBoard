import { describe, expect, it } from 'vitest'
import { readWeatherChildMessage, WEATHER_BRIDGE_CHANNEL } from '@/modules/weather/react/weatherBridge'
import { forecastWeatherType, presetableWeather, sceneForecastConfig, sceneSunProgress } from '@/modules/weather/react/weatherModel'

const envelope = { channel: WEATHER_BRIDGE_CHANNEL, version: 1 }

describe('Next Weather / LifeBoard bridge', () => {
  it('accepts only known routes and constrained city actions', () => {
    expect(readWeatherChildMessage({ ...envelope, type: 'navigate', target: 'cities' })).toMatchObject({ target: 'cities' })
    expect(readWeatherChildMessage({ ...envelope, type: 'navigate', target: 'https://outside.test' })).toBeNull()
    expect(readWeatherChildMessage({ ...envelope, type: 'position', latitude: 20, longitude: 10 })).toBeNull()
    expect(readWeatherChildMessage({ ...envelope, version: 2, type: 'ready' })).toBeNull()
    expect(readWeatherChildMessage({ ...envelope, type: 'search', id: 2, query: '  Oslo  ' })).toMatchObject({ query: 'Oslo' })
    expect(readWeatherChildMessage({ ...envelope, type: 'search', id: -1, query: 'Oslo' })).toBeNull()
    expect(readWeatherChildMessage({ ...envelope, type: 'search', id: 2, query: 'x'.repeat(201) })).toBeNull()
    expect(readWeatherChildMessage({ ...envelope, type: 'choose', id: 1, resultId: 'bad/url' })).toBeNull()
    expect(readWeatherChildMessage({ ...envelope, type: 'choose', id: 1, resultId: 'result-5' })).toBeTruthy()
  })

  it('keeps reference presets and weather-to-particle mappings', () => {
    expect(presetableWeather('hail', 21.5)).toMatchObject({ time: 21.5, cloudCover: .8, hailCount: 30, speed: 2, particleCount: 5 })
    expect(presetableWeather('sandstorm', 12)).toMatchObject({ sandDensity: .6, wind: 0 })
    expect(forecastWeatherType(99, 2000, 11, 9)).toBe('hail')
    expect(forecastWeatherType(75, 4000, 11, 9)).toBe('snowy')
    expect(forecastWeatherType(2, 1000, 55, 0)).toBe('sandstorm')
    expect(forecastWeatherType(48, 1000, 55, 0)).toBe('foggy')
    expect(sceneForecastConfig({ type: 'rainy', temperature: 20, apparentTemperature: 19, locationName: 'QA',
      sunProgress: .5, isDay: true, windGusts: 11, windDirection: 90, windSpeed: 12, humidity: 80,
      rain: 2, showers: 0, snowfall: 0, precipitation: 2, visibility: 9000, cloudCover: 80, weatherCode: 95 }, 12)).toMatchObject({
        particleCount: 120, speed: 1.6, thunder: true, cloudCover: .8, temperature: 10,
      })
  })

  it('uses the provider wall-clock data without the browser timezone', () => {
    expect(sceneSunProgress('2030-12-04T12:00', '2030-12-04T06:00', '2030-12-04T18:00', true)).toBe(.5)
    expect(sceneSunProgress('2030-12-04T19:00', '2030-12-04T06:00', '2030-12-04T18:00', false)).toBe(-1)
    expect(sceneSunProgress('bad', null, null, true)).toBe(.5)
  })
})
