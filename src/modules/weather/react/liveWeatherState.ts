import type { WeatherRequestStatus } from '../types/weather'

export type LiveWeatherStatus = 'empty' | 'loading' | 'ready' | 'error'
export interface LiveWeatherPresentation {
  status: LiveWeatherStatus
  refreshing: boolean
  stale: boolean
}

/** Stored and pending cities may overlap; the caller validates the snapshot belongs to the intended city. */
export function liveWeatherPresentation(input: {
  initialized: boolean
  hasIntendedLocation: boolean
  hasMatchingSnapshot: boolean
  forecastStatus: WeatherRequestStatus
  freshness: 'live' | 'fresh-cache' | 'stale-cache'
  selectionFailed: boolean
}): LiveWeatherPresentation {
  const { initialized, hasIntendedLocation, hasMatchingSnapshot, forecastStatus, freshness, selectionFailed } = input
  if (hasMatchingSnapshot) return { status: 'ready', refreshing: forecastStatus === 'loading', stale: freshness === 'stale-cache' || forecastStatus === 'error' || selectionFailed }
  const status = !initialized || forecastStatus === 'loading' ? 'loading'
    : forecastStatus === 'error' || selectionFailed || hasIntendedLocation ? 'error' : 'empty'
  return { status, refreshing: false, stale: false }
}

export function liveWeatherThermalTone(value: number | null | undefined, unit?: string): 'neutral' | 'cold' | 'temperate' | 'hot' {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'neutral'
  const celsius = /f/i.test(unit ?? '') ? (value - 32) * 5 / 9 : value
  return celsius <= 6 ? 'cold' : celsius >= 28 ? 'hot' : 'temperate'
}
