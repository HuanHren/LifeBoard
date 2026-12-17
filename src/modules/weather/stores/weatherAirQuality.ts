import { computed, shallowRef, type ShallowRef } from 'vue'
import { createWeatherRequestSlot } from '@/modules/weather/services/weatherRequestSlot'
import { fetchOpenMeteoAirQuality, OpenMeteoAirQualityServiceError } from '@/modules/weather/services/openMeteoAirQualityService'
import type { WeatherLocation, WeatherSnapshot, WeatherRequestStatus } from '@/modules/weather/types/weather'
import type { AirQualityErrorKind, AirQualitySnapshot } from '@/modules/weather/types/airQuality'
import { createAirQualityLocationId, normalizeOpenMeteoAirQuality } from '@/modules/weather/utils/airQualityNormalizer'

const AIR_QUALITY_FRESHNESS_MS = 30 * 60 * 1000

function getAirQualityErrorKind(error: unknown): AirQualityErrorKind {
  if (error instanceof OpenMeteoAirQualityServiceError) {
    return error.kind
  }

  return 'network'
}

export function createWeatherAirQuality(weather: ShallowRef<WeatherSnapshot | null>, selectedLocation: ShallowRef<WeatherLocation | null>) {
  const airQualityRequests = createWeatherRequestSlot<void>()
  const airQuality = shallowRef<AirQualitySnapshot | null>(null)
  const airQualityStatus = shallowRef<WeatherRequestStatus>('idle')
  const airQualityError = shallowRef<AirQualityErrorKind | null>(null)
  const airQualityLocationId = shallowRef<string | null>(null)
  const airQualityRequestLocationId = shallowRef<string | null>(null)
  const airQualityFetchedAt = shallowRef<string | null>(null)

  const displayWeatherLocationId = computed(() =>
    weather.value ? createAirQualityLocationId(weather.value.location) : null,
  )
  const displayAirQuality = computed(() => {
    if (!displayWeatherLocationId.value || !airQuality.value) {
      return null
    }

    return airQuality.value.locationId === displayWeatherLocationId.value
      ? airQuality.value
      : null
  })
  const displayAirQualityStatus = computed<WeatherRequestStatus>(() => {
    if (!displayWeatherLocationId.value) {
      return 'idle'
    }

    if (displayAirQuality.value) {
      return 'success'
    }

    if (
      airQualityStatus.value === 'loading' &&
      airQualityRequestLocationId.value === displayWeatherLocationId.value
    ) {
      return 'loading'
    }

    if (
      airQualityStatus.value === 'error' &&
      airQualityRequestLocationId.value === displayWeatherLocationId.value
    ) {
      return 'error'
    }

    return 'idle'
  })
  const displayAirQualityError = computed(() =>
    displayAirQualityStatus.value === 'error' ? airQualityError.value : null,
  )
  function hasFreshAirQuality(location: WeatherLocation) {
    const locationId = createAirQualityLocationId(location)

    if (
      !airQuality.value ||
      airQualityStatus.value !== 'success' ||
      airQualityLocationId.value !== locationId ||
      !airQualityFetchedAt.value
    ) {
      return false
    }

    const fetchedTime = Date.parse(airQualityFetchedAt.value)
    return Number.isFinite(fetchedTime) && Date.now() - fetchedTime < AIR_QUALITY_FRESHNESS_MS
  }

  async function loadAirQuality(
    location = selectedLocation.value,
    options: { force?: boolean } = {},
  ) {
    if (!location) {
      return
    }

    const requestLocationId = createAirQualityLocationId(location)

    if (!options.force && hasFreshAirQuality(location)) {
      return
    }

    const request = airQualityRequests.begin()
    const { signal } = request
    airQualityRequestLocationId.value = requestLocationId
    airQualityStatus.value = 'loading'
    airQualityError.value = null

    try {
      const response = await fetchOpenMeteoAirQuality(
        location,
        signal,
      )
      if (
        !request.isCurrent() ||
        !weather.value ||
        createAirQualityLocationId(weather.value.location) !== requestLocationId
      ) {
        return
      }

      const snapshot = normalizeOpenMeteoAirQuality(response, location)
      airQuality.value = snapshot
      airQualityLocationId.value = requestLocationId
      airQualityFetchedAt.value = snapshot.fetchedAt
      airQualityStatus.value = 'success'
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return
      }

      if (
        !request.isCurrent() ||
        !weather.value ||
        createAirQualityLocationId(weather.value.location) !== requestLocationId
      ) {
        return
      }

      airQualityError.value = getAirQualityErrorKind(error)
      airQualityStatus.value = 'error'
    }
  }

  function retryAirQuality() {
    return loadAirQuality(weather.value?.location ?? selectedLocation.value, { force: true })
  }

  function clearAirQuality() {
    airQualityRequests.cancel()
    airQuality.value = null
    airQualityStatus.value = 'idle'
    airQualityError.value = null
    airQualityLocationId.value = null
    airQualityRequestLocationId.value = null
    airQualityFetchedAt.value = null
  }

  return { airQuality, airQualityStatus, airQualityError, airQualityLocationId, airQualityRequestLocationId, airQualityFetchedAt, displayAirQuality, displayAirQualityStatus, displayAirQualityError, loadAirQuality, retryAirQuality, clearAirQuality }
}
