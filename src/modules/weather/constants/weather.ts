import { storageKeys } from '@/shared/persistence/storageKeys'
export const WEATHER_STORAGE_KEY = storageKeys.weatherLocation
export const WEATHER_FORECAST_CACHE_STORAGE_KEY = storageKeys.weatherForecastCache
export const WEATHER_FORECAST_CACHE_VERSION = 1
export const WEATHER_FORECAST_CACHE_ENTRY_VERSION = 1
export const WEATHER_FORECAST_CACHE_MAX_ENTRIES = 4
export const WEATHER_FORECAST_FRESH_MS = 15 * 60 * 1000
export const WEATHER_FORECAST_STALE_MS = 2 * 60 * 60 * 1000
export const WEATHER_FAVORITES_STORAGE_KEY = storageKeys.weatherFavorites
export const WEATHER_FAVORITES_STORAGE_VERSION = 1
export const WEATHER_PROVIDER_STORAGE_KEY = storageKeys.weatherProvider
export const WEATHER_CAIYUN_TOKEN_STORAGE_KEY = storageKeys.weatherCaiyunToken
export const WEATHER_AMAP_KEY_STORAGE_KEY = storageKeys.weatherAmapKey
export const WEATHER_AUTO_LOCATION_HOME_STORAGE_KEY =
  storageKeys.weatherAutoLocationOnHome
export const MIN_SEARCH_LENGTH = 2
export const SEARCH_RESULT_LIMIT = 8
export const WEATHER_SEARCH_CACHE_MS = 5 * 60 * 1000
export const WEATHER_GEOCODING_TIMEOUT_MS = 8_000
export const WEATHER_FORECAST_TIMEOUT_MS = 12_000
export const HOURLY_FORECAST_LENGTH = 24
export const COMPACT_DAILY_FORECAST_LENGTH = 7
export const DAILY_FORECAST_LENGTH = 15

export const WEATHER_ENDPOINTS = {
  geocoding: 'https://geocoding-api.open-meteo.com/v1/search',
  forecast: 'https://api.open-meteo.com/v1/forecast',
  airQuality: 'https://air-quality-api.open-meteo.com/v1/air-quality',
  caiyunForecast: '/api/caiyun-weather',
  amapGeocode: '/api/amap-geocode',
  amapReverseGeocode: '/api/amap-reverse-geocode',
} as const

export const CURRENT_VARIABLES = [
  'temperature_2m',
  'apparent_temperature',
  'relative_humidity_2m',
  'precipitation',
  'rain',
  'showers',
  'snowfall',
  'weather_code',
  'cloud_cover',
  'wind_speed_10m',
  'wind_direction_10m',
  'wind_gusts_10m',
  'surface_pressure',
  'visibility',
  'is_day',
] as const

export const HOURLY_VARIABLES = [
  'temperature_2m',
  'apparent_temperature',
  'precipitation_probability',
  'precipitation',
  'weather_code',
  'wind_speed_10m',
  'wind_gusts_10m',
  'uv_index',
  'is_day',
] as const

export const DAILY_VARIABLES = [
  'weather_code',
  'temperature_2m_max',
  'temperature_2m_min',
  'apparent_temperature_max',
  'apparent_temperature_min',
  'precipitation_sum',
  'precipitation_probability_max',
  'wind_speed_10m_max',
  'wind_direction_10m_dominant',
  'wind_gusts_10m_max',
  'uv_index_max',
  'sunrise',
  'sunset',
] as const

export const ADVICE_THRESHOLDS = {
  umbrellaTakeProbability: 60,
  umbrellaConsiderProbability: 35,
  umbrellaTakePrecipitation: 1,
  umbrellaConsiderPrecipitation: 0.2,
  veryColdApparent: 0,
  coolApparent: 12,
  mildApparent: 20,
  warmApparent: 28,
  hotApparent: 34,
  largeTemperatureRange: 9,
  windy: 30,
  strongGusts: 45,
  outdoorStrongGusts: 60,
  outdoorHeavyHourlyPrecipitation: 5,
  outdoorColdExtreme: -15,
  outdoorHeatExtreme: 38,
  elevatedUv: 6,
} as const
