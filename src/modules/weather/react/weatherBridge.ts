import type { ForecastData, WeatherData } from './weatherTypes'
import type { LiveWeatherObservation } from './weatherModel'
import type { LiveWeatherPresentation } from './liveWeatherState'

export const WEATHER_BRIDGE_CHANNEL = 'lifeboard:weather-experience'
export const weatherEnvelope = { channel: WEATHER_BRIDGE_CHANNEL, version: 1 } as const
export const WEATHER_EXPERIENCE_PATH = '/weather-experience/index.html'
export type WeatherNav = 'home' | 'cities' | 'long-range'
export interface WeatherSearchOption { id: string; label: string }
export interface WeatherHostState extends LiveWeatherPresentation {
  language: 'zh' | 'en'
  weatherData: WeatherData | null
  forecastData: ForecastData | null
  localHour: number | null
  observation: LiveWeatherObservation | null
  airQuality: { value: number; category: string } | null
  locationLabel: string
  locationMessage: string | null
  hasSelectedLocation: boolean
  isLocating: boolean
  lastUpdated: string | null
}
export const DEFAULT_HOST_STATE: WeatherHostState = {
  status: 'loading', refreshing: false, stale: false, observation: null, airQuality: null, locationLabel: '',
  language: 'en', weatherData: null, forecastData: null, localHour: null, locationMessage: null,
  hasSelectedLocation: false, isLocating: false, lastUpdated: null,
}
export type WeatherChildPayload = { type: 'ready' | 'locate' | 'refresh' } |
  { type: 'navigate'; target: WeatherNav } |
  { type: 'search'; id: number; query: string } |
  { type: 'choose'; id: number; resultId: string }
export type WeatherHostPayload = { type: 'state'; state: WeatherHostState } |
  { type: 'search-results'; id: number; results: WeatherSearchOption[] } |
  { type: 'selected'; id?: number; successful: boolean }
const validId = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0

export function readWeatherChildMessage(value: unknown): WeatherChildPayload | null {
  if (!value || typeof value !== 'object') return null
  const message = value as Record<string, unknown>
  if (message.channel !== WEATHER_BRIDGE_CHANNEL || message.version !== 1) return null
  if (message.type === 'ready' || message.type === 'locate' || message.type === 'refresh') return { type: message.type }
  if (message.type === 'navigate' && (message.target === 'home' || message.target === 'cities' || message.target === 'long-range')) {
    return { type: message.type, target: message.target }
  }
  if (message.type === 'search' && validId(message.id) && typeof message.query === 'string' && message.query.length <= 200) {
    return { type: message.type, id: message.id as number, query: message.query.trim() }
  }
  if (message.type === 'choose' && validId(message.id) && typeof message.resultId === 'string' && /^result-\d{1,10}$/.test(message.resultId)) {
    return { type: message.type, id: message.id as number, resultId: message.resultId }
  }
  return null
}
