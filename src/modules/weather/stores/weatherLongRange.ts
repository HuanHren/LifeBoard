import { computed, shallowRef, type Ref, type ShallowRef } from 'vue'
import type { AppLocale } from '@/i18n/types'
import { xiaomiWeatherEnabled } from '@/modules/weather/providers/weatherFeatureFlags'
import { getEffectiveWeatherProvider, isWeatherProviderCacheEnabled } from '@/modules/weather/providers/weatherProviderEligibility'
import { createWeatherForecastCacheKey } from '@/modules/weather/services/weatherForecastCache'
import { createWeatherRequestSlot } from '@/modules/weather/services/weatherRequestSlot'
import { createLongRangeForecastFromSnapshot, fetchLongRangeForecastForProvider } from '@/modules/weather/services/weatherForecastProvider'
import type { LongRangeForecastStatus, NormalizedLongRangeForecast } from '@/modules/weather/types/longRangeForecast'
import type { WeatherLocation, WeatherSnapshot } from '@/modules/weather/types/weather'
import type { WeatherProviderId } from '@/modules/weather/types/weatherProvider'
import { createAirQualityLocationId } from '@/modules/weather/utils/airQualityNormalizer'

const LONG_RANGE_SESSION_CACHE_MS = 10 * 60 * 1000

interface LongRangeCacheEntry {
  expiresAt: number
  forecast: NormalizedLongRangeForecast
}

interface LongRangeContext {
  weather: ShallowRef<WeatherSnapshot | null>
  selectedLocation: ShallowRef<WeatherLocation | null>
  provider: Readonly<Ref<WeatherProviderId>>
  activeLocale: ShallowRef<AppLocale>
  hasCaiyunToken: ShallowRef<boolean>
  fallbackFromProvider: ShallowRef<WeatherProviderId | null>
  servingProvider: ShallowRef<WeatherProviderId | null>
  getErrorMessage: (error: unknown, fallback: string) => string
}

export function createWeatherLongRange({ weather, selectedLocation, provider, activeLocale, hasCaiyunToken, fallbackFromProvider, servingProvider, getErrorMessage }: LongRangeContext) {
  const longRangeRequests = createWeatherRequestSlot<boolean>()
  const longRangeSessionCache = new Map<string, LongRangeCacheEntry>()
  const longRangeForecast = shallowRef<NormalizedLongRangeForecast | null>(null)
  const longRangeStatus = shallowRef<LongRangeForecastStatus>('idle')
  const longRangeError = shallowRef<string | null>(null)

  const longRangeLocationKey = computed(() =>
    longRangeForecast.value
      ? createWeatherForecastCacheKey(
        longRangeForecast.value.provider,
        longRangeForecast.value.location,
        activeLocale.value,
      )
      : null,
  )

  function commitLongRangeForecast(forecast: NormalizedLongRangeForecast) {
    longRangeForecast.value = forecast
    longRangeStatus.value = forecast.daily.length > 0 ? 'success' : 'empty'
    longRangeError.value = null
  }

  function clearLongRangeForecast(options: { keepForecast?: boolean } = {}) {
    longRangeRequests.cancel()
    longRangeStatus.value = options.keepForecast && longRangeForecast.value ? 'success' : 'idle'
    longRangeError.value = null

    if (!options.keepForecast) {
      longRangeForecast.value = null
    }
  }

  function getActiveLongRangeLocation(location: WeatherLocation | null = null) {
    return location ?? weather.value?.location ?? selectedLocation.value
  }

  async function loadLongRangeForecast(
    location: WeatherLocation | null = null,
    options: { forceRefresh?: boolean } = {},
  ) {
    const targetLocation = getActiveLongRangeLocation(location)

    if (!targetLocation) {
      clearLongRangeForecast()
      return false
    }

    const runtimeProvider = getEffectiveWeatherProvider({
      provider: provider.value,
      locale: activeLocale.value,
      location: targetLocation,
      xiaomiEnabled: xiaomiWeatherEnabled,
      hasCaiyunToken: hasCaiyunToken.value,
    })
    const cacheKey = createWeatherForecastCacheKey(runtimeProvider, targetLocation, activeLocale.value)
    const cacheEnabled = isWeatherProviderCacheEnabled(runtimeProvider)

    if (!cacheKey) {
      longRangeRequests.cancel()
      longRangeStatus.value = 'error'
      longRangeError.value = 'The selected location cannot be used for forecast caching.'
      return false
    }

    const existing = longRangeRequests.current(cacheKey)
    if (existing) return existing
    const request = longRangeRequests.begin()
    const { signal } = request

    const currentForecast = weather.value
    const currentForecastMatchesRequest = currentForecast !== null && (
      (
        currentForecast.provider === runtimeProvider &&
        createWeatherForecastCacheKey(currentForecast.provider, currentForecast.location, activeLocale.value) === cacheKey
      ) || (
        fallbackFromProvider.value === runtimeProvider &&
        servingProvider.value === currentForecast.provider &&
        createAirQualityLocationId(currentForecast.location) === createAirQualityLocationId(targetLocation)
      )
    )

    if (!options.forceRefresh && currentForecastMatchesRequest && currentForecast.daily.length > 0) {
      const forecast = createLongRangeForecastFromSnapshot(currentForecast)
      if (cacheEnabled) {
        longRangeSessionCache.set(cacheKey, {
          expiresAt: Date.now() + LONG_RANGE_SESSION_CACHE_MS,
          forecast,
        })
      }
      commitLongRangeForecast(forecast)
      return true
    }

    const cached = cacheEnabled ? longRangeSessionCache.get(cacheKey) : undefined

    if (!options.forceRefresh && cached && cached.expiresAt > Date.now()) {
      commitLongRangeForecast(cached.forecast)
      return true
    }

    longRangeStatus.value = 'loading'
    longRangeError.value = null

    return longRangeRequests.track(request, cacheKey, async () => {
      if (!request.isCurrent()) return false
      try {
        const result = await fetchLongRangeForecastForProvider({
          provider: runtimeProvider,
          location: targetLocation,
          locale: activeLocale.value,
          signal,
        })

        if (
          !request.isCurrent() ||
          createWeatherForecastCacheKey(runtimeProvider, targetLocation, activeLocale.value) !== cacheKey
        ) {
          return false
        }

        if (!result.supported) {
          longRangeStatus.value = 'unsupported'
          longRangeError.value = null
          return false
        }

        if (cacheEnabled) {
          longRangeSessionCache.set(cacheKey, {
            expiresAt: Date.now() + LONG_RANGE_SESSION_CACHE_MS,
            forecast: result.forecast,
          })
        }
        commitLongRangeForecast(result.forecast)
        return true
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return false
        }

        if (
          !request.isCurrent() ||
          createWeatherForecastCacheKey(runtimeProvider, targetLocation, activeLocale.value) !== cacheKey
        ) {
          return false
        }

        longRangeError.value = getErrorMessage(
          error,
          'The forecast could not be loaded. Please try again.',
        )
        longRangeStatus.value = 'error'
        return false
      }
    })
  }

  return { longRangeForecast, longRangeStatus, longRangeError, longRangeLocationKey, loadLongRangeForecast, clearLongRangeForecast }
}
