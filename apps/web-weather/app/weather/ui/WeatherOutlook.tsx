'use client'

import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import type { LiveWeatherObservation, LiveWeatherDay } from '../../../../../src/modules/weather/react/weatherModel'
import { useI18n } from '../../../../../src/modules/weather/react/ui/i18n'
import WeatherDialog from './WeatherDialog'
import './weatherOutlook.css'

type Props = { observation: LiveWeatherObservation }
const icons = { sunny: '☀', cloudy: '☁', rainy: '☂', snowy: '❄', icy: '❄', foggy: '≋', hail: '◆', sandstorm: '≋' } as const
const valid = (value: number | null | undefined): value is number => typeof value === 'number' && Number.isFinite(value)
const temp = (value: number | null, unit: '°C' | '°F', source: string) => {
  if (!valid(value)) return '—'
  const c = /f/i.test(source) ? (value - 32) * 5 / 9 : value
  return Math.round(unit === '°F' ? c * 9 / 5 + 32 : c) + '°'
}
const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value))
function dateLabel(value: string, locale: string, short = false) {
  return isDate(value) ? new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC', ...(short ? { month: 'numeric', day: 'numeric' } : { weekday: 'short', month: 'numeric', day: 'numeric' }),
  }).format(new Date(value + 'T12:00:00Z')) : value
}
function hourText(value: string) { return value.match(/[T ](\d\d:\d\d)/)?.[1] ?? value }
const bounds = (values: (number | null)[]) => {
  const all = values.filter(valid)
  return { min: all.length ? Math.min(...all) : 0, max: all.length ? Math.max(...all) : 1 }
}

export function HourlyOutlook({ observation }: Props) {
  const { locale, temperatureUnit } = useI18n()
  const zh = locale === 'zh'
  const host = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: number; x: number; left: number; started: boolean } | null>(null)
  const rows = observation.hourly.slice(0, 24)
  const { min, max } = bounds(rows.map(row => row.temperature))
  if (!rows.length) return null

  function scroll(delta: number) { host.current?.scrollBy({ left: delta, behavior: 'instant' }) }
  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return
    const step = Math.max(72, Math.round(event.currentTarget.clientWidth * .72))
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault(); scroll(event.key === 'ArrowRight' ? step : -step)
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault(); event.currentTarget.scrollLeft = event.key === 'Home' ? 0 : event.currentTarget.scrollWidth
    }
  }
  function start(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== 'mouse' || event.button !== 0) return
    drag.current = { id: event.pointerId, x: event.clientX, left: event.currentTarget.scrollLeft, started: false }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current
    if (!current || current.id !== event.pointerId) return
    const delta = event.clientX - current.x
    if (Math.abs(delta) < 4 && !current.started) return
    current.started = true
    event.currentTarget.scrollLeft = current.left - delta
  }

  return <section className="wx-glass wx-outlook" data-qa="live-weather-hourly"
    data-weather-foreground-collider="card" aria-label={zh ? '逐小时预报' : 'Hourly forecast'}>
    <header className="wx-outlook__header">
      <h2 data-weather-foreground-protect>{zh ? '24 小时预报' : '24-hour forecast'}</h2>
      <span className="wx-outlook__stepper">
        <button type="button" aria-label={zh ? '向前查看' : 'Earlier hours'} onClick={() => scroll(-216)}>‹</button>
        <button type="button" aria-label={zh ? '向后查看' : 'Later hours'} onClick={() => scroll(216)}>›</button>
      </span>
    </header>
    <div ref={host} className="lb-live-hours-track wx-outlook__track" role="region" aria-label={zh ? '逐小时天气和气温曲线' : 'Hourly weather and temperature curve'}
      tabIndex={0} onKeyDown={onKey} onPointerDown={start} onPointerMove={move}
      onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }} onLostPointerCapture={() => { drag.current = null }}>
      <div className="wx-outlook__ribbon" style={{ width: rows.length * 72 }}>
        <svg className="wx-outlook__hour-line" viewBox={`0 0 ${rows.length * 72} 44`} aria-hidden="true">
          <polyline points={rows.map((row, index) => `${index * 72 + 36},${35 - ((row.temperature - min) / Math.max(1, max - min)) * 26}`).join(' ')} />
        </svg>
        <ol className="wx-outlook__hours">
          {rows.map((row, index) => {
            const day = row.time.slice(0, 10)
            const dateEdge = index > 0 && day !== rows[index - 1]?.time.slice(0, 10)
            const now = index === 0 && day === observation.localDate && valid(observation.localHour) &&
              Math.floor(observation.localHour) === Number(hourText(row.time).slice(0, 2))
            return <li key={`${row.time}-${index}`} className={dateEdge ? 'wx-outlook__day-edge' : undefined}>
              <strong>{now ? (zh ? '现在' : 'Now') : hourText(row.time)}</strong>
              <span className="wx-outlook__date">{dateEdge ? dateLabel(day, locale, true) : ' '}</span>
              <span role="img" aria-label={row.conditionLabel} className="wx-outlook__glyph">{row.scene === 'sunny' && row.isDay === false ? '☾' : icons[row.scene]}</span>
              <b>{temp(row.temperature, temperatureUnit, observation.units.temperature)}</b>
              <span className="wx-outlook__line-space" aria-hidden="true" />
              <span>{valid(row.precipitationProbability) ? `${row.precipitationProbability}%` : '—'}</span>
              <span>{valid(row.windSpeed) ? `${row.windSpeed} ${observation.units.windSpeed}` : '—'}</span>
            </li>
          })}
        </ol>
      </div>
    </div>
  </section>
}

type LocalDay = LiveWeatherDay & {
  nightCondition?: string | null
  dayScene?: LiveWeatherDay['scene'] | null
  nightScene?: LiveWeatherDay['scene'] | null
  dayConditionLabel?: string | null
  nightConditionLabel?: string | null
  airQuality?: number | null
}

function nightGlyph(condition?: string | null) {
  if (!condition || condition === 'unknown') return null
  if (condition === 'clear') return '☾'
  if (/snow|sleet/.test(condition)) return icons.snowy
  if (/rain|drizzle|thunder/.test(condition)) return icons.rainy
  if (/haze|fog|dust/.test(condition)) return icons.foggy
  if (/cloud|overcast/.test(condition)) return icons.cloudy
  return null
}

function Curve({ rows, label }: { rows: readonly LocalDay[]; label: string }) {
  const { min, max } = bounds(rows.flatMap(row => [row.temperatureMin, row.temperatureMax]))
  const paths = (key: 'temperatureMin' | 'temperatureMax') => {
    let connected = false
    return rows.map((row, index) => {
      const value = row[key]
      if (!valid(value)) { connected = false; return '' }
      const point = `${34 + index * 68},${89 - 72 * (value - min) / Math.max(1, max - min)}`
      const command = `${connected ? 'L' : 'M'}${point}`
      connected = true
      return command
    }).join(' ')
  }
  return <svg className="wx-outlook__daily-curve" viewBox={`0 0 ${rows.length * 68} 100`} role="img" aria-label={label}>
    <path className="wx-outlook__curve-high" d={paths('temperatureMax')} />
    <path className="wx-outlook__curve-low" d={paths('temperatureMin')} />
  </svg>
}

export function DailyOutlook({ observation, onLongRange }: Props & { onLongRange(): void }) {
  const { locale, temperatureUnit } = useI18n()
  const zh = locale === 'zh'
  const [open, setOpen] = useState(false)
  const days: LocalDay[] = ((observation as LiveWeatherObservation & { extendedDaily?: LocalDay[] }).extendedDaily ?? observation.daily).slice(0, 15)
  const today = (row: LocalDay) => observation.localDate === row.date ? (zh ? '今天' : 'Today') : dateLabel(row.date, locale)
  const { min, max } = bounds(days.slice(0, 7).flatMap(row => [row.temperatureMin, row.temperatureMax]))
  const spread = Math.max(1, max - min)
  if (!days.length) return null
  return <section className="wx-glass wx-outlook" data-qa="live-weather-daily" data-weather-foreground-collider="card"
    aria-label={zh ? '未来天气趋势' : 'Daily forecast'}>
    <header className="wx-outlook__header"><h2 data-weather-foreground-protect>{zh ? '未来天气趋势' : 'Daily outlook'}</h2></header>
    <ul className="wx-outlook__daily">
      {days.slice(0, 7).map(row => <li key={row.date}>
        <strong>{today(row)}</strong>
        <span role="img" aria-label={row.conditionLabel} className="wx-outlook__glyph">{icons[row.scene]}</span>
        <span>{valid(row.precipitationProbability) ? `${row.precipitationProbability}%` : '—'}</span>
        <span>{temp(row.temperatureMin, temperatureUnit, observation.units.temperature)}</span>
        <span className="wx-outlook__range" aria-hidden="true">
          {valid(row.temperatureMin) && valid(row.temperatureMax) && <i style={{
            left: `${(row.temperatureMin - min) * 100 / spread}%`,
            width: `${Math.max(2, (row.temperatureMax - row.temperatureMin) * 100 / spread)}%`,
          }} />}
        </span>
        <b>{temp(row.temperatureMax, temperatureUnit, observation.units.temperature)}</b>
      </li>)}
    </ul>
    <div className="wx-outlook__actions">
      <button type="button" className="wx-outlook__sheet-button" data-qa="live-weather-open-15-day-sheet" onClick={() => setOpen(true)}
        data-weather-foreground-collider="button" aria-haspopup="dialog">
        <span data-weather-foreground-protect>{zh ? '15 天趋势图' : '15-day trend'}</span><span data-weather-foreground-protect aria-hidden="true">›</span>
      </button>
      <button type="button" data-qa="live-weather-long-range" data-weather-foreground-collider="button" onClick={onLongRange}>
        <span data-weather-foreground-protect>{zh ? '查看 15 天预报' : 'View 15-day forecast'}</span><span data-weather-foreground-protect aria-hidden="true">›</span>
      </button>
    </div>
    <WeatherDialog open={open} onClose={() => setOpen(false)} title={zh ? '15 天预报' : '15-day forecast'}
      eyebrow={observation.locationName} dataQa="live-weather-15-day-sheet">
      <p className="wx-outlook__legend"><span>{zh ? '最高气温' : 'High'}</span><span>{zh ? '最低气温' : 'Low'}</span></p>
      {days.length < 15 && <p>{zh ? `当前来源提供 ${days.length} 天预报` : `This source has ${days.length} forecast days available.`}</p>}
      <div className="wx-outlook__sheet-track" role="region" tabIndex={0} aria-label={zh ? '滚动查看每日预报' : 'Scroll through forecast days'}>
        <div style={{ width: days.length * 68 }}>
          <Curve rows={days} label={zh ? '每日最高与最低气温曲线' : 'Daily high and low temperature lines'} />
          <ol className="wx-outlook__sheet-days">
            {days.map(row => <li key={row.date}>
              <strong>{today(row)}</strong>
              <span role="img" aria-label={row.dayConditionLabel ?? row.conditionLabel}>{icons[row.dayScene ?? row.scene]}</span>
              {(row.nightScene || nightGlyph(row.nightCondition)) && <span role="img" aria-label={row.nightConditionLabel ??
                (zh ? '夜间天气' : 'Night conditions') + (row.nightCondition ? ' · ' + row.nightCondition : '')}>
                {row.nightScene ? row.nightScene === 'sunny' ? '☾' : icons[row.nightScene] : nightGlyph(row.nightCondition)}</span>}
              <span>{temp(row.temperatureMax, temperatureUnit, observation.units.temperature)}</span>
              <span>{temp(row.temperatureMin, temperatureUnit, observation.units.temperature)}</span>
              {valid(row.windSpeed) && <span>{row.windSpeed} {observation.units.windSpeed}</span>}
              {valid(row.airQuality) && <span>AQI {row.airQuality}</span>}
            </li>)}
          </ol>
        </div>
      </div>
    </WeatherDialog>
  </section>
}
