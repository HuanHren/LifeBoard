'use client'

import { createContext, useContext } from 'react'
import type { WeatherSearchOption } from './weatherBridge'
import type { ForecastData, WeatherConfig, WeatherData, WeatherTransitionConfig, WeatherTransitionState, WeatherType } from './weatherTypes'

export interface WeatherContextValue {
  weather: WeatherType
  setWeather: (value: WeatherType) => void
  config: WeatherConfig
  setConfig: (value: Partial<WeatherConfig>) => void
  transition: WeatherTransitionState
  setTransitionConfig: (value: Partial<WeatherTransitionConfig>) => void
  weatherData: WeatherData | null
  forecastData: ForecastData | null
  isAuto: boolean
  isLocating: boolean
  toggleAuto: () => void
  followSavedLocation: () => void
  hasSelectedLocation: boolean
  locationMessage: string | null
  lastUpdated: Date | null
  customCoords: { lat: number; lon: number } | null
  searchLocations: (query: string) => Promise<WeatherSearchOption[]>
  chooseLocation: (id: string) => void
  openCities: () => void
  openLongRange: () => void
  onBack: () => void
  immersive: boolean
  setImmersive: (value: boolean) => void
  autoPause: boolean
  setAutoPause: (value: boolean) => void
  soundEnabled: boolean
  setSoundEnabled: (value: boolean) => void
}

export const WeatherContext = createContext<WeatherContextValue | null>(null)
export function useWeather() {
  const weather = useContext(WeatherContext)
  if (!weather) throw new Error('Weather controls require a weather context')
  return weather
}
