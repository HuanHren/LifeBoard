import { describe, expect, it } from 'vitest'
import { conditionWeatherScene, sceneForecastConfig, weatherDisplayPayload, weatherSnapshotsMatchLocation } from '@/modules/weather/react/weatherModel'
import { getWeatherCondition } from '@/modules/weather/utils/weatherCodes'
import { createLegacySnapshot } from '../weather-w3/fixtures'

describe('live Weather observation', () => {
  it('converts provider visibility km to m and does not infer storms from wind or unknown codes', () => {
    const snapshot = createLegacySnapshot()
    snapshot.current = { ...snapshot.current, condition: getWeatherCondition(2), visibility: 8,
      windSpeed: 48, windGusts: 70, temperature: 22 }
    const result = weatherDisplayPayload(snapshot, '河南省 · 开封市 · 尉氏县', (code) => `本地天气-${code}`)
    expect(result.observation).toMatchObject({
      locationName: '河南省 · 开封市 · 尉氏县', temperature: 22, conditionCode: 2, conditionLabel: '本地天气-2',
      scene: 'cloudy', visibility: 8_000, units: { visibility: 'm' },
    })
    expect(sceneForecastConfig(result.weatherData, result.localHour)).toMatchObject({ thunder: false, fogDensity: expect.closeTo(.2) })
    expect(conditionWeatherScene(10003)).toBe('cloudy')
    expect(conditionWeatherScene(10045)).toBe('foggy')
    expect(conditionWeatherScene(10046)).toBe('sandstorm')
    expect(conditionWeatherScene(-1)).toBe('cloudy')
    expect(conditionWeatherScene(67)).toBe('icy')
  })

  it('preserves absence, corrects UTC to city-local time, and finds the actual local date', () => {
    const snapshot = createLegacySnapshot('caiyun')
    snapshot.timezone = 'Asia/Shanghai'
    snapshot.current = { ...snapshot.current, time: '2030-01-03T20:32:00Z', isDay: null,
      apparentTemperature: null, relativeHumidity: null, pressure: null, uvIndex: null, visibility: null,
      precipitation: .83, rain: .83 }
    const day = snapshot.daily[0]!
    snapshot.daily = [
      { ...day, date: '2030-01-03', temperatureMax: 99 },
      { ...day, date: '2030-01-04', temperatureMax: 5, temperatureMin: 0, sunrise: '2030-01-03T23:00:00Z', sunset: '2030-01-04T10:00:00Z' },
      ...['05', '06', '07', '08'].map((date) => ({ ...day, date: `2030-01-${date}` })),
    ]
    const item = snapshot.hourly[0]!
    snapshot.hourly = Array.from({ length: 26 }, (_, i) => ({
      ...item, time: new Date(Date.parse('2030-01-03T19:00:00Z') + i * 3_600_000).toISOString(),
      precipitation: null, precipitationProbability: null,
    }))
    const { observation, weatherData } = weatherDisplayPayload(snapshot, 'Fixture')
    expect(observation).toMatchObject({
      observedAt: '2030-01-03T20:32:00Z', localDate: '2030-01-04', localHour: 4 + 32 / 60,
      isDay: false, temperatureMax: 5, temperatureMin: 0, sunrise: '2030-01-04T07:00', sunset: '2030-01-04T18:00',
      apparentTemperature: null, humidity: null, pressure: null, uvIndex: null, visibility: null, precipitation: null,
    })
    expect(observation.daily.map((item) => item.date)).toEqual(['2030-01-04', '2030-01-05', '2030-01-06', '2030-01-07'])
    expect(observation.hourly).toHaveLength(24)
    expect(observation.hourly[0]).toMatchObject({ time: '2030-01-04T04:00', precipitation: null, precipitationProbability: null })
    expect(weatherData).toMatchObject({ rain: 0, visibility: 10_000, sunProgress: -1 })
  })

  it('uses actual WMO hail even if provider UI canonicalized it and avoids yesterday’s highs', () => {
    const snapshot = createLegacySnapshot()
    snapshot.current = { ...snapshot.current, time: '2030-01-04T12:00', effectConditionCode: 99,
      condition: getWeatherCondition(95) }
    const { observation, weatherData } = weatherDisplayPayload(snapshot, 'Synthetic')
    expect(observation).toMatchObject({ conditionCode: 99, scene: 'hail', temperatureMax: null, temperatureMin: null })
    expect(sceneForecastConfig(weatherData, 12).thunder).toBe(true)
  })

  it('keeps alerts readable without passing internal city identity and accepts an exact location snapshot only', () => {
    const snapshot = createLegacySnapshot()
    snapshot.alerts.push({ id: 'private-alert-id', provider:'caiyun', title:'Synthetic notice', description:'Fixture',
      severityLabel: 'yellow', status: 'active', issuingAuthority: null, issuedAt: null,
      locationLabel: null, locationId: 'private-location-id' })
    const { observation } = weatherDisplayPayload(snapshot, 'Synthetic')
    expect(observation.alerts[0]).toMatchObject({ title: 'Synthetic notice', severityLabel: 'yellow' })
    expect(JSON.stringify(observation)).not.toContain('private-location-id')
    expect(weatherSnapshotsMatchLocation(snapshot, { ...snapshot.location, displayLabel: 'Renamed' })).toBe(true)
    expect(weatherSnapshotsMatchLocation(snapshot, { ...snapshot.location, longitude: snapshot.location.longitude + .01 })).toBe(false)
    expect(weatherSnapshotsMatchLocation(snapshot, { ...snapshot.location, id: 'Different district' })).toBe(false)
    expect(weatherSnapshotsMatchLocation(snapshot, null)).toBe(false)
  })
})
