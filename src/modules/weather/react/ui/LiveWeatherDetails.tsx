'use client'

import { useId } from 'react'
import {
  ChevronRight, Cloud, CloudFog, CloudHail, CloudLightning, CloudRain, CloudSnow, CloudSun,
  Droplets, Eye, Gauge, Moon, Sun, Sunrise, Sunset, Thermometer, TriangleAlert, Umbrella, Wind,
} from 'lucide-react'
import type { LiveWeatherDay, LiveWeatherObservation } from '../weatherModel'
import { WEATHER_CONDITION_CODES } from '../../constants/weatherConditionCodes'
import { useI18n } from './i18n'
import './liveWeatherDetails.css'

const words = {
  en: {
    forecast: '3-day forecast', extended: '15-day forecast', hourly: 'Hourly forecast', chart: 'Temperature, conditions and wind by hour',
    now: 'Now', today: 'Today', tomorrow: 'Tomorrow', nowcast: 'Short-term precipitation', noData: 'Unavailable',
    readings: 'Current details', humidity: 'Humidity', uv: 'UV index', feels: 'Feels like', wind: 'Wind',
    humidityUnit: '%', sunrise: 'Sunrise', sunset: 'Sunset', pressure: 'Pressure', visibility: 'Visibility',
    advice: 'Weather advice', alert: 'Weather alert', high: 'High', low: 'Low', scroll: 'Scroll for more hours',
    clear: 'Clear', partly: 'Partly cloudy', overcast: 'Overcast', fog: 'Fog', rain: 'Rain', snow: 'Snow',
    storm: 'Thunderstorm', hail: 'Hail', freezing: 'Freezing precipitation', dust: 'Dust', unknown: 'Unknown conditions',
  },
  zh: {
    forecast: '未来 3 天', extended: '15 天天气预报', hourly: '24 小时天气', chart: '逐小时温度、天气与风速',
    now: '现在', today: '今天', tomorrow: '明天', nowcast: '短时降水', noData: '暂无数据',
    readings: '当前天气详情', humidity: '相对湿度', uv: '紫外线指数', feels: '体感温度', wind: '风速',
    humidityUnit: '%', sunrise: '日出', sunset: '日落', pressure: '气压', visibility: '能见度',
    advice: '生活建议', alert: '天气预警', high: '最高', low: '最低', scroll: '横向滑动查看后续时段',
    clear: '晴', partly: '多云', overcast: '阴', fog: '雾', rain: '雨', snow: '雪',
    storm: '雷暴', hail: '冰雹', freezing: '冻雨', dust: '沙尘', unknown: '暂无天气状况',
  },
} as const

type Labels = typeof words.en | typeof words.zh
type Locale = 'en' | 'zh'
type TemperatureUnit = '°C' | '°F'
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const clamp = (value: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, value))
const asTemperature = (v: number, from: string, to: TemperatureUnit) =>
  /°?F$/i.test(from.trim()) === (to === '°F') ? v : to === '°F' ? v * 9 / 5 + 32 : (v - 32) * 5 / 9
const number = (v: number, locale: Locale) =>
  new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(v)
const withUnit = (v: number | null | undefined, unit: string, locale: Locale) =>
  finite(v) ? number(v, locale) + (unit ? (unit === '%' ? '' : ' ') + unit : '') : '—'
const wallTime = (value: string | null | undefined) => value?.match(/(?:^|[T ])(\d{2}:\d{2})/)?.[1] ?? '—'
const hourMinutes = (value: string | null | undefined) => {
  const hm = wallTime(value)
  if (hm === '—') return null
  const h = Number(hm.slice(0, 2))
  const m = Number(hm.slice(3))
  return h < 24 && m < 60 ? h * 60 + m : null
}

function condition(code: number, label: string, labels: Labels, isDay = true, scene?: string) {
  if (code === WEATHER_CONDITION_CODES.sandDust || scene === 'sandstorm') return { Icon: Wind, label: labels.dust }
  if (code === 0) return { Icon: isDay ? Sun : Moon, label: labels.clear }
  if ([1, 2].includes(code)) return { Icon: CloudSun, label: labels.partly }
  if (code === 3 || code === WEATHER_CONDITION_CODES.cloudy) return { Icon: Cloud, label: labels.overcast }
  if ([45, 48, WEATHER_CONDITION_CODES.haze].includes(code)) return { Icon: CloudFog, label: labels.fog }
  if ([96, 99].includes(code)) return { Icon: CloudHail, label: labels.hail }
  if (code === 95) return { Icon: CloudLightning, label: labels.storm }
  if ([56, 57, 66, 67].includes(code)) return { Icon: CloudRain, label: labels.freezing }
  if ([71, 73, 75, 77, 85, 86].includes(code)) return { Icon: CloudSnow, label: labels.snow }
  if ([51, 53, 55, 61, 63, 65, 80, 81, 82].includes(code)) return { Icon: CloudRain, label: labels.rain }
  return { Icon: Cloud, label: label || labels.unknown }
}

function dayLabel(date: string, localDate: string | null, locale: Locale, labels: Labels) {
  if (date === localDate) return labels.today
  const stamp = Date.parse(date + 'T00:00:00Z')
  if (!Number.isFinite(stamp)) return date
  const base = localDate ? Date.parse(localDate + 'T00:00:00Z') : Number.NaN
  if (stamp - base === 86400000) return labels.tomorrow
  return new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(stamp)
}

function Readout({
  icon: Icon, label, value, meta,
}: { icon: typeof Sun; label: string; value: string; meta?: string }) {
  return <div className="lb-live-detail-card lb-live-readout" data-weather-foreground-collider="card">
    <dt data-weather-foreground-protect=""><Icon aria-hidden="true" size={16} />{label}</dt>
    <dd data-weather-foreground-protect="">{value}{meta && <small>{meta}</small>}</dd>
  </div>
}

function Solar({
  observation, labels,
}: { observation: LiveWeatherObservation; labels: Labels }) {
  const { sunrise, sunset, observedAt, isDay } = observation
  if (!sunrise && !sunset) return null
  const rise = hourMinutes(sunrise)
  const set = hourMinutes(sunset)
  const now = hourMinutes(observedAt)
  const p = isDay && rise !== null && set !== null && now !== null && set > rise && now >= rise && now <= set
    ? (now - rise) / (set - rise) : null
  return <article className="lb-live-detail-card lb-live-solar" data-weather-foreground-collider="card">
    <div className="lb-live-solar-times" data-weather-foreground-protect="">
      <div><span><Sunrise aria-hidden="true" size={15} />{labels.sunrise}</span><strong>{wallTime(sunrise)}</strong></div>
      <div><span><Sunset aria-hidden="true" size={15} />{labels.sunset}</span><strong>{wallTime(sunset)}</strong></div>
    </div>
    <svg viewBox="0 0 228 54" preserveAspectRatio="none" aria-hidden="true" data-weather-foreground-protect="">
      <path d="M5 48H223" stroke="currentColor" strokeOpacity=".24" />
      <path d="M5 48Q114 -32 223 48" fill="none" stroke="currentColor" strokeDasharray="3 4" />
      {p !== null && <circle cx={5 + 218 * p} cy={48 - 160 * p * (1 - p)} r="4" fill="currentColor" />}
    </svg>
  </article>
}

function Hourly({
  observation, labels, locale, unit,
}: { observation: LiveWeatherObservation; labels: Labels; locale: Locale; unit: TemperatureUnit }) {
  const gradientId = useId()
  const fromHour = observation.observedAt?.slice(0, 13)
  const data = observation.hourly.filter((item) => finite(item.temperature)
    && (!fromHour || item.time.slice(0, 13) >= fromHour)).slice(0, 24)
  if (data.length === 0) return null
  const temps = data.map((item) => item.temperature)
  const high = Math.max(...temps)
  const low = Math.min(...temps)
  const column = 65
  const width = data.length * column
  const x = (i: number) => (i + .5) * column
  const y = (temp: number) => high === low ? 38 : 55 - ((temp - low) / (high - low)) * 34
  const points = data.map((item, i) => x(i) + ',' + y(item.temperature)).join(' ')
  const area = x(0) + ',69 ' + points + ' ' + x(data.length - 1) + ',69'
  function scroll(target: HTMLButtonElement, sign: number) {
    const track = target.closest('.lb-live-hourly')?.querySelector<HTMLElement>('.lb-live-hours-track')
    if (!track) return
    track.scrollBy({ left: sign * Math.max(65 * 3, track.clientWidth - 65), behavior: 'auto' })
  }
  return <section className="lb-live-detail-card lb-live-hourly" aria-label={labels.hourly} data-qa="live-weather-hourly" data-weather-foreground-collider="card">
    <header className="lb-live-detail-heading">
      <h2 data-weather-foreground-protect="">{labels.hourly}</h2>
      {data.length > 3 && <div className="lb-live-chart-controls" data-weather-foreground-protect="">
        <button type="button" aria-label={locale === 'zh' ? '向前查看' : 'Earlier hours'} onClick={(event) => scroll(event.currentTarget, -1)}><ChevronRight className="lb-live-prev" size={17} aria-hidden="true" /></button>
        <button type="button" aria-label={locale === 'zh' ? '向后查看' : 'Later hours'} onClick={(event) => scroll(event.currentTarget, 1)}><ChevronRight size={17} aria-hidden="true" /></button>
      </div>}
    </header>
    <div className="lb-live-hours-track" data-weather-foreground-protect="" role="region" aria-label={labels.chart} tabIndex={0}>
      <div className="lb-live-hour-chart" style={{ minWidth: width }}>
        <svg className="lb-live-temp-line" viewBox={'0 0 ' + width + ' 72'} preserveAspectRatio="none" aria-hidden="true">
          <defs><linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1"><stop stopColor="currentColor" stopOpacity=".23" /><stop offset="1" stopColor="currentColor" stopOpacity="0" /></linearGradient></defs>
          <line x1="0" x2={width} y1="58" y2="58" stroke="currentColor" strokeOpacity=".2" strokeDasharray="3 5" />
          {data.length > 1 && <><polygon points={area} fill={'url(#' + gradientId + ')'} /><polyline points={points} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></>}
          {data.map((item, i) => <circle key={item.time + i} cx={x(i)} cy={y(item.temperature)} r="2.6" fill="currentColor" />)}
        </svg>
        <ul className="lb-live-hour-list" style={{ gridTemplateColumns: 'repeat(' + data.length + ', minmax(' + column + 'px, 1fr))' }}>
          {data.map((item, i) => {
            const { Icon, label } = condition(item.conditionCode, item.conditionLabel, labels, item.isDay ?? true, item.scene)
            const temp = Math.round(asTemperature(item.temperature, observation.units.temperature, unit))
            const wind = withUnit(item.windSpeed, observation.units.windSpeed, locale)
            const isCurrent = Boolean(fromHour && i === 0 && item.time.slice(0, 13) === fromHour)
            return <li key={item.time + i}>
              <time dateTime={item.time}>{isCurrent ? labels.now : wallTime(item.time)}</time>
              <span title={temp + unit}>{temp}°</span>
              <span className="lb-live-hour-icon" title={label}><Icon size={18} aria-hidden="true" /><span className="lb-live-sr">{label}</span></span>
              <small title={labels.wind + ' ' + wind}><Wind size={12} aria-hidden="true" /><span>{wind}</span></small>
            </li>
          })}
        </ul>
      </div>
    </div>
    {data.length > 3 && <small className="lb-live-scroll-hint" data-weather-foreground-protect="">{labels.scroll}</small>}
  </section>
}

function Daily({
  observation, labels, locale, unit, onLongRange,
}: { observation: LiveWeatherObservation; labels: Labels; locale: Locale; unit: TemperatureUnit; onLongRange: () => void }) {
  const items = observation.daily.filter((item): item is LiveWeatherDay & { temperatureMin: number; temperatureMax: number } =>
    finite(item.temperatureMin) && finite(item.temperatureMax)).slice(0, 3)
  if (items.length === 0) return null
  const floor = Math.min(...items.map((item) => Math.min(item.temperatureMin, item.temperatureMax)))
  const ceiling = Math.max(...items.map((item) => Math.max(item.temperatureMin, item.temperatureMax)))
  const span = ceiling - floor
  return <section className="lb-live-detail-card lb-live-daily" aria-label={labels.forecast} data-qa="live-weather-daily" data-weather-foreground-collider="card">
    <header className="lb-live-detail-heading"><h2 data-weather-foreground-protect="">{labels.forecast}</h2><span data-weather-foreground-protect="">{unit}</span></header>
    <ul>
      {items.map((item, i) => {
        const { Icon, label } = condition(item.conditionCode, item.conditionLabel, labels, true, item.scene)
        const localLow = Math.min(item.temperatureMin, item.temperatureMax)
        const localHigh = Math.max(item.temperatureMin, item.temperatureMax)
        const lo = Math.round(asTemperature(localLow, observation.units.temperature, unit))
        const hi = Math.round(asTemperature(localHigh, observation.units.temperature, unit))
        const start = span > 0 ? clamp((localLow - floor) / span * 100, 0, 100) : 50
        const end = span > 0 ? clamp((localHigh - floor) / span * 100, 0, 100) : 50
        return <li key={item.date + i}>
          <time data-weather-foreground-protect="" dateTime={item.date}>{dayLabel(item.date, observation.localDate, locale, labels)}</time>
          <span className="lb-live-daily-condition" data-weather-foreground-protect=""><Icon size={18} aria-hidden="true" /><span>{label}</span></span>
          <span className="lb-live-low" data-weather-foreground-protect="" aria-label={labels.low + ' ' + lo + unit}>{lo}°</span>
          <span className="lb-live-temp-bar" data-weather-foreground-protect="" aria-hidden="true"><i style={{ left: start + '%', width: (end - start) + '%' }} /></span>
          <span className="lb-live-high" data-weather-foreground-protect="" aria-label={labels.high + ' ' + hi + unit}>{hi}°</span>
        </li>
      })}
    </ul>
    <button className="lb-live-longrange" data-qa="live-weather-long-range" data-weather-foreground-collider="button" type="button" onClick={onLongRange}>
      <span data-weather-foreground-protect="">{labels.extended}</span><ChevronRight data-weather-foreground-protect="" size={18} aria-hidden="true" />
    </button>
  </section>
}

function Nowcast({ observation, labels }: { observation: LiveWeatherObservation; labels: Labels }) {
  const nowcast = observation.shortTermPrecipitation
  if (!nowcast) return null
  const full = nowcast.items.filter((item) => finite(item.precipitation) && item.precipitation >= 0)
  if (full.length === 0 && !nowcast.summary?.trim()) return null
  const bucketSize = Math.max(1, Math.ceil(full.length / 46))
  const buckets: { time: string; precipitation: number }[] = []
  for (let i = 0; i < full.length; i += bucketSize) {
    const slice = full.slice(i, i + bucketSize)
    if (slice[0]) buckets.push({ time: slice[0].time, precipitation: Math.max(...slice.map((x) => x.precipitation)) })
  }
  const max = Math.max(.01, ...buckets.map((item) => item.precipitation))
  return <section className="lb-live-detail-card lb-live-nowcast" aria-label={labels.nowcast} data-qa="live-weather-nowcast" data-weather-foreground-collider="card">
    <header className="lb-live-detail-heading"><h2 data-weather-foreground-protect=""><Umbrella size={17} aria-hidden="true" />{labels.nowcast}</h2></header>
    {nowcast.summary?.trim() && <p data-weather-foreground-protect="">{nowcast.summary}</p>}
    {buckets.length > 0 && <>
      <div className="lb-live-nowcast-bars" data-weather-foreground-protect="" aria-hidden="true">
        {buckets.map((point, i) => <i key={point.time + i} style={{ height: Math.max(3, 100 * point.precipitation / max) + '%' }}
          data-wet={point.precipitation > 0 ? 'true' : 'false'} />)}
      </div>
      <div className="lb-live-nowcast-times" data-weather-foreground-protect=""><time dateTime={full[0]?.time}>{wallTime(full[0]?.time)}</time>
        <time dateTime={full[full.length - 1]?.time}>{wallTime(full[full.length - 1]?.time)}</time></div>
    </>}
  </section>
}

function windPoint(degrees: number | null, locale: Locale) {
  if (!finite(degrees)) return undefined
  const zh = ['北风', '东北风', '东风', '东南风', '南风', '西南风', '西风', '西北风']
  const en = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
  return (locale === 'zh' ? zh : en)[Math.round((((degrees % 360) + 360) % 360) / 45) % 8]
}

export interface LiveWeatherDetailsProps {
  observation: LiveWeatherObservation
  onLongRange(): void
}

export default function LiveWeatherDetails({ observation, onLongRange }: LiveWeatherDetailsProps) {
  const { locale, temperatureUnit } = useI18n()
  const labels = words[locale]
  const units = observation.units
  const { alerts, advice } = observation
  const feels = finite(observation.apparentTemperature)
    ? withUnit(asTemperature(observation.apparentTemperature, units.temperature, temperatureUnit), temperatureUnit, locale)
    : '—'
  const metrics = [
    { icon: Droplets, label: labels.humidity, value: observation.humidity, display: withUnit(observation.humidity, units.humidity || labels.humidityUnit, locale) },
    { icon: Sun, label: labels.uv, value: observation.uvIndex, display: withUnit(observation.uvIndex, units.uvIndex, locale) },
    { icon: Thermometer, label: labels.feels, value: observation.apparentTemperature, display: feels },
    { icon: Wind, label: labels.wind, value: observation.windSpeed, display: withUnit(observation.windSpeed, units.windSpeed, locale), meta: windPoint(observation.windDirection, locale) },
    { icon: Gauge, label: labels.pressure, value: observation.pressure, display: withUnit(observation.pressure, units.pressure, locale) },
    { icon: Eye, label: labels.visibility, value: observation.visibility, display: withUnit(observation.visibility, units.visibility, locale) },
  ].filter((item) => finite(item.value))
  const showReadings = metrics.length > 0 || Boolean(observation.sunrise || observation.sunset)
  return <div className="lb-live-details" data-qa="live-weather-details">
    {alerts.length > 0 && <section className="lb-live-alerts" aria-label={labels.alert} data-qa="live-weather-alerts">
      {alerts.map((alert, i) => <details className="lb-live-detail-card lb-live-alert" data-weather-foreground-collider="card" key={alert.title + i}>
        <summary>
          <TriangleAlert data-weather-foreground-protect="" size={20} aria-hidden="true" />
          <span data-weather-foreground-protect=""><small>{alert.severityLabel || labels.alert}</small><strong>{alert.title}</strong></span>
          <ChevronRight size={18} className="lb-live-alert-chevron" data-weather-foreground-protect="" aria-hidden="true" />
        </summary>
        <div className="lb-live-alert-body" data-weather-foreground-protect="">
          {alert.description && <p>{alert.description}</p>}
          {(alert.issuingAuthority || alert.issuedAt) &&
            <small>{[alert.issuingAuthority, alert.issuedAt].filter(Boolean).join(' · ')}</small>}
        </div>
      </details>)}
    </section>}
    <Daily observation={observation} labels={labels} locale={locale} unit={temperatureUnit} onLongRange={onLongRange} />
    <Hourly observation={observation} labels={labels} locale={locale} unit={temperatureUnit} />
    <Nowcast observation={observation} labels={labels} />
    {showReadings && <section className="lb-live-readings" aria-label={labels.readings}>
      <h2 data-weather-foreground-protect="">{labels.readings}</h2>
      {metrics.length > 0 && <dl>{metrics.map((item) =>
        <Readout key={item.label} icon={item.icon} label={item.label} value={item.display} meta={item.meta} />)}</dl>}
      <Solar observation={observation} labels={labels} />
    </section>}
    {advice && (advice.items.length > 0 || advice.notes.length > 0) && <section className="lb-live-detail-card lb-live-advice" data-weather-foreground-collider="card" aria-label={labels.advice}>
      <header className="lb-live-detail-heading"><h2 data-weather-foreground-protect="">{labels.advice}</h2></header>
      {advice.items.length > 0 && <ul>{advice.items.map((item, i) => <li key={item.kind + i} data-weather-foreground-protect="">
        <strong>{item.title}</strong><p>{item.summary}</p>
        {item.detail && item.detail !== item.summary && <small>{item.detail}</small>}
      </li>)}</ul>}
      {advice.notes.length > 0 && <div className="lb-live-advice-notes" data-weather-foreground-protect="">{advice.notes.map((note, i) => <small key={i}>{note}</small>)}</div>}
    </section>}
  </div>
}
