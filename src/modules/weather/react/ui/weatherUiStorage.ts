// Weather-view preferences only. Never read or mutate host theme, location or audio preferences.
const PREFIX = 'lifeboard.react-weather.ui.'
export const CONFIG_STORAGE_KEYS = {
  locale: 'locale', temperatureUnit: 'temperature-unit', theme: 'theme',
  paramsOpen: 'parameters-open', forecastOpen: 'forecast-open',
} as const

export function readConfigFromLocalStorage(key: string) {
  try { return typeof window === 'undefined' ? null : window.localStorage.getItem(PREFIX + key) }
  catch { return null }
}

export function saveConfigToLocalStorage(key: string, value: string) {
  try { if (typeof window !== 'undefined') window.localStorage.setItem(PREFIX + key, value) }
  catch { /* The page remains usable when storage is blocked. */ }
}
