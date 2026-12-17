import { describe, expect, it } from 'vitest'
import { liveWeatherPresentation, liveWeatherThermalTone } from '@/modules/weather/react/liveWeatherState'

const base = { initialized: true, hasIntendedLocation: false, hasMatchingSnapshot: false,
  forecastStatus: 'idle', freshness: 'live', selectionFailed: false } as const

describe('live weather presentation does not invent a current reading', () => {
  it('shows the initial/loading and no-city states separately', () => {
    expect(liveWeatherPresentation({ ...base, initialized: false }).status).toBe('loading')
    expect(liveWeatherPresentation(base)).toEqual({ status: 'empty', refreshing: false, stale: false })
    expect(liveWeatherPresentation({ ...base, hasIntendedLocation: true, forecastStatus: 'loading' }).status).toBe('loading')
  })
  it('keeps a real same-city reading while updating or recovering', () => {
    expect(liveWeatherPresentation({ ...base, hasIntendedLocation: true, hasMatchingSnapshot: true, forecastStatus: 'loading' }))
      .toEqual({ status: 'ready', refreshing: true, stale: false })
    expect(liveWeatherPresentation({ ...base, hasIntendedLocation: true, hasMatchingSnapshot: true, forecastStatus: 'error' }))
      .toEqual({ status: 'ready', refreshing: false, stale: true })
    expect(liveWeatherPresentation({ ...base, hasIntendedLocation: true, hasMatchingSnapshot: true, freshness: 'stale-cache' }).stale).toBe(true)
  })
  it('changes only the ambient tint when genuine readings are cold or hot', () => {
    expect(liveWeatherThermalTone(null, '°C')).toBe('neutral')
    expect(liveWeatherThermalTone(21, '°C')).toBe('temperate')
    expect(liveWeatherThermalTone(4, '°C')).toBe('cold')
    expect(liveWeatherThermalTone(32, '°F')).toBe('cold')
    expect(liveWeatherThermalTone(93, '°F')).toBe('hot')
  })

  it('does not label a failed or mismatched city as the previously loaded city', () => {
    expect(liveWeatherPresentation({ ...base, hasIntendedLocation: true })).toEqual({ status: 'error', refreshing: false, stale: false })
    expect(liveWeatherPresentation({ ...base, selectionFailed: true, hasIntendedLocation: true }).status).toBe('error')
    expect(liveWeatherPresentation({ ...base, forecastStatus: 'error' }).status).toBe('error')
  })
})
