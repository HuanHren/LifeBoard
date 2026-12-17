import { computed, onBeforeUnmount, shallowRef, watch } from 'vue'
import type { AppLocale } from '@/i18n/types'
import { reverseGeocodeCurrentCoordinates } from '@/modules/weather/services/bigDataCloudReverseGeocoder'
import { makeCurrentWeatherLocation } from '@/modules/weather/services/currentLocationArea'
import type { WeatherLocation } from '@/modules/weather/types/weather'
import {
  createConfirmedXiaomiCurrentLocation,
  resolveXiaomiCurrentLocation,
} from '@/modules/weather/services/xiaomiCurrentLocationResolver'
import { weatherProviderRuntime } from '@/modules/weather/providers/weatherProviderRuntime'
import { useWeatherStore } from '@/modules/weather/stores/weather'
import type {
  CurrentCoordinates,
  CurrentLocationResolutionErrorCode,
  RankedXiaomiLocationCandidate,
} from '@/modules/weather/types/currentLocationResolution'

export type CurrentLocationDialogMode = 'consent' | 'resolving' | 'candidates' | 'error'
export type CurrentLocationWorkflowStatus =
  | 'idle'
  | 'locating'
  | 'awaiting-consent'
  | 'resolving'
  | 'awaiting-confirmation'
  | 'confirming'

export interface UseCurrentLocationWeatherOptions {
  locale: { value: AppLocale }
  fallbackName: () => string
  onSelected?: () => void | Promise<void>
  onManualSearch?: () => void | Promise<void>
}

export interface CurrentLocationWorkflowDependencies {
  getCurrentPosition: (options?: { background?: boolean }) => Promise<GeolocationPosition>
  reverseGeocode?: typeof reverseGeocodeCurrentCoordinates
  resolve: typeof resolveXiaomiCurrentLocation
}

function defaultGetCurrentPosition({ background = false }: { background?: boolean } = {}) {
  return new Promise<GeolocationPosition>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: false,
      maximumAge: background ? 300000 : 0,
      timeout: 10000,
    })
  })
}

function isLocationSecureContext() {
  return window.isSecureContext
    || window.location.hostname === 'localhost'
    || window.location.hostname === '127.0.0.1'
}

function geolocationErrorCode(error: unknown): CurrentLocationResolutionErrorCode {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    if (error.code === 1) return 'permission-denied'
    if (error.code === 3) return 'geolocation-timeout'
  }
  return 'position-unavailable'
}

function resolutionErrorCode(error: unknown): CurrentLocationResolutionErrorCode {
  const knownCodes = new Set<CurrentLocationResolutionErrorCode>([
    'permission-denied',
    'position-unavailable',
    'geolocation-timeout',
    'reverse-network',
    'reverse-http',
    'reverse-contract',
    'outside-xiaomi-region',
    'xiaomi-no-candidate',
    'xiaomi-ambiguous',
    'aborted',
  ])
  if (
    typeof error === 'object'
    && error !== null
    && 'code' in error
    && typeof error.code === 'string'
  ) {
    const code = error.code as CurrentLocationResolutionErrorCode
    if (knownCodes.has(code)) return code
  }
  if (error instanceof DOMException && error.name === 'AbortError') return 'aborted'
  return 'reverse-network'
}

export function useCurrentLocationWeather(
  options: UseCurrentLocationWeatherOptions,
  dependencies: CurrentLocationWorkflowDependencies = {
    getCurrentPosition: defaultGetCurrentPosition,
    resolve: resolveXiaomiCurrentLocation,
  },
) {
  const weatherStore = useWeatherStore()
  const status = shallowRef<CurrentLocationWorkflowStatus>('idle')
  const dialogMode = shallowRef<CurrentLocationDialogMode | null>(null)
  const candidates = shallowRef<RankedXiaomiLocationCandidate[]>([])
  const selectedCandidateIndex = shallowRef<number | null>(null)
  const errorCode = shallowRef<CurrentLocationResolutionErrorCode | null>(null)
  const pendingCoordinates = shallowRef<CurrentCoordinates | null>(null)
  const pendingArea = shallowRef<WeatherLocation | null>(null)
  const canUseXiaomiForDevice = () => weatherStore.xiaomiWeatherEnabled && options.locale.value === 'zh-CN'
  let activeToken = 0
  let resolutionController: AbortController | null = null

  const dialogOpen = computed(() => dialogMode.value !== null)
  const isBusy = computed(() => status.value === 'locating'
    || status.value === 'resolving'
    || status.value === 'confirming')

  function invalidateActiveRequest() {
    activeToken += 1
    resolutionController?.abort()
    resolutionController = null
  }

  function resetDialogState() {
    dialogMode.value = null
    candidates.value = []
    selectedCandidateIndex.value = null
    pendingCoordinates.value = null
    pendingArea.value = null
    status.value = 'idle'
  }

  function cancel() {
    invalidateActiveRequest()
    errorCode.value = null
    resetDialogState()
  }

  async function requestCurrentLocation({ background = false }: { background?: boolean } = {}) {
    invalidateActiveRequest()
    const token = activeToken
    errorCode.value = null
    candidates.value = []
    selectedCandidateIndex.value = null
    dialogMode.value = null
    pendingCoordinates.value = null
    pendingArea.value = null

    if (
      typeof window === 'undefined'
      || typeof navigator === 'undefined'
      || typeof navigator.geolocation?.getCurrentPosition !== 'function'
    ) {
      errorCode.value = 'position-unavailable'
      return false
    }
    if (!isLocationSecureContext()) {
      errorCode.value = 'position-unavailable'
      return false
    }

    status.value = 'locating'
    try {
      const position = await dependencies.getCurrentPosition({ background })
      if (token !== activeToken) return false
      const coordinates = {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
      }
      pendingCoordinates.value = coordinates

      // A new third-party lookup is always a separate, explicit, per-click decision.
      // The optional Home auto-use flow keeps its original AMap/provider path.
      if (!background) {
        status.value = 'awaiting-consent'
        dialogMode.value = 'consent'
        return true
      }

      const selected = await weatherStore.selectCurrentCoordinates({
        ...coordinates,
        locale: options.locale.value,
        fallbackName: options.fallbackName(),
      })
      if (token !== activeToken) return false
      status.value = 'idle'
      pendingCoordinates.value = null
      if (selected) await options.onSelected?.()
      return selected
    } catch (error) {
      if (token !== activeToken) return false
      errorCode.value = geolocationErrorCode(error)
      status.value = 'idle'
      return false
    }
  }

  async function continueResolution() {
    const coordinates = pendingCoordinates.value
    if (!coordinates || dialogMode.value !== 'consent') return false

    invalidateActiveRequest()
    const token = activeToken
    resolutionController = new AbortController()
    status.value = 'resolving'
    dialogMode.value = 'resolving'
    errorCode.value = null

    try {
      const signal = resolutionController.signal
      const locale = options.locale.value
      const reverseGeocode = dependencies.reverseGeocode ?? reverseGeocodeCurrentCoordinates
      const reverse = await reverseGeocode(coordinates, { signal, locale })
      if (token !== activeToken || signal.aborted) return false
      pendingArea.value = makeCurrentWeatherLocation(coordinates, reverse, options.fallbackName(), locale)

      if (!canUseXiaomiForDevice() || reverse.countryCode !== 'CN') {
        return await useResolvedArea(pendingArea.value, token)
      }

      const result = await dependencies.resolve(
        coordinates,
        {
          // Reuse this click's single consented lookup; no additional request.
          reverseGeocode: async () => reverse,
          searchXiaomi: weatherProviderRuntime.searchXiaomi,
        },
        signal,
      )
      if (token !== activeToken || signal.aborted || !canUseXiaomiForDevice()) return false

      candidates.value = result.candidates
      selectedCandidateIndex.value = null
      status.value = 'awaiting-confirmation'
      dialogMode.value = 'candidates'
      return true
    } catch (error) {
      if (token !== activeToken) return false
      const code = resolutionErrorCode(error)
      if (code === 'aborted') return false
      const knownArea = pendingArea.value
      const fallback = knownArea ?? makeCurrentWeatherLocation(
        coordinates, null, options.fallbackName(), options.locale.value,
      )
      return await useResolvedArea(fallback, token, knownArea ? 'xiaomi-no-candidate' : code)
    } finally {
      if (token === activeToken) resolutionController = null
    }
  }

  async function useResolvedArea(
    location: WeatherLocation,
    token: number,
    warning?: CurrentLocationResolutionErrorCode,
  ) {
    const selected = await weatherStore.selectLocation(location, {
      allowOpenMeteoForDevice: true,
      callerSignal: resolutionController?.signal,
    })
    if (token !== activeToken) return false

    resetDialogState()
    errorCode.value = selected ? warning ?? null : warning ?? 'position-unavailable'
    if (selected) {
      await options.onSelected?.()
    } else {
      dialogMode.value = 'error'
    }
    return selected
  }

  async function confirmCandidate() {
    const coordinates = pendingCoordinates.value
    const index = selectedCandidateIndex.value
    if (
      !coordinates
      || index === null
      || !candidates.value[index]
      || !canUseXiaomiForDevice()
    ) return false

    const token = activeToken
    resolutionController = new AbortController()
    const { signal } = resolutionController
    status.value = 'confirming'
    const location = createConfirmedXiaomiCurrentLocation(
      candidates.value[index].location,
      coordinates,
      pendingArea.value ?? undefined,
    )
    const selected = await weatherStore.selectLocation(location, { preferXiaomiForDevice: true, callerSignal: signal })
    if (token !== activeToken || signal.aborted) return false
    if (!selected && pendingArea.value) {
      try {
        return await useResolvedArea(pendingArea.value, token, 'xiaomi-no-candidate')
      } finally {
        if (token === activeToken) resolutionController = null
      }
    }
    resolutionController = null
    if (!selected) {
      errorCode.value = 'position-unavailable'
      status.value = 'awaiting-confirmation'
      return false
    }

    resetDialogState()
    await options.onSelected?.()
    return true
  }

  function selectCandidate(index: number) {
    if (Number.isInteger(index) && index >= 0 && index < candidates.value.length) {
      selectedCandidateIndex.value = index
    }
  }

  async function chooseOtherLocation() {
    cancel()
    await options.onManualSearch?.()
  }

  watch(
    [() => weatherStore.provider, () => options.locale.value],
    () => {
      if (dialogOpen.value || isBusy.value) cancel()
    },
  )

  onBeforeUnmount(cancel)

  return {
    status,
    dialogMode,
    dialogOpen,
    isBusy,
    candidates,
    selectedCandidateIndex,
    errorCode,
    requestCurrentLocation,
    continueResolution,
    confirmCandidate,
    selectCandidate,
    chooseOtherLocation,
    cancel,
  }
}
