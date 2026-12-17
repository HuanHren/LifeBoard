import { describe, expect, it } from 'vitest'
import type { WeatherLocation } from '@/modules/weather/types/weather'
import { normalizeOpenMeteoAirQuality } from '@/modules/weather/utils/airQualityNormalizer'

const location: WeatherLocation = {
  id: 'signed-aqi-fixture', name: 'Sample', kind: 'Location', admin1: null,
  country: 'Sample', countryCode: 'XX', latitude: -19.4, longitude: -124.6,
  elevation: null, timezone: 'UTC',
}
const sample = { latitude: -19.4, longitude: -124.6, timezone: 'UTC',
  current: { time: '2026-12-17T10:00', us_aqi: 38, pm2_5: -8 }, current_units: { pm2_5: 'µg/m³' } }

describe('Air-quality coordinate normalization', () => {
  it('preserves genuine southern and western coordinates without accepting negative particulates', () => {
    expect(normalizeOpenMeteoAirQuality(sample, location)).toMatchObject({ latitude: -19.4, longitude: -124.6, usAqi: 38, pm25: null })
  })
  it('rejects coordinate values outside their real geographic bounds', () => {
    expect(() => normalizeOpenMeteoAirQuality({ ...sample, longitude: -181 }, location)).toThrow('invalid longitude')
    expect(() => normalizeOpenMeteoAirQuality({ ...sample, latitude: 91 }, location)).toThrow('invalid latitude')
  })
})
