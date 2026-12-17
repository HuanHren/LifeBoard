import type { AppLocale } from '@/i18n/types'
import type { CurrentCoordinates, ReverseGeocodedLocation } from '@/modules/weather/types/currentLocationResolution'
import type { WeatherLocation } from '@/modules/weather/types/weather'

function safeAreaName(input: string | undefined) {
  const trimmed = input?.trim()
  return trimmed && trimmed.length <= 100 && !/[\p{Cc}\p{Cf}]/u.test(trimmed) ? trimmed : undefined
}

export function makeCurrentWeatherLocation(
  coordinates: CurrentCoordinates,
  region: ReverseGeocodedLocation | null,
  fallbackName: string,
  locale: AppLocale = 'zh-CN',
): WeatherLocation {
  const { latitude, longitude } = coordinates
  const province = safeAreaName(region?.principalSubdivision)
  const city = safeAreaName(region?.city)
  // The existing city geocoder can confirm administrative areas, not a street address.
  // Do not reinterpret locality labels such as road/community names as a district.
  const locality = safeAreaName(region?.locality)
  const cnDistrict = [locality, ...(region?.administrativeNames ?? [])
    .filter(({ level }) => level !== undefined && level >= 7 && level <= 9)
    .map(({ name }) => safeAreaName(name))]
    .find((name) => name && /(?:区|县|旗)$/.test(name) && name !== city && name !== province)
  const area = region?.countryCode === 'CN' ? cnDistrict : locality
  const country = safeAreaName(region?.countryName)
  const administrativeNames = locale === 'zh-CN' ? [province, city, area] : [area, city, province]
  const parts = [...new Set(administrativeNames.filter((part): part is string => !!part))]
  const name = area ?? city ?? province ?? country ?? fallbackName
  const coordinateLabel = [latitude.toFixed(2), longitude.toFixed(2)].join(', ')
  const displayLabel = parts.length
    ? parts.join(locale === 'zh-CN' ? ' · ' : ', ')
    : country ? `${country} · ${coordinateLabel}` : `${fallbackName} · ${coordinateLabel}`

  return {
    id: `current-location-${longitude.toFixed(5)}-${latitude.toFixed(5)}`,
    name,
    displayLabel,
    kind: 'Location',
    admin1: province ?? null,
    country: country ?? '',
    countryCode: region?.countryCode ?? '',
    latitude,
    longitude,
    elevation: null,
    timezone: 'auto',
  }
}
