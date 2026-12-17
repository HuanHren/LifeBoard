import type { WeatherLocation, WeatherSnapshot } from '../types/weather'
import type { CanonicalWeatherCondition, ProviderWeatherSnapshot } from '../providers/types'
import { WEATHER_CONDITION_CODES } from '../constants/weatherConditionCodes'
import { getWeatherCondition } from '../utils/weatherCodes'
import { DEFAULT_CONFIG, type ForecastData, type WeatherConfig, type WeatherData, type WeatherType } from './weatherTypes'

export interface LiveWeatherHour {
  time: string
  temperature: number
  precipitation: number | null
  precipitationProbability: number | null
  windSpeed: number | null
  conditionCode: number
  conditionLabel: string
  scene: WeatherType
  isDay: boolean | null
}

export interface LiveWeatherDay {
  date: string
  temperatureMax: number | null
  temperatureMin: number | null
  precipitationSum: number | null
  precipitationProbability: number | null
  windSpeed: number | null
  conditionCode: number
  conditionLabel: string
  scene: WeatherType
  nightCondition?: CanonicalWeatherCondition
}

export interface LiveWeatherObservation {
  locationName: string
  temperature: number
  apparentTemperature: number | null
  temperatureMax: number | null
  temperatureMin: number | null
  conditionCode: number
  conditionLabel: string
  scene: WeatherType
  isDay: boolean
  observedAt: string | null
  localDate: string | null
  localHour: number | null
  sunrise: string | null
  sunset: string | null
  /** Metric metres, independent of the original provider. */
  visibility: number | null
  humidity: number | null
  pressure: number | null
  uvIndex: number | null
  windSpeed: number | null
  windDirection: number | null
  precipitation: number | null
  units: WeatherSnapshot['units']
  provider: WeatherSnapshot['provider']
  hourly: LiveWeatherHour[]
  daily: LiveWeatherDay[]
  /** Display-only additional provider rows for the in-page outlook, capped at 15. */
  extendedDaily?: LiveWeatherDay[]
  alerts: Pick<WeatherSnapshot['alerts'][number], 'title' | 'description' | 'severityLabel' | 'status' | 'issuingAuthority' | 'issuedAt' | 'provider'>[]
  shortTermPrecipitation: WeatherSnapshot['shortTermPrecipitation']
  advice: WeatherSnapshot['advice']
}

// Weather presets and parameter envelopes adapted from greywen/web-weather 69ec744f (README MIT).
const clamp = (value: number, minimum: number, maximum: number) => Math.min(maximum, Math.max(minimum, value))
const finite = (value: number | null | undefined) => typeof value === 'number' && Number.isFinite(value) ? value : null
const conditionCode = (value: number) => Number.isSafeInteger(value) ? value : -1
export function presetableWeather(weather: WeatherType, time: number): WeatherConfig {
  return {
    ...DEFAULT_CONFIG, time,
    ...(weather === 'hail' ? { particleCount: 5, cloudCover: .8, hailCount: 30, speed: 2 } : {}),
    ...(weather === 'sandstorm' ? { sandDensity: .6, speed: 1 } : {}),
  }
}

export function conditionWeatherScene(code: number): WeatherType {
  if (code === WEATHER_CONDITION_CODES.sandDust) return 'sandstorm'
  if (code === WEATHER_CONDITION_CODES.haze || code === 45 || code === 48) return 'foggy'
  if ([96, 99].includes(code)) return 'hail'
  if ([51, 53, 55, 61, 63, 65, 80, 81, 82, 95].includes(code)) return 'rainy'
  if ([56, 57, 66, 67].includes(code)) return 'icy'
  if ([71, 73, 75, 77, 85, 86].includes(code)) return 'snowy'
  return code === 0 || code === 1 ? 'sunny' : 'cloudy'
}

/** Compatibility helper for callers explicitly synthesizing a scene from numeric samples. */
export function forecastWeatherType(code: number, visibility: number, windSpeed: number, precipitation: number): WeatherType {
  if ([2, 3, WEATHER_CONDITION_CODES.cloudy].includes(code) && visibility < 2_000 && windSpeed > 40 && precipitation < 1) return 'sandstorm'
  return conditionWeatherScene(code)
}

function localMinutes(value: string | null): number | null {
  const match = value?.match(/(?:^|[T ])(\d{2}):(\d{2})/)
  if (!match) return null
  const hour = Number(match[1]); const minute = Number(match[2])
  return hour < 24 && minute < 60 ? hour * 60 + minute : null
}

/** Offset-free feed timestamps are already local; offset-bearing instants must be localized explicitly. */
function localWallClock(value: string | null, timezone: string): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(value) || localMinutes(value) === null) return null
  if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) return value.slice(0, 16).replace(' ', 'T')
  const instant = Date.parse(value)
  if (!Number.isFinite(instant)) return null
  try {
    const fields = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(instant)
    const get = (name: string) => fields.find(({ type }) => type === name)?.value
    return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`
  } catch {
    return null
  }
}

export function sceneSunProgress(time: string, sunrise: string | null, sunset: string | null, isDay: boolean): number {
  if (!isDay) return -1
  const now = localMinutes(time); const rise = localMinutes(sunrise); const set = localMinutes(sunset)
  if (now === null || rise === null || set === null || set <= rise) return .5
  return clamp((now - rise) / (set - rise), 0, 1)
}

export function sceneForecastConfig(data: WeatherData, time: number): WeatherConfig {
  const { type, precipitation, windSpeed, visibility, windGusts } = data
  const cloudCover = clamp(data.cloudCover / 100, 0, 1)
  const rain = data.rain + data.showers
  const config: WeatherConfig = {
    ...DEFAULT_CONFIG, time, cloudCover, particleCount: 0,
    temperature: clamp(data.temperature, -10, 10),
    wind: Math.sin(data.windDirection * Math.PI / 180) * clamp(windSpeed / 25, 0, 2),
    fogDensity: clamp(1 - visibility / 10_000, 0, 1),
    thunder: [95, 96, 99].includes(data.weatherCode),
  }
  if (type === 'sunny') return { ...config, intensity: clamp(1 - cloudCover * .5, .5, 3) }
  if (type === 'rainy') return { ...config, particleCount: clamp(Math.round(rain * 60), 50, 600), speed: clamp(1 + rain * .3, 1, 4), intensity: clamp(rain / 10, .1, 1) }
  if (type === 'snowy' || type === 'icy') return { ...config, particleCount: clamp(Math.round(data.snowfall * 100), 30, 400), speed: clamp(.5 + data.snowfall * .1, .3, 2), intensity: clamp(data.snowfall / 5, .1, 1) }
  if (type === 'foggy' && visibility >= 10_000) return { ...config, fogDensity: .24 }
  if (type === 'hail') return { ...config, particleCount: clamp(Math.round(rain * 30), 5, 30), speed: clamp(1.5 + windGusts * .02, 1.5, 4), intensity: clamp(precipitation / 8, .3, 1), hailCount: clamp(Math.round(precipitation * 15), 10, 150) }
  if (type === 'sandstorm') return { ...config, particleCount: clamp(Math.round(windSpeed * 4), 80, 350), speed: clamp(windSpeed / 20, 1, 3), intensity: clamp(windSpeed / 50, .3, 1), sandDensity: clamp(1 - visibility / 5000, .2, 1) }
  return config
}

function meters(value: number | null, unit: string) {
  const quantity = finite(value)
  if (quantity === null || quantity < 0) return null
  switch (unit.trim().toLowerCase()) {
    case 'm': case 'metres': case 'meters': return quantity
    case 'km': case 'kilometres': case 'kilometers': return finite(quantity * 1_000)
    default: return null
  }
}

/** Match the current weather store's stable displayed identity, not a label or station name. */
export function weatherSnapshotsMatchLocation(snapshot: WeatherSnapshot | null, selected: WeatherLocation | null): boolean {
  if (!snapshot || !selected) return false
  const displayed = snapshot.location
  if (String(displayed.id) !== String(selected.id)) return false
  return [displayed.latitude, displayed.longitude, selected.latitude, selected.longitude].every(Number.isFinite) &&
    displayed.latitude.toFixed(5) === selected.latitude.toFixed(5) && displayed.longitude.toFixed(5) === selected.longitude.toFixed(5)
}

const englishCondition = (code: number) => getWeatherCondition(code).label

/** The observation is display-only and does not include credentials, raw position or location identity. */
export function weatherDisplayPayload(snapshot: WeatherSnapshot, locationName: string, labelCondition = englishCondition, normalized?: ProviderWeatherSnapshot | null) {
  const { current, timezone } = snapshot
  const currentWall = localWallClock(current.time, timezone)
  const localDate = currentWall?.slice(0, 10) ?? null
  const minutes = localMinutes(currentWall)
  const hour = minutes === null ? null : minutes / 60
  const day = localDate ? snapshot.daily.find((item) => item.date === localDate) : undefined
  const sunrise = localWallClock(day?.sunrise ?? null, timezone)
  const sunset = localWallClock(day?.sunset ?? null, timezone)
  const rise = localMinutes(sunrise); const set = localMinutes(sunset)
  const isDay = current.isDay ?? (minutes !== null && (rise !== null && set !== null && rise < set
    ? minutes >= rise && minutes < set : minutes >= 6 * 60 && minutes < 18 * 60))
  const code = conditionCode(current.effectConditionCode ?? current.condition.code)
  const type = conditionWeatherScene(code)
  const visibility = meters(current.visibility, snapshot.units.visibility)
  const direction = finite(current.windDirection)
  const precipitation = snapshot.provider === 'caiyun' ? null : finite(current.precipitation)
  const windSpeed = finite(current.windSpeed)

  const weatherData: WeatherData = {
    type, locationName, isDay, sunProgress: sceneSunProgress(currentWall ?? '', sunrise, sunset, isDay),
    temperature: current.temperature, apparentTemperature: finite(current.apparentTemperature) ?? current.temperature,
    rain: snapshot.provider === 'caiyun' ? 0 : finite(current.rain) ?? 0,
    showers: finite(current.showers) ?? 0, snowfall: finite(current.snowfall) ?? 0,
    precipitation: precipitation ?? 0, cloudCover: finite(current.cloudCover) ?? (type === 'cloudy' ? 75 : 0),
    windSpeed: windSpeed ?? 0, windDirection: direction ?? 0, windGusts: finite(current.windGusts) ?? 0,
    humidity: finite(current.relativeHumidity) ?? 0, visibility: visibility ?? 10_000, weatherCode: code,
  }
  const localHourKey = currentWall?.slice(0, 13)
  const hourlySource = snapshot.hourly.map((item) => ({ item, time: localWallClock(item.time, timezone) ?? item.time }))
  const upcoming = localHourKey ? hourlySource.filter(({ time }) => time.slice(0, 13) >= localHourKey) : hourlySource
  const upcomingDays = localDate ? snapshot.daily.filter(({ date }) => date >= localDate) : snapshot.daily
  const hourly: LiveWeatherHour[] = upcoming.slice(0, 24).map(({ item, time }) => {
    const code = conditionCode(item.condition.code)
    return { time, temperature: item.temperature, precipitation: finite(item.precipitation),
      precipitationProbability: finite(item.precipitationProbability), windSpeed: finite(item.windSpeed),
      conditionCode: code, conditionLabel: labelCondition(code), scene: conditionWeatherScene(code), isDay: item.isDay }
  })
  const nativeNight = normalized?.provider === 'xiaomi' && snapshot.provider === 'xiaomi'
    && normalized.updatedAt === snapshot.fetchedAt && normalized.current.observedAt === current.time
    && (snapshot.location.providerLocationIds?.xiaomi === normalized.location.providerLocationId ||
      (normalized.location.latitude === snapshot.location.latitude && normalized.location.longitude === snapshot.location.longitude))
    ? new Map(normalized.daily.map(item => [item.date, item.nightCondition.id])) : null
  function projectDay(item: WeatherSnapshot['daily'][number]): LiveWeatherDay {
    const code = conditionCode(item.condition.code)
    const night = nativeNight?.get(item.date)
    return { date: item.date, temperatureMin: finite(item.temperatureMin), temperatureMax: finite(item.temperatureMax),
      precipitationSum: finite(item.precipitationSum), precipitationProbability: finite(item.precipitationProbabilityMax),
      windSpeed: finite(item.windSpeedMax), conditionCode: code, conditionLabel: labelCondition(code), scene: conditionWeatherScene(code),
      ...(night && night !== 'unknown' ? { nightCondition: night } : {}) }
  }
  const daily = upcomingDays.slice(0, 4).map(projectDay)
  const seenDays = new Set<string>()
  const extendedDaily: LiveWeatherDay[] = []
  for (const item of upcomingDays) {
    if (seenDays.has(item.date)) continue
    seenDays.add(item.date)
    extendedDaily.push(projectDay(item))
    if (extendedDaily.length === 15) break
  }
  const observation: LiveWeatherObservation = {
    locationName, temperature: current.temperature, apparentTemperature: finite(current.apparentTemperature),
    temperatureMax: finite(day?.temperatureMax), temperatureMin: finite(day?.temperatureMin),
    conditionCode: code, conditionLabel: labelCondition(code), scene: type, isDay,
    observedAt: currentWall ? current.time : null, localDate, localHour: hour, sunrise, sunset, visibility,
    humidity: finite(current.relativeHumidity), pressure: finite(current.pressure), uvIndex: finite(current.uvIndex),
    windSpeed, windDirection: direction, precipitation, units: { ...snapshot.units, visibility: 'm' }, provider: snapshot.provider,
    hourly, daily, extendedDaily,
    alerts: snapshot.alerts.map(({ title, description, severityLabel, status, issuingAuthority, issuedAt, provider }) =>
      ({ title, description, severityLabel, status, issuingAuthority, issuedAt, provider })),
    shortTermPrecipitation: snapshot.shortTermPrecipitation,
    advice: snapshot.advice,
  }
  const forecastData: ForecastData = {
    hourly: hourly.map((item) => ({
      time: item.time, temperature: item.temperature, weatherCode: item.conditionCode,
      precipitation: item.precipitation ?? 0, windSpeed: item.windSpeed ?? 0, cloudCover: 0, humidity: 0,
      type: item.scene,
    })),
    daily: upcomingDays.slice(0, 7).map((item) => ({
      date: item.date, temperatureMin: item.temperatureMin, temperatureMax: item.temperatureMax, weatherCode: item.condition.code,
      precipitationSum: item.precipitationSum ?? 0, windSpeedMax: item.windSpeedMax ?? 0,
      type: conditionWeatherScene(item.condition.code),
    })),
  }
  return { weatherData, forecastData, localHour: hour ?? 12, observation }
}
