'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { WeatherContext, type WeatherContextValue } from '../../../src/modules/weather/react/WeatherContext'
import { DEFAULT_CONFIG, type WeatherConfig, type WeatherTransitionConfig, type WeatherType } from '../../../src/modules/weather/react/weatherTypes'
import { DEFAULT_HOST_STATE, weatherEnvelope, type WeatherChildPayload, type WeatherHostPayload, type WeatherNav, type WeatherSearchOption } from '../../../src/modules/weather/react/weatherBridge'
import { presetableWeather, sceneForecastConfig } from '../../../src/modules/weather/react/weatherModel'
import { useSceneAudio } from '../../../src/modules/weather/react/useSceneAudio'
import WeatherScene from '../../../src/modules/weather/react/scene/WeatherScene'
import WeatherSettings from '../../../src/modules/weather/react/ui/WeatherSettings'
import { I18nProvider } from '../../../src/modules/weather/react/ui/i18n'

function hasHost() { return typeof window !== 'undefined' && window.parent !== window }
function send(payload: WeatherChildPayload) {
  if (hasHost()) window.parent.postMessage({ ...weatherEnvelope, ...payload }, window.location.origin)
}

const storageKey = 'lifeboard.weather-experience.auto-pause'
const localPaths: Record<WeatherNav, string> = { home: '/app', cities: '/weather/cities', 'long-range': '/weather/15-day' }
function navigate(target: WeatherNav) {
  if (hasHost()) send({ type: 'navigate', target })
  else window.location.assign(localPaths[target])
}

type SearchWaiter = { timer: ReturnType<typeof setTimeout>; resolve: (results: WeatherSearchOption[]) => void; reject: (error: Error) => void }

export default function WeatherExperience() {
  const pending = useRef(new Map<number, SearchWaiter>())
  const sequence = useRef(0)
  const [host, setHost] = useState(DEFAULT_HOST_STATE)
  const [mode, setMode] = useState<'manual' | 'forecast' | null>(null)
  const [preset, setPreset] = useState<WeatherType>('sunny')
  const [manual, setManualConfig] = useState<WeatherConfig>(DEFAULT_CONFIG)
  const [duration, setDuration] = useState(.5)
  const [fps, setFps] = useState(60)
  const [immersive, setImmersiveState] = useState(false)
  const [autoPause, setAutoPauseState] = useState(false)
  const [paused, setPaused] = useState(false)

  useEffect(() => {
    const now = new Date()
    setManualConfig((value) => ({ ...value, time: now.getHours() + now.getMinutes() / 60 }))
    try { setAutoPauseState(localStorage.getItem(storageKey) === 'on') } catch { /* storage disabled */ }
    function onMessage(event: MessageEvent) {
      if (!hasHost() || event.source !== window.parent || event.origin !== window.location.origin) return
      const incoming = event.data as (typeof weatherEnvelope & WeatherHostPayload) | undefined
      if (!incoming || incoming.channel !== weatherEnvelope.channel || incoming.version !== weatherEnvelope.version) return
      if (incoming.type === 'state') setHost(incoming.state)
      if (incoming.type === 'selected' && incoming.successful) setMode('forecast')
      if (incoming.type === 'search-results') {
        const waiter = pending.current.get(incoming.id)
        if (waiter) {
          pending.current.delete(incoming.id)
          clearTimeout(waiter.timer)
          waiter.resolve(incoming.results)
        }
      }
    }
    window.addEventListener('message', onMessage)
    send({ type: 'ready' })
    const requestQueue = pending.current
    return () => {
      window.removeEventListener('message', onMessage)
      for (const { timer, resolve } of requestQueue.values()) { clearTimeout(timer); resolve([]) }
      requestQueue.clear()
    }
  }, [])

  useEffect(() => {
    if (!autoPause) { setPaused(false); return }
    let timer: ReturnType<typeof setTimeout> | undefined
    const enter = () => { clearTimeout(timer); setPaused(false) }
    const leave = () => { clearTimeout(timer); timer = setTimeout(() => setPaused(true), 3000) }
    document.addEventListener('mouseenter', enter)
    document.addEventListener('mouseleave', leave)
    return () => { clearTimeout(timer); document.removeEventListener('mouseenter', enter); document.removeEventListener('mouseleave', leave) }
  }, [autoPause])

  useEffect(() => {
    const onFullscreen = () => { if (!document.fullscreenElement) setImmersiveState(false) }
    document.addEventListener('fullscreenchange', onFullscreen)
    return () => document.removeEventListener('fullscreenchange', onFullscreen)
  }, [])

  const searchLocations = useCallback((query: string) => {
    if (!hasHost() || query.trim().length < 2) return Promise.resolve([])
    return new Promise<WeatherSearchOption[]>((resolve, reject) => {
      const id = ++sequence.current
      const timer = setTimeout(() => { pending.current.delete(id); reject(new Error('City search timed out')) }, 10_000)
      pending.current.set(id, { timer, reject, resolve })
      send({ type: 'search', id, query })
    })
  }, [])

  const isAuto = mode !== null ? mode === 'forecast' : host.hasSelectedLocation
  const forecast = isAuto ? host.weatherData : null
  const weather = forecast?.type ?? preset
  const config = forecast ? sceneForecastConfig(forecast, host.localHour ?? manual.time) : manual
  const { soundEnabled, setSoundEnabled, playThunder } = useSceneAudio(weather, config, paused)
  const sunProgress = forecast?.sunProgress ?? .5
  const setTransitionConfig = (next: Partial<WeatherTransitionConfig>) => {
    if (typeof next.duration === 'number' && Number.isFinite(next.duration)) setDuration(Math.max(.5, Math.min(8, next.duration)))
  }

  const context: WeatherContextValue = {
    weather, config, isAuto, isLocating: host.isLocating, weatherData: host.weatherData,
    forecastData: host.forecastData, lastUpdated: host.lastUpdated ? new Date(host.lastUpdated) : null,
    customCoords: null, hasSelectedLocation: host.hasSelectedLocation, locationMessage: host.locationMessage,
    transition: { from: weather, to: weather, duration, active: false, progress: 1 }, setTransitionConfig,
    setWeather(next) { setMode('manual'); setPreset(next); setManualConfig(presetableWeather(next, config.time)) },
    setConfig(next) { if (isAuto) setPreset(weather); setMode('manual'); setManualConfig({ ...config, ...next }) },
    toggleAuto() { if (hasHost()) send({ type: 'locate' }); else navigate('cities') },
    followSavedLocation() { if (host.hasSelectedLocation) { setMode('forecast'); send({ type: 'refresh' }) } },
    searchLocations, chooseLocation(resultId) { send({ type: 'choose', id: ++sequence.current, resultId }) },
    openCities() { navigate('cities') }, openLongRange() { navigate('long-range') }, onBack() { navigate('home') },
    immersive, setImmersive(next) {
      setImmersiveState(next)
      const request = next ? document.documentElement.requestFullscreen?.() : document.fullscreenElement ? document.exitFullscreen?.() : undefined
      void request?.catch(() => { /* CSS immersive controls still work when fullscreen is unavailable. */ })
    },
    autoPause, setAutoPause(next) {
      setAutoPauseState(next)
      try { localStorage.setItem(storageKey, next ? 'on' : 'off') } catch { /* storage disabled */ }
    },
    soundEnabled, setSoundEnabled,
  }

  return <I18nProvider initialLanguage={host.language}>
    <WeatherContext.Provider value={context}>
      <WeatherScene weather={weather} sunProgress={sunProgress} config={config} paused={paused} duration={duration} onLightningStrike={playThunder} onFpsUpdate={setFps} />
      <main className="relative min-h-screen" data-qa="next-weather-page">
        <h1 className="sr-only">Web Weather</h1>
        <WeatherSettings />
        {!immersive && <p aria-hidden="true" className="pointer-events-none absolute top-6 right-2.5 text-right text-xs text-[var(--text-60)] font-mono">{fps} FPS</p>}
      </main>
    </WeatherContext.Provider>
  </I18nProvider>
}
