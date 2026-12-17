import { expect, it } from 'vitest'
import { resolveWeatherVisual, classifyPrecipitation } from './visualModel'

it('never interprets canonical or WMO values as Xiaomi', () => {
  expect(resolveWeatherVisual({ source: 'xiaomi', code: '03', isDay: false }).scene).toBe('night-rain')
  expect(resolveWeatherVisual({ source: 'canonical', code: 3, isDay: false }).scene).toBe('night-cloudy')
  expect(resolveWeatherVisual({ source: 'xiaomi', code: 33 }).kind).toBe('wind')
  expect(resolveWeatherVisual({ source: 'xiaomi', code: 33 }).intensity).toBe('storm')
  expect(resolveWeatherVisual({ source: 'wmo', code: 33 }).kind).not.toBe('wind')
})

it('keeps a secondary hazard while preferring snow and preserves night haze', () => {
  expect(resolveWeatherVisual({ source: 'caiyun', code: 'HEAVY_SNOW', secondary: ['rain', 'haze'], thunder: true }))
    .toMatchObject({ kind: 'snow', secondary: ['rain', 'haze'], thunder: true })
  expect(resolveWeatherVisual({ source: 'canonical', code: 10045, isDay: false }).scene).toBe('night-haze')
  expect(resolveWeatherVisual({ source: 'wmo', code: 99 }).kind).toBe('hail')
})

it('keeps radar scores separate from physical rain and classifies exact boundaries', () => {
  expect([.03, .031, .25, .35, .48].map(value => classifyPrecipitation({ unit: 'caiyun-radar', value })))
    .toEqual([null, 'light', 'moderate', 'heavy', 'storm'])
  expect(classifyPrecipitation({ unit: 'mm/h', value: .35 })).toBe('light')
})

it('uses the supplied city wall clock around both solar boundaries', () => {
  for (const localHour of [6-35/60, 6, 18, 18+35/60]) {
    expect(resolveWeatherVisual({ source: 'wmo', code: 0, localHour, sunriseHour: 6, sunsetHour: 18 }).solar).toBe('twilight')
  }
  expect(resolveWeatherVisual({ source: 'wmo', code: 0, localHour: 12, sunriseHour: 6, sunsetHour: 18, isDay: false }).solar).toBe('day')
  expect(resolveWeatherVisual({ source: 'caiyun', code: 'CLEAR_NIGHT' }).scene).toBe('night-clear')
})

it('maps provider-only condition codes to the intended hazards without leaking across namespaces', () => {
  expect([49, 53, 54, 55, 56, 57, 58, 301, 302].map(code => resolveWeatherVisual({ source: 'xiaomi', code }).kind))
    .toEqual(['fog', 'haze', 'haze', 'haze', 'haze', 'fog', 'fog', 'rain', 'snow'])
  expect(['LIGHT_HAZE', 'HEAVY_HAZE', 'SAND', 'DUST', 'WIND', 'FOG', 'STORM_SNOW'].map(code =>
    resolveWeatherVisual({ source: 'caiyun', code }).kind))
    .toEqual(['haze', 'haze', 'sand', 'dust', 'wind', 'fog', 'snow'])
  expect(resolveWeatherVisual({ source: 'xiaomi', code: 10 }).thunder).toBe(true)
  expect(resolveWeatherVisual({ source: 'wmo', code: 10045 }).kind).toBe('cloud')
  expect(resolveWeatherVisual({ source: 'canonical', code: '10046' }).kind).toBe('dust')
})

it('falls back for unavailable clocks, handles a day interval crossing local midnight', () => {
  expect(resolveWeatherVisual({ source: 'wmo', code: 0, localHour: 23, sunriseHour: 16, sunsetHour: 3 }).solar).toBe('day')
  expect(resolveWeatherVisual({ source: 'wmo', code: 0, localHour: NaN, sunriseHour: 6, sunsetHour: 18, isDay: false }).solar).toBe('night')
  expect(classifyPrecipitation({ unit: 'caiyun-radar', value: 1.01 })).toBeNull()
})
