import type { LiveWeatherObservation } from '../../../../src/modules/weather/react/weatherModel'
import type { WeatherConfig, WeatherData, WeatherType } from '../../../../src/modules/weather/react/weatherTypes'
import { resolveWeatherVisual, type WeatherVisualKind } from './visualModel'

const previewCodes: Record<WeatherType, string | number> = {
  sunny: 0, rainy: 'LIGHT_RAIN', snowy: 'LIGHT_SNOW', cloudy: 2, foggy: 45,
  icy: 'SLEET_FREEZING', hail: 'HAIL', sandstorm: 'SAND',
}

function wallHour(time: string | null | undefined) {
  const match = time?.match(/(?:^|T| )(\d{2}):(\d{2})(?::|$)/)
  if (!match) return null
  const h = Number(match[1]), m = Number(match[2])
  return h < 24 && m < 60 ? h + m / 60 : null
}

export function activeWeatherVisual(
  weather: WeatherType,
  config: WeatherConfig,
  forecast: WeatherData | null,
  observation: Pick<LiveWeatherObservation, 'sunrise' | 'sunset'> | null,
  localHour: number | null,
  preview: boolean,
) {
  if (preview) {
    const visual = resolveWeatherVisual({
      source: 'canonical', code: previewCodes[weather], localHour: config.time,
      sunriseHour: 6, sunsetHour: 18, thunder: config.thunder,
      precipitation: weather === 'rainy' || weather === 'snowy' ? { unit: 'mm/h', value: Math.max(0, config.intensity * 6) } : null,
    })
    return { visual: { ...visual, thunder: config.thunder === true }, wind: config.wind * 6 }
  }
  if (!forecast) return null
  // WeatherDisplayPayload passes already-normalized codes, even when Xiaomi or Caiyun served the forecast.
  const secondary: WeatherVisualKind[] = forecast.windSpeed >= 44 ? ['wind'] : []
  const rain = forecast.rain + forecast.showers
  const visual = resolveWeatherVisual({
    source: 'canonical', code: forecast.weatherCode, isDay: forecast.isDay,
    localHour, sunriseHour: wallHour(observation?.sunrise), sunsetHour: wallHour(observation?.sunset),
    precipitation: Number.isFinite(rain) && rain > 0 ? { unit: 'mm/h', value: rain } : null,
    secondary, thunder: config.thunder,
  })
  // Provider wind bearings are directions *from* which the wind comes.
  const wind = -Math.sin(forecast.windDirection * Math.PI / 180) * Math.max(0, forecast.windSpeed) / 3.6
  return { visual, wind: Number.isFinite(wind) ? wind : 0 }
}
