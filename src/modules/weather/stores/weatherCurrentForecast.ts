import { computed, shallowRef, type Ref, type ShallowRef } from 'vue'
import type { AppLocale } from '@/i18n/types'
import type { ProviderWeatherSnapshot } from '@/modules/weather/providers/types'
import { xiaomiWeatherEnabled } from '@/modules/weather/providers/weatherFeatureFlags'
import { getEffectiveWeatherProvider, isWeatherProviderCacheEnabled } from '@/modules/weather/providers/weatherProviderEligibility'
import { WeatherProviderRuntimeError } from '@/modules/weather/providers/weatherProviderRuntime'
import { adaptProviderSnapshotForDisplay } from '@/modules/weather/providers/weatherSnapshotAdapters'
import { createWeatherForecastCacheKey, type PersistedWeatherSnapshot } from '@/modules/weather/services/weatherForecastCache'
import { createWeatherRequestSlot } from '@/modules/weather/services/weatherRequestSlot'
import {
  weatherResilienceRuntime,
  WeatherResilienceError,
  type WeatherDataFreshness,
  type WeatherFailureDecision,
  type WeatherRecoveryState,
} from '@/modules/weather/services/weatherResilience'
import type { WeatherLocation, WeatherRequestStatus, WeatherSnapshot } from '@/modules/weather/types/weather'
import type { WeatherProviderId } from '@/modules/weather/types/weatherProvider'
import { createAirQualityLocationId } from '@/modules/weather/utils/airQualityNormalizer'

type ForecastCacheUiState =
  | 'live'
  | 'fresh-cache'
  | 'refreshing'
  | 'stale'
  | 'offline-stale'
  | 'fallback'
  | 'rate-limited'
  | 'error-no-data'

interface CurrentForecastContext {
  selectedLocation: ShallowRef<WeatherLocation | null>
  provider: Readonly<Ref<WeatherProviderId>>
  activeLocale: Readonly<ShallowRef<AppLocale>>
  hasCaiyunToken: Readonly<ShallowRef<boolean>>
  persistLocation: (location: WeatherLocation) => boolean
  getErrorMessage: (error: unknown, fallback: string) => string
}

const missingTokenMessage = 'Caiyun Weather is selected, but no token is saved. Add one in Settings before loading Caiyun forecasts.'

export function createWeatherCurrentForecast({
  selectedLocation, provider, activeLocale, hasCaiyunToken, persistLocation, getErrorMessage,
}: CurrentForecastContext) {
  const pendingForecastLocation = shallowRef<WeatherLocation | null>(null)
  const weather = shallowRef<WeatherSnapshot | null>(null)
  const providerSnapshot = shallowRef<ProviderWeatherSnapshot | null>(null)
  const forecastStatus = shallowRef<WeatherRequestStatus>('idle')
  const forecastError = shallowRef<string | null>(null)
  const providerError = shallowRef<WeatherProviderRuntimeError | null>(null)
  const lastUpdatedAt = shallowRef<string | null>(null)
  const forecastCacheState = shallowRef<ForecastCacheUiState>('error-no-data')
  const forecastCacheUpdatedAt = shallowRef<string | null>(null)
  const forecastCacheExpiresAt = shallowRef<string | null>(null)
  const dataFreshness = shallowRef<WeatherDataFreshness>('live')
  const recoveryState = shallowRef<WeatherRecoveryState>('idle')
  const servingProvider = shallowRef<WeatherProviderId | null>(null)
  const fallbackFromProvider = shallowRef<WeatherProviderId | null>(null)
  const lastSuccessfulAt = shallowRef<string | null>(null)
  const retryAvailableAt = shallowRef<string | null>(null)
  const refreshError = shallowRef<WeatherFailureDecision | null>(null)
  const forecastRequests = createWeatherRequestSlot<boolean>()

  const needsCaiyunToken = computed(
    () => provider.value === 'caiyun' && !hasCaiyunToken.value,
  )
  const hasWeather = computed(() => weather.value !== null)
  const isInitialLoading = computed(
    () => forecastStatus.value === 'loading' && weather.value === null,
  )
  const hasUsableCachedWeather = computed(() =>
    forecastCacheState.value === 'fresh-cache' ||
    forecastCacheState.value === 'stale' ||
    forecastCacheState.value === 'offline-stale' ||
    forecastCacheState.value === 'refreshing',
  )
  const cacheAge = computed(() => {
    if (dataFreshness.value === 'live' || !lastSuccessfulAt.value) return null
    const storedAt = Date.parse(lastSuccessfulAt.value)
    return Number.isFinite(storedAt) ? Math.max(0, Date.now() - storedAt) : null
  })

  function commitForecastCacheState(
    state: ForecastCacheUiState,
    cached?: PersistedWeatherSnapshot | null,
  ) {
    forecastCacheState.value = state
    forecastCacheUpdatedAt.value = cached
      ? new Date(cached.storedAt).toISOString()
      : null
    forecastCacheExpiresAt.value = cached
      ? new Date(cached.freshUntil).toISOString()
      : null
  }

  function resetResilienceDisplayState({ clearSnapshot = false } = {}) {
    if (clearSnapshot) {
      weather.value = null
      providerSnapshot.value = null
    }
    dataFreshness.value = 'live'
    recoveryState.value = 'idle'
    servingProvider.value = null
    fallbackFromProvider.value = null
    lastSuccessfulAt.value = null
    retryAvailableAt.value = null
    refreshError.value = null
    commitForecastCacheState('error-no-data')
  }

  function commitSnapshot(
    snapshot: WeatherSnapshot,
    {
      cacheState = 'live',
      commitSelectedLocation = true,
      cached = null,
      normalizedSnapshot = null,
    }: {
      cacheState?: ForecastCacheUiState
      commitSelectedLocation?: boolean
      cached?: PersistedWeatherSnapshot | null
      normalizedSnapshot?: ProviderWeatherSnapshot | null
    } = {},
  ) {
    if (commitSelectedLocation) {
      selectedLocation.value = snapshot.location
    }

    weather.value = snapshot
    providerSnapshot.value = normalizedSnapshot ?? null
    lastUpdatedAt.value = snapshot.fetchedAt
    forecastStatus.value = 'success'
    pendingForecastLocation.value = null
    commitForecastCacheState(cacheState, cached)
  }

  function displayForecastFor(
    providerSnapshot: ProviderWeatherSnapshot,
    targetLocation: WeatherLocation,
  ): WeatherSnapshot {
    const snapshot = adaptProviderSnapshotForDisplay(providerSnapshot)
    if (!String(targetLocation.id).startsWith('current-location-')) return snapshot

    // A forecast station's name or centroid does not replace the user's resolved device area.
    return {
      ...snapshot,
      location: {
        ...targetLocation,
        timezone: snapshot.location.timezone,
        elevation: snapshot.location.elevation,
      },
    }
  }

  function restoreCachedForecast(
    cached: PersistedWeatherSnapshot,
    freshness: 'fresh' | 'stale',
    commitSelectedLocation: boolean,
    targetLocation: WeatherLocation,
  ) {
    const snapshot = displayForecastFor(cached.snapshot, targetLocation)
    commitSnapshot(snapshot, {
      cacheState: freshness === 'fresh' ? 'fresh-cache' : 'stale',
      commitSelectedLocation,
      cached,
      normalizedSnapshot: cached.snapshot,
    })
    dataFreshness.value = freshness === 'fresh' ? 'fresh-cache' : 'stale-cache'
    recoveryState.value = 'idle'
    servingProvider.value = cached.snapshot.provider
    fallbackFromProvider.value = null
    lastSuccessfulAt.value = new Date(cached.storedAt).toISOString()
    retryAvailableAt.value = null
    refreshError.value = null
  }

  async function loadForecast(
    location: WeatherLocation | null = null,
    options: {
      commitSelectedLocation?: boolean
      forceRefresh?: boolean
      persistLocationOnSuccess?: boolean
      callerSignal?: AbortSignal
    } = {},
  ) {
    const targetLocation =
      location ?? selectedLocation.value ?? pendingForecastLocation.value

    if (!targetLocation || options.callerSignal?.aborted) {
      return false
    }

    const commitSelectedLocation = options.commitSelectedLocation ?? true
    const runtimeProvider = getEffectiveWeatherProvider({
      provider: provider.value,
      locale: activeLocale.value,
      location: targetLocation,
      xiaomiEnabled: xiaomiWeatherEnabled,
      hasCaiyunToken: hasCaiyunToken.value,
    })
    const cacheKey = createWeatherForecastCacheKey(
      runtimeProvider,
      targetLocation,
      activeLocale.value,
    )
    const cacheEnabled = isWeatherProviderCacheEnabled(runtimeProvider)

    const existing = options.callerSignal ? null : forecastRequests.current(cacheKey)
    if (existing) return existing
    const request = forecastRequests.begin()
    const { signal } = request

    const currentWeather = weather.value
    const canReuseFallback =
      !options.forceRefresh &&
      recoveryState.value === 'fallback' &&
      fallbackFromProvider.value === runtimeProvider &&
      currentWeather !== null &&
      servingProvider.value === currentWeather.provider &&
      createAirQualityLocationId(currentWeather.location) === createAirQualityLocationId(targetLocation)

    if (canReuseFallback) {
      if (options.persistLocationOnSuccess && !persistLocation(targetLocation)) return false
      if (commitSelectedLocation) selectedLocation.value = targetLocation
      if (String(targetLocation.id).startsWith('current-location-')) {
        weather.value = { ...currentWeather, location: targetLocation }
      }
      return true
    }

    const inspection = cacheEnabled
      ? weatherResilienceRuntime.inspectCache({
          provider: runtimeProvider,
          location: targetLocation,
          locale: activeLocale.value,
        })
      : { identity: null, cacheKey, entry: null, freshness: null }
    const cached = inspection.entry
    const cacheFreshness = inspection.freshness

    if (!options.forceRefresh && cached && cacheFreshness === 'stale') {
      restoreCachedForecast(cached, 'stale', commitSelectedLocation, targetLocation)
      forecastStatus.value = 'loading'
      forecastError.value = null
      forecastCacheState.value = 'refreshing'
      recoveryState.value = 'retrying'
    }

    pendingForecastLocation.value = targetLocation

    if (needsCaiyunToken.value) {
      forecastStatus.value = weather.value ? 'error' : 'idle'
      forecastError.value = weather.value
        ? missingTokenMessage
        : null

      if (!weather.value && commitSelectedLocation) {
        selectedLocation.value = targetLocation
      }

      return false
    }

    const currentDisplayKey = weather.value && servingProvider.value
      ? createWeatherForecastCacheKey(
          servingProvider.value,
          weather.value.location,
          activeLocale.value,
        )
      : null
    if (
      currentDisplayKey &&
      currentDisplayKey !== cacheKey &&
      fallbackFromProvider.value !== runtimeProvider
    ) {
      weather.value = null
      providerSnapshot.value = null
      servingProvider.value = null
      fallbackFromProvider.value = null
      commitForecastCacheState('error-no-data')
    }

    if (!weather.value || cacheFreshness !== 'stale') {
      forecastStatus.value = 'loading'
    }
    forecastError.value = null
    providerError.value = null
    refreshError.value = null
    retryAvailableAt.value = null

    const cancelOnCallerAbort = () => {
      if (!request.isCurrent()) return
      forecastRequests.cancel()
      pendingForecastLocation.value = null
      forecastStatus.value = weather.value ? 'success' : 'idle'
    }
    options.callerSignal?.addEventListener('abort', cancelOnCallerAbort, { once: true })

    return forecastRequests.track(request, cacheKey, async () => {
      if (!request.isCurrent()) return false
      try {
        const result = await weatherResilienceRuntime.load({
          provider: runtimeProvider,
          location: targetLocation,
          locale: activeLocale.value,
          signal,
          forceRefresh: options.forceRefresh,
          onRetrying(decision) {
            if (!request.isCurrent()) return
            recoveryState.value = 'retrying'
            refreshError.value = decision
          },
        })
        if (!request.isCurrent()) return false
        const snapshot = displayForecastFor(result.snapshot, targetLocation)

        if (options.persistLocationOnSuccess && !persistLocation(snapshot.location)) {
          forecastStatus.value = 'error'
          return false
        }

        const resultCache = weatherResilienceRuntime.inspectCache({
          provider: result.servingProvider,
          location: snapshot.location,
          locale: activeLocale.value,
        })
        const cacheState: ForecastCacheUiState = result.recoveryState === 'fallback'
          ? 'fallback'
          : result.recoveryState === 'rate-limited'
            ? 'rate-limited'
            : result.dataFreshness === 'fresh-cache'
              ? 'fresh-cache'
              : result.dataFreshness === 'stale-cache'
                ? result.recoveryState === 'offline' ? 'offline-stale' : 'stale'
                : 'live'
        commitSnapshot(snapshot, {
          commitSelectedLocation,
          normalizedSnapshot: result.snapshot,
          cacheState,
          cached: resultCache.entry,
        })
        dataFreshness.value = result.dataFreshness
        recoveryState.value = result.recoveryState
        servingProvider.value = result.servingProvider
        fallbackFromProvider.value = result.fallbackFromProvider
        lastSuccessfulAt.value = new Date(result.storedAt).toISOString()
        retryAvailableAt.value = result.retryAvailableAt
          ? new Date(result.retryAvailableAt).toISOString()
          : null
        refreshError.value = result.primaryFailure ?? null
        providerError.value = null
        forecastError.value = null
        return true
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return false
        }

        if (!request.isCurrent()) {
          return false
        }

        if (error instanceof WeatherResilienceError) {
          refreshError.value = error.decision
          if (error.cause instanceof WeatherProviderRuntimeError) {
            providerError.value = error.cause
          }
          recoveryState.value = error.decision.category === 'rate-limited'
            ? 'rate-limited'
            : 'failed'
          const cooldown = weatherResilienceRuntime.getCooldownUntil(runtimeProvider)
          retryAvailableAt.value = cooldown ? new Date(cooldown).toISOString() : null
        } else if (error instanceof WeatherProviderRuntimeError) {
          providerError.value = error
        }

        forecastError.value = getErrorMessage(
          error,
          'The forecast could not be loaded. Please try again.',
        )
        forecastStatus.value = 'error'
        forecastCacheState.value = weather.value
          ? recoveryState.value === 'rate-limited' ? 'rate-limited' : 'offline-stale'
          : 'error-no-data'
        return false
      } finally {
        options.callerSignal?.removeEventListener('abort', cancelOnCallerAbort)
      }
    })
  }

  function retryForecast() {
    return loadForecast(null, { forceRefresh: true })
  }

  function resetForecastDisplay() {
    providerError.value = null
    forecastStatus.value = 'idle'
    forecastError.value = null
    lastUpdatedAt.value = null
    pendingForecastLocation.value = null
    resetResilienceDisplayState({ clearSnapshot: true })
  }

  function showMissingTokenState() {
    pendingForecastLocation.value = null
    forecastStatus.value = weather.value ? 'error' : 'idle'
    forecastError.value = weather.value ? missingTokenMessage : null
  }

  return {
    pendingForecastLocation, weather, providerSnapshot, forecastStatus, forecastError, providerError,
    lastUpdatedAt, forecastCacheState, forecastCacheUpdatedAt, forecastCacheExpiresAt,
    dataFreshness, recoveryState, servingProvider, fallbackFromProvider, lastSuccessfulAt,
    retryAvailableAt, refreshError, cacheAge, hasWeather, isInitialLoading, needsCaiyunToken,
    hasUsableCachedWeather, loadForecast, retryForecast, resetForecastDisplay,
    cancelCurrentForecast: forecastRequests.cancel,
    resetResilienceDisplayState, showMissingTokenState,
  }
}
