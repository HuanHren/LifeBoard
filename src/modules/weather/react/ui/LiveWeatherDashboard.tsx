'use client'

import { useLayoutEffect, useRef, type Ref } from 'react'
import { ChevronDown, Cloud, CloudFog, CloudHail, CloudRain, FlaskConical, Home, LocateFixed, MapPin, Moon, MoreHorizontal, RefreshCw, Snowflake, Sun, Wind } from 'lucide-react'
import type { LiveWeatherObservation } from '../weatherModel'
import type { WeatherType } from '../weatherTypes'
import { convertTemp, useI18n } from './i18n'
import LiveWeatherDetails from './LiveWeatherDetails'
import './liveWeatherDashboard.css'

export interface LiveWeatherDashboardProps {
  observation: LiveWeatherObservation | null
  status: 'empty' | 'loading' | 'ready' | 'error'
  refreshing: boolean
  stale: boolean
  airQuality: { value: number; category: string } | null
  updatedAt: string | null
  locationLabel: string
  message: string | null
  preview: boolean
  onPreview: () => void
  onBackToForecast: () => void
  onChooseCity: () => void
  onLocate: () => void
  onRefresh: () => void
  onHome: () => void
  onLongRange: () => void
  foregroundCanvas?: Ref<HTMLCanvasElement>
}

const weatherIcons = {
  sunny: Sun, rainy: CloudRain, snowy: Snowflake, cloudy: Cloud, foggy: CloudFog,
  icy: Snowflake, hail: CloudHail, sandstorm: Wind,
} satisfies Record<WeatherType, typeof Sun>

export default function LiveWeatherDashboard({
  observation, status, refreshing, stale, airQuality, updatedAt, locationLabel, message, preview,
  onPreview, onBackToForecast, onChooseCity, onLocate, onRefresh, onHome, onLongRange, foregroundCanvas,
}: LiveWeatherDashboardProps) {
  const { t, locale, temperatureUnit } = useI18n()
  const more = useRef<HTMLDetailsElement>(null)
  const moreTrigger = useRef<HTMLElement>(null)
  const previewOrigin = useRef<HTMLElement | null>(null)

  useLayoutEffect(() => {
    if (preview || !previewOrigin.current) return
    const origin = previewOrigin.current
    previewOrigin.current = null
    if (origin.isConnected) origin.focus({ preventScroll: true })
  }, [preview])

  function startPreview(origin: HTMLElement | null) {
    previewOrigin.current = origin
    onPreview()
  }
  const location = observation?.locationName || locationLabel
  const updating = refreshing || status === 'loading'
  const validAir = airQuality && Number.isFinite(airQuality.value) && airQuality.value >= 0
  const timestamp = updatedAt ?? observation?.observedAt ?? null
  const currentTime = timestamp ? new Date(timestamp) : null
  const formattedUpdated = currentTime && Number.isFinite(currentTime.getTime())
    ? new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US', { hour: 'numeric', minute: '2-digit' }).format(currentTime)
    : null

  function convert(value: number | null | undefined) {
    if (value === null || value === undefined || !Number.isFinite(value)) return null
    const source = observation?.units.temperature ?? '°C'
    const celsius = /f/i.test(source) ? ((value - 32) * 5) / 9 : value
    return Math.round(convertTemp(celsius, temperatureUnit))
  }

  function menuAction(action: () => void) {
    if (more.current) more.current.open = false
    moreTrigger.current?.focus({ preventScroll: true })
    action()
  }

  const current = convert(observation?.temperature)
  const high = convert(observation?.temperatureMax)
  const low = convert(observation?.temperatureMin)
  const feels = convert(observation?.apparentTemperature)
  const WeatherIcon = observation?.scene === 'sunny' && !observation.isDay
    ? Moon : weatherIcons[observation?.scene ?? 'cloudy']
  const noObservationTitle = status === 'loading' ? t('liveLoading')
    : status === 'error' ? t('liveUnavailable') : t('liveChooseCityTitle')

  return (
    <div className="live-weather" data-qa="live-weather-root" data-status={status} data-preview={preview || undefined}>
      <canvas
        ref={foregroundCanvas}
        className="live-weather__foreground"
        aria-hidden="true"
        data-qa="mobile-weather-foreground"
      />
      <header className="live-weather__header" data-weather-foreground-protect="">
        <div className="live-weather__header-inner">
          <h1 className="live-weather__place" data-qa="live-weather-location">
            <button type="button" onClick={onChooseCity} data-qa="live-weather-location-picker"
              className="live-weather__place-button" title={t('manageCities')}
              aria-label={`${location || t('liveTitle')} · ${t('manageCities')}`}>
              <MapPin size={17} aria-hidden="true" />
              <span>{location || t('liveTitle')}</span>
              <ChevronDown size={14} aria-hidden="true" />
            </button>
          </h1>
          <div className="live-weather__tools" aria-label={t('liveActions')}>
            <button type="button" className="live-weather__icon-button" data-qa="live-weather-locate"
              onClick={onLocate} title={t('locateMe')} aria-label={t('locateMe')}>
              <LocateFixed size={18} aria-hidden="true" />
            </button>
            <button type="button" className="live-weather__icon-button" data-qa="live-weather-refresh"
              onClick={onRefresh} title={t('liveRefresh')} aria-label={t('liveRefresh')} disabled={!location || updating}>
              <RefreshCw size={17} aria-hidden="true" />
            </button>
            <details className="live-weather__more" ref={more} onBlur={event => {
              if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) {
                event.currentTarget.open = false
              }
            }} onKeyDown={event => {
              if (event.key === 'Escape' && more.current?.open) {
                event.stopPropagation()
                more.current.open = false
                moreTrigger.current?.focus({ preventScroll: true })
              }
            }}>
              <summary ref={moreTrigger} className="live-weather__icon-button" title={t('liveMore')} aria-label={t('liveMore')}>
                <MoreHorizontal size={20} aria-hidden="true" />
              </summary>
              <div className="live-weather__popover">
                <button type="button" onClick={() => menuAction(onChooseCity)}><MapPin size={16} aria-hidden="true" />{t('manageCities')}</button>
                <button type="button" onClick={() => menuAction(preview ? onBackToForecast : () => startPreview(moreTrigger.current))} data-qa="live-weather-preview-menu">
                  <FlaskConical size={16} aria-hidden="true" />{t(preview ? 'liveExitPreview' : 'livePreview')}
                </button>
                <button type="button" onClick={() => menuAction(onHome)}><Home size={16} aria-hidden="true" />{t('backToLifeBoard')}</button>
              </div>
            </details>
          </div>
        </div>
      </header>

      <div className="live-weather__layout">
        <section className="live-weather__hero" data-qa="live-weather-hero" aria-label={t('liveCurrent')}>
          {preview && (
            <div className="live-weather__preview-badge" data-weather-foreground-protect="" role="status" data-qa="live-weather-preview-marker">
              <FlaskConical size={15} aria-hidden="true" />
              <span>{t('livePreviewActive')}</span>
              <button type="button" data-qa="live-weather-back-to-forecast" onClick={onBackToForecast}>{t('liveExitPreview')}</button>
            </div>
          )}
          {observation && current !== null ? (
            <>
              <p className="live-weather__eyebrow" data-weather-foreground-protect="">{t('liveCurrent')}</p>
              <p className="live-weather__temperature" data-weather-foreground-protect="" data-qa="live-weather-temperature">
                <span aria-hidden="true">{current}<sup>°</sup></span>
                <span className="sr-only">{current} {temperatureUnit}</span>
              </p>
              <div className="live-weather__summary" data-weather-foreground-protect="">
                <div className="live-weather__condition">
                  <WeatherIcon size={19} aria-hidden="true" />
                  <p data-qa="live-weather-condition">{observation.conditionLabel}</p>
                </div>
                <p className="live-weather__range" data-qa="live-weather-range">
                  {high !== null && <span>{t('liveHigh')} {high}°</span>}
                  {low !== null && <span>{t('liveLow')} {low}°</span>}
                  {feels !== null && <span>{t('feelsLike')} {feels}°</span>}
                </p>
              </div>
              {validAir && (
                <p className="live-weather__air" data-weather-foreground-protect="" data-qa="live-weather-aqi">
                  <span aria-hidden="true" />
                  {t('liveAirQuality')} {Math.round(airQuality.value)}{airQuality.category ? ` · ${airQuality.category}` : ''}
                </p>
              )}
              <div className="live-weather__timestamps" data-weather-foreground-protect="">
                {(formattedUpdated || stale || updating) && (
                  <p>
                    {formattedUpdated && <>{t(updatedAt ? 'lastUpdated' : 'liveObserved')} <time dateTime={timestamp ?? undefined}>{formattedUpdated}</time></>}
                    {stale && <span>{t('liveStale')}</span>}
                    {updating && <span role="status">{t('liveLoading')}</span>}
                  </p>
                )}
                {message && <p role="status" className="live-weather__message">{message}</p>}
              </div>
            </>
          ) : (
            <div className="live-weather__status" data-weather-foreground-protect="" data-qa="live-weather-status" role={status === 'error' ? 'alert' : 'status'}>
              <h2>{noObservationTitle}</h2>
              <p>{message || t(status === 'empty' ? 'liveChooseCityHelp' : status === 'error' ? 'liveUnavailableHelp' : 'liveLoadingHelp')}</p>
              {status !== 'loading' && (
                <div className="live-weather__status-actions">
                  <button type="button" onClick={onChooseCity}>{t('manageCities')}</button>
                  {status === 'error' && location
                    ? <button type="button" onClick={onRefresh} disabled={updating}>{t('liveRefresh')}</button>
                    : <button type="button" onClick={onLocate}>{t('locateMe')}</button>}
                </div>
              )}
            </div>
          )}
        </section>
        {observation && <div className="live-weather__forecast"><LiveWeatherDetails observation={observation} onLongRange={onLongRange} /></div>}
      </div>

      <footer className="live-weather__footer">
        <button type="button" onClick={preview ? onBackToForecast : event => startPreview(event.currentTarget)} data-qa="live-weather-preview" data-weather-foreground-protect="">
          <FlaskConical size={15} aria-hidden="true" />{t(preview ? 'liveExitPreview' : 'livePreview')}
        </button>
      </footer>
    </div>
  )
}
