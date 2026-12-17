import { acceptHMRUpdate, defineStore } from 'pinia'
import { computed, shallowRef } from 'vue'
import type { AppLocale } from '@/i18n/types'
import { WEATHER_STORAGE_KEY } from '@/modules/weather/constants/weather'
import { xiaomiWeatherEnabled } from '@/modules/weather/providers/weatherFeatureFlags'
import {
  getEffectiveWeatherProvider,
  getWeatherProviderAvailability,
} from '@/modules/weather/providers/weatherProviderEligibility'
import { reverseGeocodeAmapLocation } from '@/modules/weather/services/amapGeocodingService'
import { WeatherServiceError } from '@/modules/weather/services/openMeteoService'
import { clearWeatherForecastCache } from '@/modules/weather/services/weatherForecastCache'
import { createWeatherRequestSlot } from '@/modules/weather/services/weatherRequestSlot'
import { WeatherResilienceError } from '@/modules/weather/services/weatherResilience'
import type { OpenMeteoGeocodingResult } from '@/modules/weather/types/openMeteo'
import type { WeatherLocation } from '@/modules/weather/types/weather'
import type {
  WeatherProviderId,
  WeatherProviderAvailability,
  WeatherLocationResolutionState,
} from '@/modules/weather/types/weatherProvider'
import { createAirQualityLocationId } from '@/modules/weather/utils/airQualityNormalizer'
import { normalizeLocation } from '@/modules/weather/utils/weatherNormalizer'
import { parseWeatherLocation } from '@/modules/weather/utils/weatherLocationValidation'
import { createWeatherAirQuality } from './weatherAirQuality'
import { createWeatherCurrentForecast } from './weatherCurrentForecast'
import { createWeatherFavorites } from './weatherFavorites'
import { createWeatherLongRange } from './weatherLongRange'
import { createWeatherPreferences } from './weatherPreferences'
import { createWeatherSearch } from './weatherSearch'

function getErrorMessage(error: unknown, fallback: string) {
  if (error instanceof WeatherResilienceError) {
    if (error.decision.category === 'offline') return 'Weather is unavailable while offline and no valid cached forecast remains.'
    if (error.decision.category === 'rate-limited') return 'The weather provider is temporarily rate limited. Please retry after the cooldown.'
    if (error.decision.category === 'contract' || error.decision.category === 'normalization') {
      return 'The weather response could not be safely validated.'
    }
    if (error.decision.category === 'secret-boundary') {
      return 'The weather response was rejected by LifeBoard\'s security boundary.'
    }
    return fallback
  }
  if (error instanceof WeatherServiceError || error instanceof Error) {
    return error.message
  }

  return fallback
}

function createCurrentLocation({
  latitude,
  longitude,
  fallbackName,
}: {
  latitude: number
  longitude: number
  fallbackName: string
}): WeatherLocation {
  return {
    id: `current-location-${longitude.toFixed(5)}-${latitude.toFixed(5)}`,
    name: fallbackName,
    kind: 'Location',
    admin1: null,
    country: '',
    countryCode: '',
    latitude,
    longitude,
    elevation: null,
    timezone: 'auto',
    displayLabel: fallbackName,
    source: 'amap-geolocation',
  }
}

export const useWeatherStore = defineStore('weather', () => {
  const selectedLocation = shallowRef<WeatherLocation | null>(null)
  const activeLocale = shallowRef<AppLocale>('en-US')
  const isInitialized = shallowRef(false)
  const currentLocationRequests = createWeatherRequestSlot<boolean>()

  const preferences = createWeatherPreferences(() =>
    xiaomiWeatherEnabled && activeLocale.value === 'zh-CN' ? 'xiaomi' : 'openMeteo',
  )
  const {
    provider, hasCaiyunToken, providerMessage, providerPersistenceError, hasAmapKey,
    autoLocationOnHome, amapMessage, amapPersistenceError, initializeProviderPreferences,
    initializeAmapPreferences, clearProviderMessage, saveAmapKey, clearAmapKey,
    setAutoLocationOnHome, clearAmapMessage,
  } = preferences

  const deviceProvider = shallowRef<WeatherProviderId | null>(null)
  const forecastPreference = computed(() => deviceProvider.value ?? provider.value)

  const {
    pendingForecastLocation, weather, providerSnapshot, forecastStatus, forecastError, providerError,
    lastUpdatedAt, forecastCacheState, forecastCacheUpdatedAt, forecastCacheExpiresAt, dataFreshness,
    recoveryState, servingProvider, fallbackFromProvider, lastSuccessfulAt, retryAvailableAt,
    refreshError, cacheAge, hasWeather, isInitialLoading, needsCaiyunToken, hasUsableCachedWeather,
    loadForecast, retryForecast, resetForecastDisplay, cancelCurrentForecast,
    resetResilienceDisplayState, showMissingTokenState,
  } = createWeatherCurrentForecast({
    selectedLocation, provider: forecastPreference, activeLocale, hasCaiyunToken, persistLocation, getErrorMessage,
  })

  const { searchQuery, searchResults, searchStatus, searchError, searchNotice, searchCities, clearSearchResults } = createWeatherSearch(provider, activeLocale, hasAmapKey, getErrorMessage)
  const { airQuality, airQualityStatus, airQualityError, airQualityLocationId, airQualityRequestLocationId, airQualityFetchedAt, displayAirQuality, displayAirQualityStatus, displayAirQualityError, loadAirQuality, retryAirQuality, clearAirQuality } = createWeatherAirQuality(weather, selectedLocation)
  const { longRangeForecast, longRangeStatus, longRangeError, longRangeLocationKey, loadLongRangeForecast, clearLongRangeForecast } = createWeatherLongRange({ weather, selectedLocation, provider: forecastPreference, activeLocale, hasCaiyunToken, fallbackFromProvider, servingProvider, getErrorMessage })
  const { favoriteCities, favoriteMessage, hasSelectedFavorite, initializeFavorites, addSelectedLocationToFavorites, removeFavoriteCity, selectFavoriteCity, clearFavoriteMessage, synchronizeFavoriteCities } = createWeatherFavorites(selectedLocation, selectLocation)

  const hasLocation = computed(() => selectedLocation.value !== null)
  const providerAvailability = computed<WeatherProviderAvailability>(() =>
    getWeatherProviderAvailability({
      provider: forecastPreference.value,
      locale: activeLocale.value,
      location: selectedLocation.value ?? pendingForecastLocation.value,
      xiaomiEnabled: xiaomiWeatherEnabled,
      hasCaiyunToken: hasCaiyunToken.value,
    }),
  )
  const effectiveProvider = computed<WeatherProviderId>(() =>
    getEffectiveWeatherProvider({
      provider: forecastPreference.value,
      locale: activeLocale.value,
      location: selectedLocation.value ?? pendingForecastLocation.value,
      xiaomiEnabled: xiaomiWeatherEnabled,
      hasCaiyunToken: hasCaiyunToken.value,
    }),
  )
  const locationResolutionState = computed<WeatherLocationResolutionState>(() =>
    forecastPreference.value === 'xiaomi' &&
    !providerAvailability.value.available &&
    providerAvailability.value.reason === 'missing-provider-location'
      ? 'required'
      : 'ready',
  )
  function persistLocation(location: WeatherLocation) {
    if (typeof window === 'undefined') {
      return true
    }

    try {
      window.localStorage.setItem(WEATHER_STORAGE_KEY, JSON.stringify(location))
      return true
    } catch {
      searchError.value =
        'The selected city could not be saved in this browser. Check local storage access and try again.'
      return false
    }
  }

  function removePersistedLocation() {
    if (typeof window === 'undefined') {
      return true
    }

    try {
      window.localStorage.removeItem(WEATHER_STORAGE_KEY)
      return true
    } catch {
      searchError.value =
        'The selected city could not be cleared from this browser. Check local storage access and try again.'
      return false
    }
  }

  function readStoredLocation() {
    if (typeof window === 'undefined') {
      return null
    }

    let stored: string | null = null

    try {
      stored = window.localStorage.getItem(WEATHER_STORAGE_KEY)
    } catch {
      forecastError.value =
        'The saved city could not be read from this browser. Check local storage access and reload.'
      forecastStatus.value = 'error'
      return null
    }

    if (!stored) {
      return null
    }

    try {
      const parsed: unknown = JSON.parse(stored)

      const location = parseWeatherLocation(parsed)

      if (location) {
        return location
      }
    } catch {
      // Keep the original bytes so the user can recover the location.
    }

    forecastError.value =
      'The saved city could not be read from this browser. Check local storage access and reload.'
    forecastStatus.value = 'error'
    return null
  }

  async function initializeWeather() {
    if (isInitialized.value) {
      return
    }

    isInitialized.value = true
    initializeFavorites()
    initializeProviderPreferences()
    initializeAmapPreferences()
    const storedLocation = readStoredLocation()

    if (!storedLocation) {
      return
    }

    const loaded = await loadForecast(storedLocation, {
      commitSelectedLocation: true,
    })

    if (loaded && weather.value) {
      void loadAirQuality(weather.value.location)
    }
  }

  async function selectLocation(
    location: WeatherLocation,
    options: { preferXiaomiForDevice?: boolean; allowOpenMeteoForDevice?: boolean; callerSignal?: AbortSignal } = {},
  ) {
    if (options.callerSignal?.aborted) return false
    currentLocationRequests.cancel()
    const prioritize = options.preferXiaomiForDevice === true
      && location.id.toString().startsWith('current-location-')
      && !!location.providerLocationIds?.xiaomi
      && xiaomiWeatherEnabled
      && activeLocale.value === 'zh-CN'
    const nextDeviceProvider = prioritize
      ? 'xiaomi'
      : options.allowOpenMeteoForDevice && provider.value === 'caiyun' && !hasCaiyunToken.value
        ? 'openMeteo'
        : null
    if (deviceProvider.value !== nextDeviceProvider) {
      cancelCurrentForecast()
      clearLongRangeForecast()
    }
    deviceProvider.value = nextDeviceProvider
    clearSearchResults()
    if (selectedLocation.value && createAirQualityLocationId(selectedLocation.value) !== createAirQualityLocationId(location)) {
      clearLongRangeForecast()
      clearAirQuality()
    }
    const loaded = await loadForecast(location, {
      commitSelectedLocation: true,
      persistLocationOnSuccess: true,
      callerSignal: options.callerSignal,
    })

    if (loaded && weather.value && createAirQualityLocationId(weather.value.location) === createAirQualityLocationId(location)) {
      void loadAirQuality(weather.value.location)
    }

    return loaded
  }

  function selectSearchResult(result: OpenMeteoGeocodingResult) {
    return selectLocation(normalizeLocation(result))
  }

  function cancelProviderRequests() {
    deviceProvider.value = null
    cancelCurrentForecast()
    currentLocationRequests.cancel()
    clearSearchResults()
    clearAirQuality()
  }

  function setProvider(nextProvider: WeatherProviderId) {
    if (!preferences.setProvider(nextProvider, cancelProviderRequests)) return false

    providerError.value = null
    clearLongRangeForecast()
    resetResilienceDisplayState({ clearSnapshot: true })
    if (selectedLocation.value) void loadForecast(selectedLocation.value)
    return true
  }

  function saveCaiyunToken(tokenInput: string) {
    if (!preferences.saveCaiyunToken(tokenInput)) return false
    if (forecastPreference.value === 'caiyun' && selectedLocation.value) void loadForecast(selectedLocation.value)
    return true
  }

  function clearCaiyunToken() {
    if (!preferences.clearCaiyunToken()) return false
    if (forecastPreference.value === 'caiyun') {
      cancelCurrentForecast()
      clearLongRangeForecast()
      showMissingTokenState()
    }
    return true
  }

  async function selectCurrentCoordinates({
    latitude,
    longitude,
    locale,
    fallbackName,
  }: {
    latitude: number
    longitude: number
    locale: AppLocale
    fallbackName: string
  }) {
    const request = currentLocationRequests.begin()
    let location = createCurrentLocation({ latitude, longitude, fallbackName })

    if (hasAmapKey.value) {
      try {
        location = await reverseGeocodeAmapLocation(longitude, latitude, locale, request.signal)
      } catch {
        if (!request.isCurrent()) return false
        amapMessage.value = null
        amapPersistenceError.value = null
      }
    }

    return request.isCurrent() ? selectLocation(location) : false
  }

  async function selectUnresolvedCurrentCoordinates({
    latitude,
    longitude,
    fallbackName,
  }: {
    latitude: number
    longitude: number
    fallbackName: string
  }) {
    return selectLocation(createCurrentLocation({ latitude, longitude, fallbackName }))
  }

  function resetLocation() {
    if (!removePersistedLocation()) {
      return false
    }

    cancelCurrentForecast()
    currentLocationRequests.cancel()
    clearSearchResults()
    clearAirQuality()
    clearWeatherForecastCache()
    deviceProvider.value = null
    selectedLocation.value = null
    resetForecastDisplay()
    searchError.value = null
    clearLongRangeForecast()
    return true
  }

  function synchronizeLocation(location: WeatherLocation | null) {
    cancelCurrentForecast()
    currentLocationRequests.cancel()
    clearSearchResults()
    clearAirQuality()
    deviceProvider.value = null
    selectedLocation.value = location
    resetForecastDisplay()
    clearLongRangeForecast()
    favoriteMessage.value = null
    searchNotice.value = null
  }

  function synchronizeProviderPreferences(nextProvider: WeatherProviderId) {
    cancelProviderRequests()
    preferences.synchronizeProvider(nextProvider)
    clearLongRangeForecast()
  }

  function setLocale(nextLocale: AppLocale) {
    if (activeLocale.value === nextLocale) return

    activeLocale.value = nextLocale
    preferences.refreshDefaultProvider()
    clearSearchResults()
    clearAirQuality()
    clearLongRangeForecast()
    currentLocationRequests.cancel()
    cancelCurrentForecast()
    providerError.value = null
    resetResilienceDisplayState({ clearSnapshot: true })

    if (selectedLocation.value) {
      void loadForecast(selectedLocation.value)
    }
  }

  return {
    selectedLocation,
    pendingForecastLocation,
    searchQuery,
    searchResults,
    weather,
    providerSnapshot,
    searchStatus,
    forecastStatus,
    searchError,
    forecastError,
    airQuality,
    airQualityStatus,
    airQualityError,
    airQualityLocationId,
    airQualityRequestLocationId,
    airQualityFetchedAt,
    displayAirQuality,
    displayAirQualityStatus,
    displayAirQualityError,
    favoriteCities,
    favoriteMessage,
    provider,
    preferredProvider: provider,
    effectiveProvider,
    providerAvailability,
    providerError,
    locationResolutionState,
    xiaomiWeatherEnabled,
    activeLocale,
    hasCaiyunToken,
    providerMessage,
    providerPersistenceError,
    hasAmapKey,
    autoLocationOnHome,
    amapMessage,
    amapPersistenceError,
    searchNotice,
    lastUpdatedAt,
    forecastCacheState,
    forecastCacheUpdatedAt,
    forecastCacheExpiresAt,
    dataFreshness,
    recoveryState,
    servingProvider,
    fallbackFromProvider,
    lastSuccessfulAt,
    retryAvailableAt,
    refreshError,
    cacheAge,
    longRangeForecast,
    longRangeStatus,
    longRangeError,
    longRangeLocationKey,
    hasUsableCachedWeather,
    isInitialized,
    hasLocation,
    hasWeather,
    hasSelectedFavorite,
    isInitialLoading,
    needsCaiyunToken,
    initializeWeather,
    initializeProviderPreferences,
    initializeAmapPreferences,
    searchCities,
    selectLocation,
    selectSearchResult,
    addSelectedLocationToFavorites,
    removeFavoriteCity,
    selectFavoriteCity,
    clearFavoriteMessage,
    setProvider,
    saveCaiyunToken,
    clearCaiyunToken,
    clearProviderMessage,
    saveAmapKey,
    clearAmapKey,
    setAutoLocationOnHome,
    clearAmapMessage,
    selectCurrentCoordinates,
    selectUnresolvedCurrentCoordinates,
    loadForecast,
    retryForecast,
    loadLongRangeForecast,
    clearLongRangeForecast,
    loadAirQuality,
    retryAirQuality,
    clearAirQuality,
    clearSearchResults,
    resetLocation,
    synchronizeLocation,
    synchronizeFavoriteCities,
    synchronizeProviderPreferences,
    setLocale,
  }
})

if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useWeatherStore, import.meta.hot))
}
