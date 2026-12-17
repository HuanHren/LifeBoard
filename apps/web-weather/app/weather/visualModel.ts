export type WeatherVisualKind = 'rain' | 'snow' | 'hail' | 'fog' | 'sand' | 'dust' | 'haze' | 'wind' | 'cloud' | 'clear'
export type WeatherVisualIntensity = 'light' | 'moderate' | 'heavy' | 'storm'
export type WeatherVisualSolar = 'day' | 'twilight' | 'night'
export type WeatherSceneId = 'night-rain' | 'night-haze' | 'day-clear' | 'twilight-dusk' | 'night-clear' |
  'day-cloudy' | 'night-cloudy' | 'day-rain' | 'thunderstorm' | 'day-snow-icy' | 'night-snow-icy' | 'fog' | 'day-haze-dust'

export interface VisualPrecipitation {
  readonly unit: 'caiyun-radar' | 'mm/h'
  readonly value: number
}

export interface WeatherVisualInput {
  readonly source: 'xiaomi' | 'caiyun' | 'wmo' | 'canonical'
  readonly code: number | string
  readonly isDay?: boolean | null
  readonly localHour?: number | null
  readonly sunriseHour?: number | null
  readonly sunsetHour?: number | null
  readonly precipitation?: VisualPrecipitation | null
  readonly secondary?: readonly WeatherVisualKind[]
  readonly thunder?: boolean
}

interface Condition {
  readonly kind: WeatherVisualKind
  readonly intensity: WeatherVisualIntensity
  readonly thunder?: boolean
  readonly overcast?: boolean
}

function condition(kind: WeatherVisualKind, intensity: WeatherVisualIntensity = 'light', thunder = false, overcast = false): Condition {
  return { kind, intensity, thunder, overcast }
}

const clear = condition('clear')
const partly = condition('cloud')
const overcast = condition('cloud', 'moderate', false, true)
const fog = condition('fog')
const haze = condition('haze')
const sand = condition('sand', 'heavy')
const dust = condition('dust', 'moderate')
const rain = condition('rain')
const rainModerate = condition('rain', 'moderate')
const rainHeavy = condition('rain', 'heavy')
const storm = condition('rain', 'storm', true)
const snow = condition('snow')
const snowModerate = condition('snow', 'moderate')
const snowHeavy = condition('snow', 'heavy')
const hail = condition('hail', 'heavy', true)
const hailStorm = condition('hail', 'storm', true)

// This raw Xiaomi table is intentionally independent of display/WMO codes. 33 is
// the product's extreme-wind override, not the historical canonical snow alias.
const xiaomi: Readonly<Record<number, Condition>> = {
  0: clear, 1: partly, 2: overcast, 3: rain, 4: storm, 5: hail, 6: snowModerate,
  7: rain, 8: rainModerate, 9: rainHeavy, 10: storm, 11: storm, 12: storm,
  13: snow, 14: snow, 15: snowModerate, 16: snowHeavy, 17: snowHeavy, 18: fog, 19: snow,
  20: sand, 21: rainModerate, 22: rainHeavy, 23: rainHeavy, 24: storm, 25: storm,
  26: snowModerate, 27: snowHeavy, 28: snowHeavy, 29: dust, 30: sand, 31: sand,
  32: fog, 33: condition('wind', 'storm'), 49: fog,
  53: haze, 54: condition('haze', 'moderate'), 55: condition('haze', 'heavy'), 56: condition('haze', 'storm'),
  57: fog, 58: condition('fog', 'heavy'), 301: rainModerate, 302: snowModerate,
}

const wmo: Readonly<Record<number, Condition>> = {
  0: clear, 1: clear, 2: partly, 3: overcast, 45: fog, 48: fog,
  51: rain, 53: rain, 55: rainModerate, 56: snow, 57: snowModerate,
  61: rain, 63: rainModerate, 65: rainHeavy, 66: snow, 67: snowHeavy,
  71: snow, 73: snowModerate, 75: snowHeavy, 77: snow, 80: rain, 81: rainModerate,
  82: rainHeavy, 85: snow, 86: snowHeavy, 95: storm, 96: hail, 99: hailStorm,
}

const canonicalExtra: Readonly<Record<number, Condition>> = { 10003: overcast, 10045: haze, 10046: dust }
const named = new Map<string, Condition>([
  ['CLEAR', clear], ['CLEAR_DAY', clear], ['CLEAR_NIGHT', clear],
  ['PARTLY_CLOUDY', partly], ['PARTLY_CLOUDY_DAY', partly], ['PARTLY_CLOUDY_NIGHT', partly],
  ['CLOUDY', overcast], ['OVERCAST', overcast], ['FOG', fog],
  ['LIGHT_HAZE', haze], ['MODERATE_HAZE', condition('haze', 'moderate')], ['HEAVY_HAZE', condition('haze', 'heavy')],
  ['HAZE', haze], ['SAND', sand], ['DUST', dust], ['SAND_DUST', dust], ['WIND', condition('wind')],
  ['LIGHT_RAIN', rain], ['MODERATE_RAIN', rainModerate], ['HEAVY_RAIN', rainHeavy], ['STORM_RAIN', storm],
  ['DRIZZLE', rain], ['THUNDERSTORM', storm], ['HAIL', hail], ['SLEET_FREEZING', snowModerate],
  ['LIGHT_SNOW', snow], ['MODERATE_SNOW', snowModerate], ['HEAVY_SNOW', snowHeavy], ['STORM_SNOW', condition('snow', 'storm')],
])

export function classifyPrecipitation(sample: VisualPrecipitation): WeatherVisualIntensity | null {
  const { value, unit } = sample
  if (!Number.isFinite(value) || value <= 0) return null
  if (unit === 'caiyun-radar') {
    if (value < .031 || value > 1) return null
    return value < .25 ? 'light' : value < .35 ? 'moderate' : value < .48 ? 'heavy' : 'storm'
  }
  return value < 2.5 ? 'light' : value < 8 ? 'moderate' : value < 16 ? 'heavy' : 'storm'
}

const clock = (value: number | null | undefined): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value < 24

function solarFor(input: WeatherVisualInput, name: string): WeatherVisualSolar {
  const { localHour, sunriseHour, sunsetHour } = input
  if (clock(localHour) && clock(sunriseHour) && clock(sunsetHour) && sunriseHour !== sunsetHour) {
    const wrapped = (n: number) => (n + 24) % 24
    const distance = (a: number, b: number) => Math.min(wrapped(a - b), wrapped(b - a))
    if (Math.min(distance(localHour, sunriseHour), distance(localHour, sunsetHour)) <= 35 / 60 + 1e-9) return 'twilight'
    return wrapped(localHour - sunriseHour) < wrapped(sunsetHour - sunriseHour) ? 'day' : 'night'
  }
  if (typeof input.isDay === 'boolean') return input.isDay ? 'day' : 'night'
  if (name.endsWith('_NIGHT')) return 'night'
  if (name.endsWith('_DAY')) return 'day'
  return clock(localHour) && (localHour < 6 || localHour >= 18) ? 'night' : 'day'
}

const priority: readonly WeatherVisualKind[] = ['snow', 'hail', 'rain', 'fog', 'sand', 'dust', 'haze', 'wind', 'cloud', 'clear']
const intensities: readonly WeatherVisualIntensity[] = ['light', 'moderate', 'heavy', 'storm']

export function resolveWeatherVisual(input: WeatherVisualInput) {
  const name = typeof input.code === 'string' ? input.code.trim().toUpperCase().replace(/[-\s]+/g, '_') : ''
  const numeric = typeof input.code === 'number' ? input.code : /^\d+$/.test(name) ? Number(name) : NaN
  const primary = (input.source === 'xiaomi' ? xiaomi[numeric] : input.source === 'wmo' ? wmo[numeric]
    : input.source === 'caiyun' ? named.get(name) : canonicalExtra[numeric] ?? wmo[numeric] ?? named.get(name)) ?? partly
  const classification = input.precipitation ? classifyPrecipitation(input.precipitation) : null
  const observedRain = classification && !['snow', 'hail', 'rain'].includes(primary.kind) ? 'rain' : undefined
  const all = new Set<WeatherVisualKind>([primary.kind, ...(input.secondary ?? [])])
  if (observedRain) all.add(observedRain)
  const kind = priority.find(value => all.has(value)) ?? primary.kind
  const secondary = Object.freeze(priority.filter(value => value !== kind && all.has(value)))
  const intensity = classification && ['rain', 'snow', 'hail'].includes(kind)
    ? intensities[Math.max(intensities.indexOf(classification), kind === primary.kind ? intensities.indexOf(primary.intensity) : 0)]!
    : kind === primary.kind ? primary.intensity : 'light'
  const thunder = input.thunder === true || primary.thunder === true
  const solar = solarFor(input, name)
  const night = solar === 'night'
  let scene: WeatherSceneId
  switch (kind) {
    case 'snow': case 'hail': scene = night ? 'night-snow-icy' : 'day-snow-icy'; break
    case 'rain': scene = thunder ? 'thunderstorm' : night ? 'night-rain' : 'day-rain'; break
    case 'fog': scene = 'fog'; break
    case 'sand': case 'dust': case 'haze': scene = night ? 'night-haze' : 'day-haze-dust'; break
    case 'wind': case 'cloud': scene = night ? 'night-cloudy' : 'day-cloudy'; break
    default: scene = night ? 'night-clear' : solar === 'twilight' ? 'twilight-dusk' : 'day-clear'
  }
  return Object.freeze({ scene, kind, intensity, solar, secondary, thunder })
}
