import { shallowRef, type ShallowRef } from 'vue'
import type { AppLocale } from '@/i18n/types'
import { WEATHER_SEARCH_CACHE_MS } from '@/modules/weather/constants/weather'
import { getWeatherProviderAvailability } from '@/modules/weather/providers/weatherProviderEligibility'
import { weatherProviderRuntime } from '@/modules/weather/providers/weatherProviderRuntime'
import { xiaomiWeatherEnabled } from '@/modules/weather/providers/weatherFeatureFlags'
import { searchAmapLocations } from '@/modules/weather/services/amapGeocodingService'
import { searchOpenMeteoLocations } from '@/modules/weather/services/openMeteoService'
import { createWeatherRequestSlot } from '@/modules/weather/services/weatherRequestSlot'
import type { WeatherLocation, WeatherRequestStatus } from '@/modules/weather/types/weather'
import type { WeatherProviderId } from '@/modules/weather/types/weatherProvider'
import { normalizeLocation } from '@/modules/weather/utils/weatherNormalizer'

const SEARCH_CACHE_LIMIT = 8

interface SearchCacheEntry {
  expiresAt: number
  notice: SearchNotice
  results: WeatherLocation[]
}

type SearchNotice =
  | 'amapMissing'
  | 'amapUnavailable'
  | 'xiaomiUnsupportedLocale'
  | 'xiaomiFeatureDisabled'
  | null

export function createWeatherSearch(provider: ShallowRef<WeatherProviderId>, activeLocale: ShallowRef<AppLocale>, hasAmapKey: ShallowRef<boolean>, getErrorMessage: (error: unknown, fallback: string) => string) {
  const searchRequests = createWeatherRequestSlot<void>()
  const searchCache = new Map<string, SearchCacheEntry>()
  const searchQuery = shallowRef('')
  const searchResults = shallowRef<WeatherLocation[]>([])
  const searchStatus = shallowRef<WeatherRequestStatus>('idle')
  const searchError = shallowRef<string | null>(null)
  const searchNotice = shallowRef<SearchNotice>(null)

  async function searchCities(query: string, locale: AppLocale = 'en-US') {
    activeLocale.value = locale
    const request = searchRequests.begin()
    const { signal } = request
    const trimmedQuery = query.trim()
    searchQuery.value = trimmedQuery
    const xiaomiSearchAvailability = getWeatherProviderAvailability({
      provider: 'xiaomi',
      locale,
      xiaomiEnabled: xiaomiWeatherEnabled,
      requireLocation: false,
    })
    const searchProvider = provider.value === 'xiaomi' && xiaomiSearchAvailability.available
      ? 'xiaomi'
      : hasAmapKey.value
        ? 'amap'
        : 'openMeteo'
    const cacheKey = `${locale}|${searchProvider}|${trimmedQuery.toLocaleLowerCase()}`
    const cached = searchCache.get(cacheKey)

    if (cached && cached.expiresAt > Date.now()) {
      searchNotice.value = cached.notice
      searchResults.value = cached.results
      searchStatus.value = 'success'
      searchError.value = null
      return
    }

    searchStatus.value = 'loading'
    searchError.value = null
    searchNotice.value = null
    searchResults.value = []

    try {
      if (provider.value === 'xiaomi' && xiaomiSearchAvailability.available) {
        const results = await weatherProviderRuntime.searchXiaomi(
          trimmedQuery,
          signal,
        )
        if (!request.isCurrent()) return
        searchResults.value = results
        searchStatus.value = 'success'
        searchCache.set(cacheKey, {
          expiresAt: Date.now() + WEATHER_SEARCH_CACHE_MS,
          notice: null,
          results,
        })
        trimSearchCache()
        return
      }

      if (provider.value === 'xiaomi' && !xiaomiSearchAvailability.available) {
        searchNotice.value = xiaomiSearchAvailability.reason === 'unsupported-locale'
          ? 'xiaomiUnsupportedLocale'
          : 'xiaomiFeatureDisabled'
        const results = await searchOpenMeteoLocations(trimmedQuery, signal)
        if (!request.isCurrent()) return
        searchResults.value = results.map(normalizeLocation)
        searchStatus.value = 'success'
        searchCache.set(cacheKey, {
          expiresAt: Date.now() + WEATHER_SEARCH_CACHE_MS,
          notice: searchNotice.value,
          results: searchResults.value,
        })
        trimSearchCache()
        return
      }

      if (hasAmapKey.value) {
        try {
          const amapResults = await searchAmapLocations(
            trimmedQuery,
            locale,
            signal,
          )

          if (!request.isCurrent()) return
          if (amapResults.length > 0) {
            searchResults.value = amapResults
            searchStatus.value = 'success'
            searchCache.set(cacheKey, {
              expiresAt: Date.now() + WEATHER_SEARCH_CACHE_MS,
              notice: searchNotice.value,
              results: amapResults,
            })
            trimSearchCache()
            return
          }

          searchNotice.value = 'amapUnavailable'
        } catch (error) {
          if (!request.isCurrent() || (error instanceof DOMException && error.name === 'AbortError')) {
            return
          }

          searchNotice.value = 'amapUnavailable'
        }
      } else {
        searchNotice.value = 'amapMissing'
      }

      const results = await searchOpenMeteoLocations(trimmedQuery, signal)
      if (!request.isCurrent()) return
      searchResults.value = results.map(normalizeLocation)
      searchStatus.value = 'success'
      searchCache.set(cacheKey, {
        expiresAt: Date.now() + WEATHER_SEARCH_CACHE_MS,
        notice: searchNotice.value,
        results: searchResults.value,
      })
      trimSearchCache()
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return
      }

      if (!request.isCurrent()) return
      searchError.value = getErrorMessage(
        error,
        'City search is unavailable. Please try again.',
      )
      searchStatus.value = 'error'
    }
  }

  function trimSearchCache() {
    while (searchCache.size > SEARCH_CACHE_LIMIT) {
      const firstKey = searchCache.keys().next().value
      if (!firstKey) return
      searchCache.delete(firstKey)
    }
  }

  function clearSearchResults() {
    searchRequests.cancel()
    searchResults.value = []
    searchStatus.value = 'idle'
    searchError.value = null
    searchNotice.value = null
  }

  return { searchQuery, searchResults, searchStatus, searchError, searchNotice, searchCities, clearSearchResults }
}
