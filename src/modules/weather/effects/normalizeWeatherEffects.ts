import { WEATHER_CONDITION_CODES } from '@/modules/weather/constants/weatherConditionCodes'
import type { WeatherSnapshot } from '@/modules/weather/types/weather'
import {
  WEATHER_EFFECT_TYPES,
  type NormalizedWeatherEffect,
  type WeatherEffectInput,
  type WeatherEffectType,
  type WeatherEffectsConfig,
  type WeatherEffectsConfigInput,
} from './weatherEffectTypes'

export interface WeatherEffectForecastInput {
  readonly provider: WeatherSnapshot['provider']
  readonly current: Readonly<Pick<WeatherSnapshot['current'],
    'rain' | 'showers' | 'snowfall' | 'cloudCover' | 'windSpeed' | 'windDirection' | 'visibility' | 'precipIntervalSeconds' | 'effectConditionCode'
  >> & {
    readonly condition: { readonly code: number }
    readonly temperature?: number | null
    readonly isDay?: boolean | null
  }
  readonly units: Readonly<Pick<WeatherSnapshot['units'], 'precipitation' | 'windSpeed' | 'visibility'>>
}

const typeSet: ReadonlySet<unknown> = new Set(WEATHER_EFFECT_TYPES)
const fallbackType: WeatherEffectType = 'partly-cloudy'

const finite = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : 0
const positive = (value: unknown) => Math.max(0, finite(value))
const strength = (value: unknown) => Math.min(1, positive(value))

const wrapBearing = (value: unknown) => ((finite(value) % 360) + 360) % 360

// Display references, not meteorological limits. Manual preview converts these back to
// physical simulation inputs, without modifying the live provider snapshot.
const DISPLAY_REFERENCE = { rainRate: 40, snowRate: 12, windSpeed: 30, visibility: 10_000 } as const
type CloudBand = readonly [cover: number, density: number]
const cloudBands: Readonly<Record<WeatherEffectType, CloudBand>> = {
  clear: [.06, .08], 'partly-cloudy': [.40, .34], overcast: [.91, .79], fog: [.58, .45],
  rain: [.78, .68], thunderstorm: [.96, .92], snow: [.82, .70], sleet: [.89, .78],
  wind: [.38, .30], dust: [.43, .26], hail: [.96, .88],
}
const effectAliases = new Map<string, WeatherEffectType>([
  ['sunny', 'clear'], ['clear-sky', 'clear'], ['mostly-clear', 'clear'],
  ['partly-cloudy', 'partly-cloudy'], ['partially-cloudy', 'partly-cloudy'],
  ['cloudy', 'overcast'], ['mostly-cloudy', 'overcast'],
  ['mist', 'fog'], ['haze', 'fog'], ['drizzle', 'rain'], ['showers', 'rain'],
  ['light-rain', 'rain'], ['moderate-rain', 'rain'], ['heavy-rain', 'rain'],
  ['storm', 'thunderstorm'], ['thunder', 'thunderstorm'],
  ['freezing-rain', 'sleet'], ['mixed', 'sleet'], ['snow-showers', 'snow'],
  ['windy', 'wind'], ['sand-dust', 'dust'], ['sandstorm', 'dust'],
  ['thunderstorm-with-hail', 'hail'], ['storm-and-hail', 'hail'],
])

function resolveWeatherType(value: unknown): WeatherEffectType {
  if (typeof value !== 'string') return fallbackType
  const normalized = value.trim().toLowerCase().replace(/[\s_]+/g, '-')
  return typeSet.has(normalized) ? normalized as WeatherEffectType : effectAliases.get(normalized) ?? fallbackType
}

export function normalizeWeatherEffectsConfig(input?: WeatherEffectsConfigInput | null): WeatherEffectsConfig {
  const weatherType = resolveWeatherType(input?.weatherType)
  const [cover, density] = cloudBands[weatherType]
  return Object.freeze({
    weatherType,
    cloudCover: strength(input?.cloudCover ?? cover),
    cloudDensity: strength(input?.cloudDensity ?? density),
    rainRate: strength(input?.rainRate),
    snowRate: strength(input?.snowRate),
    hailRate: strength(input?.hailRate),
    windSpeed: strength(input?.windSpeed),
    windDirection: wrapBearing(input?.windDirection),
    fogDensity: strength(input?.fogDensity),
    dustRate: strength(input?.dustRate),
    thunderProbability: strength(input?.thunderProbability),
    visibility: strength(input?.visibility ?? 1),
    temperature: finite(input?.temperature),
    isNight: input?.isNight === true,
  })
}

interface AppearanceObservations {
  readonly cloudCover?: number | null
  readonly visibilityKnown?: boolean
  readonly temperature?: number | null
  readonly isNight?: boolean
}

function appearanceForEffect(effect: NormalizedWeatherEffect, observations: AppearanceObservations = {}): WeatherEffectsConfig {
  const { type, intensity } = effect
  const [cover, density] = cloudBands[type]
  const cloudCover = typeof observations.cloudCover === 'number' && Number.isFinite(observations.cloudCover)
    ? strength(observations.cloudCover / 100)
    : cover
  const visibility = observations.visibilityKnown
    ? strength(effect.visibility / DISPLAY_REFERENCE.visibility)
    : type === 'fog' ? 1 - intensity * .93 : type === 'dust' ? 1 - intensity * .80 : 1

  // If a provider only reports a condition class, a separate visual strength still
  // shows it. Do not copy the fallback back into the observed mm/h or cm/h slots.
  const visuallyRainy = type === 'rain' || type === 'sleet' || type === 'thunderstorm' || type === 'hail'
  const visuallySnowy = type === 'snow' || type === 'sleet'
  return normalizeWeatherEffectsConfig({
    weatherType: type,
    cloudCover,
    cloudDensity: Math.max(density, cloudCover * .72),
    rainRate: effect.rainRate > 0 ? effect.rainRate / DISPLAY_REFERENCE.rainRate : visuallyRainy ? intensity * .64 : 0,
    snowRate: effect.snowRate > 0 ? effect.snowRate / DISPLAY_REFERENCE.snowRate : visuallySnowy ? intensity * .70 : 0,
    hailRate: type === 'hail' ? intensity * .83 : 0,
    windSpeed: effect.windSpeed / DISPLAY_REFERENCE.windSpeed,
    windDirection: effect.windDirection,
    fogDensity: type === 'fog' ? Math.max(intensity, 1 - visibility) : 0,
    dustRate: effect.dustRate,
    thunderProbability: type === 'thunderstorm' ? intensity * .88 : type === 'hail' ? intensity * .40 : 0,
    visibility,
    temperature: observations.temperature,
    isNight: observations.isNight,
  })
}

function withDerivedAppearance(effect: NormalizedWeatherEffect, observations?: AppearanceObservations): NormalizedWeatherEffect {
  return Object.freeze({ ...effect, appearance: appearanceForEffect(effect, observations) })
}

/** Applies preview controls to a separate immutable simulation input, not a live forecast. */
export function withWeatherEffectsConfig(
  effect: NormalizedWeatherEffect,
  overrides: WeatherEffectsConfigInput = {},
): NormalizedWeatherEffect {
  const previous = effect.appearance ?? appearanceForEffect(effect)
  const nextType = overrides.weatherType === undefined ? effect.type : resolveWeatherType(overrides.weatherType)
  const base = nextType === effect.type ? effect : makeWeatherEffectPreset(nextType, effect.intensity)
  const baseline = base.appearance ?? appearanceForEffect(base)
  const appearance = normalizeWeatherEffectsConfig({
    ...baseline,
    isNight: previous.isNight,
    temperature: previous.temperature,
    ...overrides,
    weatherType: nextType,
  })
  return Object.freeze({
    ...base,
    type: appearance.weatherType,
    appearance,
    rainRate: overrides.rainRate === undefined ? base.rainRate : appearance.rainRate * DISPLAY_REFERENCE.rainRate,
    snowRate: overrides.snowRate === undefined ? base.snowRate : appearance.snowRate * DISPLAY_REFERENCE.snowRate,
    windSpeed: overrides.windSpeed === undefined ? base.windSpeed : appearance.windSpeed * DISPLAY_REFERENCE.windSpeed,
    windDirection: overrides.windDirection === undefined ? base.windDirection : appearance.windDirection,
    dustRate: overrides.dustRate === undefined ? base.dustRate : appearance.dustRate,
    thunder: overrides.thunderProbability === undefined ? base.thunder : appearance.thunderProbability > 0,
    visibility: overrides.visibility === undefined ? base.visibility : appearance.visibility * DISPLAY_REFERENCE.visibility,
  })
}

export function normalizeWeatherEffect(input?: WeatherEffectInput | null): NormalizedWeatherEffect {
  const type = resolveWeatherType(input?.type)

  return Object.freeze({
    type,
    intensity: strength(input?.intensity),
    rainRate: positive(input?.rainRate),
    snowRate: positive(input?.snowRate),
    windSpeed: positive(input?.windSpeed),
    windDirection: wrapBearing(input?.windDirection),
    ...(input?.appearance && typeof input.appearance === 'object'
      ? { appearance: normalizeWeatherEffectsConfig(input.appearance) }
      : {}),
    thunder: typeof input?.thunder === 'boolean' ? input.thunder : type === 'thunderstorm',
    dustRate: strength(input?.dustRate),
    visibility: positive(input?.visibility),
  })
}

type ConditionProfile = readonly [type: WeatherEffectType, baseStrength: number, thunder?: true]

// These codes are the existing WeatherSnapshot display contract (WMO plus local cloudy/haze/dust).
// The numbers here control appearance only. Never turn a WMO code into an observed mm/h value.
const profileByCode: Readonly<Record<number, ConditionProfile>> = {
  0: ['clear', 0], 1: ['clear', .12], 2: ['partly-cloudy', .32], 3: ['overcast', .66],
  45: ['fog', .56], 48: ['fog', .72],
  51: ['rain', .18], 53: ['rain', .26], 55: ['rain', .36],
  56: ['sleet', .37], 57: ['sleet', .51],
  61: ['rain', .36], 63: ['rain', .56], 65: ['rain', .78],
  66: ['sleet', .52], 67: ['sleet', .78],
  71: ['snow', .35], 73: ['snow', .56], 75: ['snow', .8], 77: ['snow', .28],
  80: ['rain', .4], 81: ['rain', .63], 82: ['rain', .9],
  85: ['snow', .47], 86: ['snow', .88],
  95: ['thunderstorm', .76, true], 96: ['hail', .68, true], 99: ['hail', .92, true],
  [WEATHER_CONDITION_CODES.cloudy]: ['overcast', .57],
  [WEATHER_CONDITION_CODES.haze]: ['fog', .36],
  [WEATHER_CONDITION_CODES.sandDust]: ['dust', .6],
}

function convertUnit(value: number | null, unit: string, factors: Readonly<Record<string, number>>) {
  const normalized = typeof unit === 'string' ? unit.trim().toLowerCase() : ''
  return Object.hasOwn(factors, normalized) ? positive(value) * (factors[normalized] ?? 0) : 0
}

function openMeteoRates(snapshot: WeatherEffectForecastInput) {
  // Open-Meteo amounts cover the documented current interval. Metric rain/showers are mm,
  // while snowfall is already snow depth in cm. Caiyun default radar units and Xiaomi's
  // incomplete current precipitation do not satisfy this conversion contract.
  const interval = positive(snapshot.current.precipIntervalSeconds)
  if (snapshot.provider !== 'openMeteo' || snapshot.units.precipitation !== 'mm' || interval === 0) {
    return { rainRate: 0, snowRate: 0 }
  }

  return {
    rainRate: positive((positive(snapshot.current.rain) + positive(snapshot.current.showers)) * 3600 / interval),
    snowRate: positive(positive(snapshot.current.snowfall) * 3600 / interval),
  }
}

export function weatherEffectFromForecast(
  snapshot?: WeatherEffectForecastInput | null,
): NormalizedWeatherEffect {
  if (!snapshot?.current || !snapshot.units) return withDerivedAppearance(normalizeWeatherEffect())

  const { current, units } = snapshot
  const code = current.effectConditionCode ?? current.condition?.code
  const profile = typeof code === 'number' && Number.isInteger(code) ? profileByCode[code] : undefined
  let [type, intensity, thunder] = profile ?? [fallbackType, .25, false] as const
  const windSpeed = convertUnit(current.windSpeed, units.windSpeed, { 'km/h': 1 / 3.6, 'm/s': 1, mph: .44704, kn: .514444 })
  const visibility = convertUnit(current.visibility, units.visibility, { km: 1000, m: 1, mi: 1609.344 })
  const { rainRate, snowRate } = openMeteoRates(snapshot)

  if ((type === 'rain' || type === 'snow') && rainRate > 0 && snowRate > 0) {
    type = 'sleet'
    intensity = Math.max(intensity, .45)
  }

  // Breezy clear/cloudy conditions get motion without replacing fog, precipitation or an unknown condition.
  if (profile && (type === 'clear' || type === 'partly-cloudy' || type === 'overcast') && windSpeed >= 12) {
    type = 'wind'
    intensity = Math.max(intensity, strength(windSpeed / 28))
  }

  if (type === 'rain' || type === 'sleet' || type === 'thunderstorm') intensity = Math.max(intensity, strength(rainRate / 24))
  if (type === 'snow' || type === 'sleet') intensity = Math.max(intensity, strength(snowRate / 8))
  if (type === 'fog' && visibility > 0) intensity = Math.max(intensity, strength(1 - visibility / 3_000))
  if (profile && (type === 'partly-cloudy' || type === 'overcast')) {
    intensity = Math.max(intensity, strength(positive(current.cloudCover) / 100) * .72)
  }

  return withDerivedAppearance(normalizeWeatherEffect({
    type,
    intensity,
    rainRate,
    snowRate,
    windSpeed,
    windDirection: current.windDirection,
    thunder: thunder === true,
    dustRate: type === 'dust' ? intensity : 0,
    visibility,
  }), {
    cloudCover: current.cloudCover,
    visibilityKnown: typeof current.visibility === 'number' && Number.isFinite(current.visibility) &&
      current.visibility >= 0 && typeof units.visibility === 'string' && ['km', 'm', 'mi'].includes(units.visibility.trim().toLowerCase()),
    temperature: current.temperature,
    isNight: current.isDay === false,
  })
}

/** Manual-only synthetic weather; never used as provider observations. */
export function makeWeatherEffectPreset(
  type: WeatherEffectType,
  requestedIntensity = .65,
): NormalizedWeatherEffect {
  const intensity = strength(requestedIntensity)
  const windFactors: Partial<Record<WeatherEffectType, number>> = {
    rain: 9, thunderstorm: 20, snow: 6, sleet: 9, wind: 27, dust: 16, hail: 15,
  }
  const rainFactors: Partial<Record<WeatherEffectType, number>> = {
    rain: 24, thunderstorm: 40, sleet: 10, hail: 14,
  }
  const snowFactors: Partial<Record<WeatherEffectType, number>> = { snow: 8, sleet: 4 }

  return withDerivedAppearance(normalizeWeatherEffect({
    type, intensity,
    rainRate: (rainFactors[type] ?? 0) * intensity,
    snowRate: (snowFactors[type] ?? 0) * intensity,
    windSpeed: (windFactors[type] ?? 3) * intensity,
    windDirection: type === 'wind' || type === 'dust' ? 260 : 35,
    thunder: type === 'thunderstorm' && intensity > 0,
    dustRate: type === 'dust' ? intensity : 0,
    visibility: type === 'fog' ? 10_000 - 9_800 * intensity : type === 'dust' ? 10_000 - 8_700 * intensity : 10_000,
  }), { visibilityKnown: true })
}
