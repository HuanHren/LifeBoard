'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { WeatherContext, type WeatherContextValue } from '../../../src/modules/weather/react/WeatherContext'
import { DEFAULT_CONFIG, type WeatherConfig, type WeatherTransitionConfig, type WeatherType } from '../../../src/modules/weather/react/weatherTypes'
import { DEFAULT_HOST_STATE, weatherEnvelope, type WeatherChildPayload, type WeatherHostPayload, type WeatherNav, type WeatherSearchOption } from '../../../src/modules/weather/react/weatherBridge'
import { activeWeatherVisual } from './weather/pageWeatherVisual'
import { presetableWeather, sceneForecastConfig } from '../../../src/modules/weather/react/weatherModel'
import { useGestureWeatherAudio } from './weather/scene/useGestureWeatherAudio'
import WeatherStage from './weather/scene/WeatherStage'
import WeatherSettings from '../../../src/modules/weather/react/ui/WeatherSettings'
import WeatherDashboard from './weather/ui/WeatherDashboard'
import { HourlyOutlook, DailyOutlook } from './weather/ui/WeatherOutlook'
import { WeatherAlerts, WeatherMetrics, WeatherAdvice } from './weather/ui/WeatherInsights'
import WeatherTrend from './weather/ui/WeatherTrend'
import { I18nProvider, useI18n } from '../../../src/modules/weather/react/ui/i18n'
import './weather/sceneTokens.css'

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

function PreviewControls({ onExit }: { onExit: () => void }) {
  const { t } = useI18n()
  return <aside className="lb-preview-controls" aria-label={t('livePreview')} data-qa="live-weather-preview-controls">
    <WeatherSettings startExpanded />
    <button type="button" className="lb-preview-close" data-qa="live-weather-close-preview" onClick={onExit}>{t('liveExitPreview')}</button>
  </aside>
}

type SearchWaiter = { timer: ReturnType<typeof setTimeout>; resolve: (results: WeatherSearchOption[]) => void; reject: (error: Error) => void }

export default function WeatherExperience() {
  const pending = useRef(new Map<number, SearchWaiter>())
  const sequence = useRef(0)
  const foregroundCanvas = useRef<HTMLCanvasElement>(null)
  const [host, setHost] = useState(DEFAULT_HOST_STATE)
  const [mode, setMode] = useState<'manual' | 'forecast'>('forecast')
  const [preset, setPreset] = useState<WeatherType>('sunny')
  const [manual, setManualConfig] = useState<WeatherConfig>(DEFAULT_CONFIG)
  const [duration, setDuration] = useState(.5)
  const [immersive, setImmersiveState] = useState(false)
  const [autoPause, setAutoPauseState] = useState(false)
  const [paused, setPaused] = useState(false)
  const [reduceMotion, setReduceMotion] = useState(false)

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => setReduceMotion(media.matches)
    sync()
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [])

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

  useEffect(() => { document.documentElement.lang = host.language === 'zh' ? 'zh-CN' : 'en' }, [host.language])

  const preview = mode === 'manual'
  const live = host.weatherData
  const isAuto = !preview && host.hasSelectedLocation
  const forecast = preview ? null : live
  const weather = preview ? preset : forecast?.type ?? 'cloudy'
  const liveConfig = live ? sceneForecastConfig(live, host.localHour ?? 12) : null
  const config = preview ? manual : liveConfig ?? DEFAULT_CONFIG
  const active = activeWeatherVisual(weather, config, forecast, host.observation, host.localHour, preview)
  const { soundEnabled, setSoundEnabled, playThunder } = useGestureWeatherAudio(active?.visual ?? null, paused || reduceMotion, active?.wind ?? 0)
  function onPreview() {
    setPreset(live?.type ?? 'sunny')
    if (liveConfig) setManualConfig(liveConfig)
    setMode('manual')
  }
  function onBackToForecast() {
    if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => {})
    setImmersiveState(false)
    setMode('forecast')
  }
  function useCurrentLocation() { if (hasHost()) send({ type: 'locate' }); else navigate('cities') }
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
    toggleAuto: useCurrentLocation,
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
      <div className="wx-experience" data-wx-scene={active?.visual.scene ?? 'night-cloudy'}>
      {active
        ? <WeatherStage weather={weather} config={config} visual={active.visual} wind={active.wind} paused={paused} foregroundCanvas={foregroundCanvas} onLightningStrike={playThunder} />
        : <div className="lb-weather-neutral-sky" aria-hidden="true" data-qa="live-weather-neutral-scene" />}
      <main className="relative min-h-screen" data-qa="next-weather-page"
        data-weather-mode={preview ? 'preview' : 'live'} data-weather-status={host.status}>
        <WeatherDashboard foregroundCanvas={foregroundCanvas} observation={host.observation} status={host.status} refreshing={host.refreshing}
          stale={host.stale} airQuality={host.airQuality} updatedAt={host.lastUpdated}
          locationLabel={host.locationLabel} message={host.locationMessage} preview={preview}
          onPreview={onPreview} onBackToForecast={onBackToForecast} onChooseCity={() => navigate('cities')}
          onLocate={useCurrentLocation} onRefresh={() => send({ type: 'refresh' })}
          onHome={() => navigate('home')} onLongRange={() => navigate('long-range')}
          soundEnabled={soundEnabled} onToggleSound={() => setSoundEnabled(!soundEnabled)}>
          {host.observation && <div className="grid min-w-0 gap-4">
            <WeatherAlerts observation={host.observation} />
            <DailyOutlook observation={host.observation} onLongRange={() => navigate('long-range')} />
            <HourlyOutlook observation={host.observation} />
            <WeatherTrend observation={host.observation} />
            <WeatherMetrics observation={host.observation} />
            <WeatherAdvice observation={host.observation} />
          </div>}
        </WeatherDashboard>
        {preview && <PreviewControls onExit={onBackToForecast} />}
      </main>
      </div>
    </WeatherContext.Provider>
  </I18nProvider>
}
