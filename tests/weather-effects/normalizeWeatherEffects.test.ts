import { describe, expect, it } from 'vitest'
import {
  makeWeatherEffectPreset,
  normalizeWeatherEffect,
  normalizeWeatherEffectsConfig,
  withWeatherEffectsConfig,
  weatherEffectFromForecast,
  type WeatherEffectForecastInput,
} from '@/modules/weather/effects/normalizeWeatherEffects'
import { WEATHER_EFFECT_TYPES } from '@/modules/weather/effects/weatherEffectTypes'
import { adaptLegacyWeatherSnapshot, adaptProviderSnapshotForDisplay } from '@/modules/weather/providers/weatherSnapshotAdapters'
import { createLegacySnapshot } from '../weather-w3/fixtures'

function forecast(
  code: number,
  input: Partial<WeatherEffectForecastInput['current']> = {},
  provider: WeatherEffectForecastInput['provider'] = 'openMeteo',
): WeatherEffectForecastInput {
  return {
    provider,
    current: {
      condition: { code },
      rain: null, showers: null, snowfall: null, cloudCover: null,
      windSpeed: null, windDirection: null, visibility: null,
      ...input,
    },
    units: { precipitation: 'mm', windSpeed: 'km/h', visibility: 'km' },
  }
}

describe('weather effects normalization', () => {
  it('retains explicitly provided physical values and returns an immutable result', () => {
    const input = {
      type: 'rain', intensity: .7, rainRate: 12, snowRate: 0, windSpeed: 5,
      windDirection: 30, thunder: false, dustRate: 0, visibility: 8_000,
    } as const
    const result = normalizeWeatherEffect(input)
    expect(result).toEqual(input)
    expect(Object.isFrozen(result)).toBe(true)
  })

  it('keeps untrusted input finite, bounds visual strength and wraps bearings', () => {
    expect(normalizeWeatherEffect({
      type: 'bad', intensity: 2, dustRate: -1, windDirection: -450,
      rainRate: Infinity, snowRate: -1, windSpeed: NaN, visibility: -1, thunder: 'true',
    })).toEqual({
      type: 'partly-cloudy', intensity: 1, dustRate: 0, windDirection: 270,
      rainRate: 0, snowRate: 0, windSpeed: 0, visibility: 0, thunder: false,
    })
    expect(normalizeWeatherEffect({ windDirection: 720 }).windDirection).toBe(0)
    expect(normalizeWeatherEffect({ intensity: NaN }).intensity).toBe(0)
    expect(normalizeWeatherEffect()).toMatchObject({ type: 'partly-cloudy', rainRate: 0, snowRate: 0 })
  })

  it('maps every case with deterministic preview strengths, including zero', () => {
    const presets = WEATHER_EFFECT_TYPES.map((type) => makeWeatherEffectPreset(type, .7))
    expect(presets.map((item) => item.type)).toEqual(WEATHER_EFFECT_TYPES)
    expect(presets.every((item) => item.intensity === .7 && Object.isFrozen(item))).toBe(true)
    expect(makeWeatherEffectPreset('rain', 0)).toMatchObject({ intensity: 0, rainRate: 0 })
    expect(makeWeatherEffectPreset('thunderstorm', .7).thunder).toBe(true)
    expect(makeWeatherEffectPreset('thunderstorm', 0).thunder).toBe(false)
    expect(makeWeatherEffectPreset('snow', .7).snowRate).toBeGreaterThan(0)
    expect(makeWeatherEffectPreset('sleet', .7)).toMatchObject({ rainRate: expect.any(Number), snowRate: expect.any(Number) })
    expect(makeWeatherEffectPreset('dust', 2).dustRate).toBe(1)
    expect(makeWeatherEffectPreset('wind', .7).windSpeed).toBeGreaterThan(makeWeatherEffectPreset('clear', .7).windSpeed)
    expect(makeWeatherEffectPreset('fog', .7).visibility).toBeLessThan(makeWeatherEffectPreset('clear', .7).visibility)
    expect(makeWeatherEffectPreset('hail', .7)).toEqual(makeWeatherEffectPreset('hail', .7))
  })
})

describe('live weather effects', () => {
  it.each([
    [0, 'clear'], [1, 'clear'], [2, 'partly-cloudy'], [3, 'overcast'], [10_003, 'overcast'],
    [45, 'fog'], [10_045, 'fog'], [55, 'rain'], [82, 'rain'], [95, 'thunderstorm'],
    [85, 'snow'], [67, 'sleet'], [10_046, 'dust'], [99, 'hail'], [96, 'hail'],
    [NaN, 'partly-cloudy'], [147, 'partly-cloudy'],
  ] as const)('classifies canonical display code %s as %s', (code, type) => {
    const effect = weatherEffectFromForecast(forecast(code))
    expect(effect.type).toBe(type)
    expect(effect.rainRate).toBe(0)
    expect(effect.snowRate).toBe(0)
  })

  it('converts known wind and visibility units without substituting gusts', () => {
    const snapshot = forecast(0, { windSpeed: 54, windDirection: 400, visibility: 8 })
    expect(weatherEffectFromForecast(snapshot)).toMatchObject({
      type: 'wind', windSpeed: 15, windDirection: 40, visibility: 8_000,
    })
    expect(weatherEffectFromForecast({ ...snapshot, units: {
      precipitation: 'mm', windSpeed: 'unrecognized', visibility: 'unrecognized',
    } })).toMatchObject({ type: 'clear', windSpeed: 0, visibility: 0 })
    expect(weatherEffectFromForecast(forecast(45, { windSpeed: 54 })).type).toBe('fog')
    expect(weatherEffectFromForecast(forecast(147, { windSpeed: 100 })).type).toBe('partly-cloudy')
  })

  it('uses Open-Meteo timed rain+showers and snowfall without double-counting total precipitation', () => {
    expect(weatherEffectFromForecast(forecast(71, {
      rain: 2, showers: 1, snowfall: 1.5, precipIntervalSeconds: 900,
    }))).toMatchObject({ type: 'sleet', rainRate: 12, snowRate: 6 })
    expect(weatherEffectFromForecast(forecast(63, {
      rain: 2, showers: 1, snowfall: 0, precipIntervalSeconds: 1800,
    }))).toMatchObject({ type: 'rain', rainRate: 6, snowRate: 0 })
    expect(weatherEffectFromForecast(forecast(99, {
      rain: 2, snowfall: 1, precipIntervalSeconds: 900,
    }))).toMatchObject({ type: 'hail', thunder: true })
  })

  it('uses real weather codes but does not misreport unavailable or unverified amounts as rates', () => {
    const amounts = { rain: 2, snowfall: 1, precipIntervalSeconds: 900 }
    for (const provider of ['xiaomi', 'caiyun'] as const) {
      expect(weatherEffectFromForecast(forecast(65, amounts, provider))).toMatchObject({
        type: 'rain', rainRate: 0, snowRate: 0,
      })
    }
    for (const interval of [undefined, 0, Infinity]) {
      expect(weatherEffectFromForecast(forecast(75, { ...amounts, precipIntervalSeconds: interval })))
        .toMatchObject({ type: 'snow', rainRate: 0, snowRate: 0 })
    }
    expect(weatherEffectFromForecast(forecast(61)).intensity).toBeLessThan(weatherEffectFromForecast(forecast(65)).intensity)
    expect(weatherEffectFromForecast(forecast(72)).type).toBe('partly-cloudy')
    expect(weatherEffectFromForecast(null)).toMatchObject({ type: 'partly-cloudy', intensity: 0, dustRate: 0 })
  })
})

it('keeps the documented Open-Meteo interval and hazard through the runtime/display adapter round trip', () => {
  const fixture = createLegacySnapshot()
  const source = {
    ...fixture,
    current: {
      ...fixture.current, condition: { code: 99, label: 'test', shortLabel: 'test' },
      precipIntervalSeconds: 900, rain: 2, showers: 1, snowfall: 1.5,
    },
  }
  const display = adaptProviderSnapshotForDisplay(adaptLegacyWeatherSnapshot(source))
  expect(display.current).toMatchObject({ precipIntervalSeconds: 900, effectConditionCode: 99 })
  expect(display.current.condition.code).toBe(95)
  expect(weatherEffectFromForecast(display)).toMatchObject({
    type: 'hail', rainRate: 12, snowRate: 6, thunder: true,
  })

  const old = adaptProviderSnapshotForDisplay(adaptLegacyWeatherSnapshot(fixture))
  expect(old.current).not.toHaveProperty('precipIntervalSeconds')
  expect(old.current).not.toHaveProperty('effectConditionCode')
  expect(weatherEffectFromForecast(old).rainRate).toBe(0)
})

describe('public normalized composition', () => {
  it('normalizes aliases, strengths, bearings, Celsius and night independently', () => {
    const input = normalizeWeatherEffectsConfig({
      weatherType: ' THUNDERSTORM-WITH-HAIL ', cloudCover: 9, cloudDensity: -.3,
      rainRate: Infinity, snowRate: .4, hailRate: .8, windSpeed: 4,
      windDirection: -30, fogDensity: NaN, dustRate: .1, thunderProbability: 4,
      visibility: -.5, temperature: -12, isNight: true,
    })
    expect(input).toEqual({
      weatherType: 'hail', cloudCover: 1, cloudDensity: 0,
      rainRate: 0, snowRate: .4, hailRate: .8, windSpeed: 1, windDirection: 330,
      fogDensity: 0, dustRate: .1, thunderProbability: 1, visibility: 0,
      temperature: -12, isNight: true,
    })
    expect(Object.isFrozen(input)).toBe(true)
    expect(normalizeWeatherEffectsConfig({ weatherType: 'unknown' }).weatherType).toBe('partly-cloudy')
    expect(normalizeWeatherEffectsConfig({ weatherType: 'freezing rain' }).weatherType).toBe('sleet')
  })

  it('keeps live quantities apart from visual fallback and metadata', () => {
    const live = weatherEffectFromForecast(forecast(65, {
      cloudCover: 83, temperature: 11, isDay: false, visibility: 3, windSpeed: 18,
    }, 'xiaomi'))
    expect(live).toMatchObject({ rainRate: 0, windSpeed: 5 })
    expect(live.appearance).toMatchObject({
      weatherType: 'rain', cloudCover: .83, visibility: .3, temperature: 11, isNight: true,
    })
    expect(live.appearance?.rainRate).toBeGreaterThan(0)
    expect(live.appearance?.cloudDensity).toBeGreaterThan(.6)
    expect(weatherEffectFromForecast(forecast(45, { visibility: 0 })).appearance?.visibility).toBe(0)
  })

  it('has visibly different cloud bands and hail/lightning composition', () => {
    const clear = makeWeatherEffectPreset('clear', .8).appearance
    const partly = makeWeatherEffectPreset('partly-cloudy', .8).appearance
    const overcast = makeWeatherEffectPreset('overcast', .8).appearance
    const hail = makeWeatherEffectPreset('hail', .8).appearance
    const storm = makeWeatherEffectPreset('thunderstorm', .8).appearance
    expect(clear?.cloudCover).toBeLessThan(partly?.cloudCover ?? 0)
    expect(partly?.cloudCover).toBeLessThan(overcast?.cloudCover ?? 0)
    expect(hail?.hailRate).toBeGreaterThan(0)
    expect(storm?.thunderProbability).toBeGreaterThan(hail?.thunderProbability ?? 0)
    expect(makeWeatherEffectPreset('snow', .8).appearance?.hailRate).toBe(0)
  })

  it('converts only explicit preview overrides at stable simulation reference scales', () => {
    const live = weatherEffectFromForecast(forecast(63, { rain: 2, precipIntervalSeconds: 900, isDay: false }))
    const custom = withWeatherEffectsConfig(live, {
      rainRate: .5, snowRate: .25, windSpeed: .5, visibility: .8, thunderProbability: 0,
    })
    expect(custom).toMatchObject({ rainRate: 20, snowRate: 3, windSpeed: 15, visibility: 8_000, thunder: false })
    expect(custom.appearance).toMatchObject({ rainRate: .5, snowRate: .25, windSpeed: .5, visibility: .8, isNight: true })
    expect(live.rainRate).toBe(8)
    expect(withWeatherEffectsConfig(live, { rainRate: 0 }).rainRate).toBe(0)
    expect(withWeatherEffectsConfig(live, { cloudDensity: .2 }).rainRate).toBe(8)
    expect(withWeatherEffectsConfig(live, { weatherType: 'dust' })).toMatchObject({
      type: 'dust', rainRate: 0, appearance: { isNight: true, dustRate: expect.any(Number) },
    })
  })
})


it('keeps explicit zero cloud cover and independent mixed channels in a rain preview', () => {
  const rain = makeWeatherEffectPreset('rain', .8)
  const mixed = withWeatherEffectsConfig(rain, {
    cloudCover: 0, cloudDensity: 1, fogDensity: .6,
    rainRate: .4, snowRate: .3, dustRate: .2, hailRate: .1,
  })
  expect(mixed.type).toBe('rain')
  expect(mixed.appearance).toMatchObject({
    cloudCover: 0, cloudDensity: 1, fogDensity: .6,
    rainRate: .4, snowRate: .3, dustRate: .2, hailRate: .1,
  })
  expect(rain.appearance?.cloudCover).toBeGreaterThan(0)
})

it('treats malformed visibility units as unknown rather than throwing or fabricating a measurement', () => {
  const source = forecast(3, { visibility: 10 })
  const effect = weatherEffectFromForecast({
    ...source, units: { ...source.units, visibility: 34 as unknown as string },
  })
  expect(effect.visibility).toBe(0)
  expect(effect.appearance?.visibility).toBe(1)
})
