import type { WeatherSnapshot } from '../types/weather'
import { DEFAULT_CONFIG, type ForecastData, type WeatherConfig, type WeatherData, type WeatherType } from './weatherTypes'

// Weather presets and parameter envelopes adapted from greywen/web-weather 69ec744f (README MIT).
const clamp = (value: number, minimum: number, maximum: number) => Math.min(maximum, Math.max(minimum, value))
export function presetableWeather(weather: WeatherType, time: number): WeatherConfig {
  return {
    ...DEFAULT_CONFIG, time,
    ...(weather === 'hail' ? { particleCount: 5, cloudCover: .8, hailCount: 30, speed: 2 } : {}),
    ...(weather === 'sandstorm' ? { sandDensity: .6, speed: 1 } : {}),
  }
}

export function forecastWeatherType(code: number, visibility: number, windSpeed: number, precipitation: number): WeatherType {
  if ([96, 99].includes(code)) return 'hail'
  if ([51, 53, 55, 61, 63, 65, 80, 81, 82, 95].includes(code)) return 'rainy'
  if ([56, 57, 66, 67, 71, 73, 75, 77, 85, 86].includes(code)) return 'snowy'
  if ([45, 48].includes(code)) return 'foggy'
  if (visibility < 2000 && windSpeed > 40 && precipitation < 1) return 'sandstorm'
  return [2, 3].includes(code) ? 'cloudy' : 'sunny'
}

function localMinutes(value: string | null): number | null {
  const match = value?.match(/(?:^|[T ])(\d{2}):(\d{2})/)
  if (!match) return null
  const hour = Number(match[1]); const minute = Number(match[2])
  return hour < 24 && minute < 60 ? hour * 60 + minute : null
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
    wind: (data.windDirection >= 90 && data.windDirection <= 270 ? 1 : -1) * clamp(windSpeed / 25, 0, 2),
    fogDensity: clamp(1 - visibility / 10000, 0, 1),
    thunder: [95, 96, 99].includes(data.weatherCode) || windGusts > 60,
  }
  if (type === 'sunny') return { ...config, intensity: clamp(1 - cloudCover * .5, .5, 3) }
  if (type === 'rainy') return { ...config, particleCount: clamp(Math.round(rain * 60), 50, 600), speed: clamp(1 + rain * .3, 1, 4), intensity: clamp(rain / 10, .1, 1) }
  if (type === 'snowy') return { ...config, particleCount: clamp(Math.round(data.snowfall * 100), 30, 400), speed: clamp(.5 + data.snowfall * .1, .3, 2), intensity: clamp(data.snowfall / 5, .1, 1) }
  if (type === 'hail') return { ...config, particleCount: clamp(Math.round(rain * 30), 5, 30), speed: clamp(1.5 + windGusts * .02, 1.5, 4), intensity: clamp(precipitation / 8, .3, 1), hailCount: clamp(Math.round(precipitation * 15), 10, 150) }
  if (type === 'sandstorm') return { ...config, particleCount: clamp(Math.round(windSpeed * 4), 80, 350), speed: clamp(windSpeed / 20, 1, 3), intensity: clamp(windSpeed / 50, .3, 1), sandDensity: clamp(1 - visibility / 5000, .2, 1) }
  return config
}

/** Only forecast display data cross the frame; no saved provider credentials, raw position or location identity. */
export function weatherDisplayPayload(snapshot: WeatherSnapshot, locationName: string) {
  const current = snapshot.current
  const direction = current.windDirection ?? 0
  const visibility = current.visibility ?? 10000
  const windSpeed = current.windSpeed ?? 0
  const precipitation = current.precipitation ?? 0
  const code = current.effectConditionCode ?? current.condition.code
  const type = forecastWeatherType(code, visibility, windSpeed, precipitation)
  const day = snapshot.daily.find((d) => current.time.startsWith(d.date)) ?? snapshot.daily[0]
  const localHour = (localMinutes(current.time) ?? 12 * 60) / 60
  const isDay = current.isDay ?? (localHour >= 6 && localHour < 18)
  const weatherData: WeatherData = {
    type, locationName, isDay, sunProgress: sceneSunProgress(current.time, day?.sunrise ?? null, day?.sunset ?? null, isDay),
    temperature: current.temperature, apparentTemperature: current.apparentTemperature ?? current.temperature,
    rain: current.rain ?? 0, showers: current.showers ?? 0, snowfall: current.snowfall ?? 0,
    precipitation, cloudCover: current.cloudCover ?? 0, windSpeed, windDirection: direction, windGusts: current.windGusts ?? 0,
    humidity: current.relativeHumidity ?? 0, visibility, weatherCode: code,
  }
  const hourIndex = snapshot.hourly.findIndex((entry) => entry.time >= current.time)
  const start = Math.max(0, hourIndex - 1)
  const forecastData: ForecastData = {
    hourly: snapshot.hourly.slice(start, start + 25).map((hour) => ({
      time: hour.time, temperature: hour.temperature, weatherCode: hour.condition.code,
      precipitation: hour.precipitation ?? 0, windSpeed: hour.windSpeed ?? 0, cloudCover: 0, humidity: 0,
      type: forecastWeatherType(hour.condition.code, 10000, hour.windSpeed ?? 0, hour.precipitation ?? 0),
    })),
    daily: snapshot.daily.slice(0, 7).map((day) => ({
      date: day.date, temperatureMin: day.temperatureMin, temperatureMax: day.temperatureMax, weatherCode: day.condition.code,
      precipitationSum: day.precipitationSum ?? 0, windSpeedMax: day.windSpeedMax ?? 0,
      type: forecastWeatherType(day.condition.code, 10000, day.windSpeedMax ?? 0, day.precipitationSum ?? 0),
    })),
  }
  return { weatherData, forecastData, localHour }
}
