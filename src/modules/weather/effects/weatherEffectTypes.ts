export const WEATHER_EFFECT_TYPES = Object.freeze([
  'clear', 'partly-cloudy', 'overcast', 'fog', 'rain', 'thunderstorm',
  'snow', 'sleet', 'wind', 'dust', 'hail',
] as const)

export type WeatherEffectType = typeof WEATHER_EFFECT_TYPES[number]

/** Public atmosphere controls. Strengths, rates and visibility are all in [0, 1]. */
export interface WeatherEffectsConfig {
  readonly weatherType: WeatherEffectType
  readonly cloudCover: number
  readonly cloudDensity: number
  readonly rainRate: number
  readonly snowRate: number
  readonly hailRate: number
  readonly windSpeed: number
  /** Meteorological bearing in degrees clockwise from true north. */
  readonly windDirection: number
  readonly fogDensity: number
  readonly dustRate: number
  readonly thunderProbability: number
  /** Normalized clarity: 1 represents 10 km or more, 0 represents opaque. */
  readonly visibility: number
  /** Temperature in degrees Celsius, not normalized. */
  readonly temperature: number
  readonly isNight: boolean
}

export type WeatherEffectsConfigInput = Readonly<Partial<Record<keyof WeatherEffectsConfig, unknown>>>

export interface NormalizedWeatherEffect {
  readonly type: WeatherEffectType
  /** Normalized rendering inputs, separate from physical weather measurements. */
  readonly appearance?: WeatherEffectsConfig
  /** Visual strength in [0, 1], not a measurement. */
  readonly intensity: number
  /** Liquid rain plus showers in mm/hour; zero also represents unavailable. */
  readonly rainRate: number
  /** Fresh snowfall depth in cm/hour; zero also represents unavailable. */
  readonly snowRate: number
  /** Sustained wind in metres/second. */
  readonly windSpeed: number
  /** Meteorological direction: degrees clockwise from north, where wind comes from. */
  readonly windDirection: number
  readonly thunder: boolean
  /** Dust visual load in [0, 1], not particulate concentration. */
  readonly dustRate: number
  /** Visibility in metres; zero also represents unavailable. */
  readonly visibility: number
}

/** Optional renderer inputs may come from an untrusted persisted or test payload. */
export type WeatherEffectInput = Readonly<Partial<Record<keyof NormalizedWeatherEffect, unknown>>>
