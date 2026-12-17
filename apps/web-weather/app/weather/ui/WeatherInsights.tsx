'use client'

import { useState, type ReactNode } from 'react'
import type { LiveWeatherObservation } from '../../../../../src/modules/weather/react/weatherModel'
import { useI18n } from '../../../../../src/modules/weather/react/ui/i18n'
import WeatherDialog from './WeatherDialog'
import './weatherInsights.css'

type Props = { observation: LiveWeatherObservation | null }
type Translate = (en: string, zh: string) => string
type Alert = LiveWeatherObservation['alerts'][number]
const finite = (n: number | null | undefined): n is number => typeof n === 'number' && Number.isFinite(n)
const celsius = (n:number, unit:string) => ['°C','C','celsius'].includes(unit) ? n : ['°F','F','fahrenheit'].includes(unit) ? (n-32)*5/9 : null
const speedFactors = new Map([['km/h',1/3.6],['kmh',1/3.6],['m/s',1],['mps',1],['mph',.44704],['mp/h',.44704],['kn',.514444],['kt',.514444],['kts',.514444],['knots',.514444]])
const compass = ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW']
const compassZh = ['北','北东北','东北','东东北','东','东东南','东南','南东南','南','南西南','西南','西西南','西','西西北','西北','北西北']
const beaufort = [.3,1.6,3.4,5.5,8,10.8,13.9,17.2,20.8,24.5,28.5,32.7]
const bounded = (n:number, lo:number, hi:number) => Math.max(lo,Math.min(hi,n))
const readTime = (value: string|null|undefined) => {
  const match = value?.match(/(?:^|[T ])([01][0-9]|2[0-3]):([0-5][0-9])(?:$|:|Z|[+-])/)
  return match ? { text: match[1]+':'+match[2], minutes: +match[1]!*60 + +match[2]! } : null
}
const dew = (t:number,rh:number) => {
  // Magnus approximation over water; subfreezing results are dew point, not frost point.
  if (rh <= 0 || rh > 100 || t < -45 || t > 60) return null
  const x = Math.log(rh/100) + 17.625*t/(243.04+t)
  return 243.04*x/(17.625-x)
}
const trFor = (locale:string):Translate => (en,zh) => locale === 'zh' ? zh : en

function AlertDetails({ alert, tr }: { alert: Alert; tr: Translate }) {
  const unavailable = tr('Unavailable','暂无')
  return <>
    <dl className="wx-alert-facts">
      <div><dt>{tr('Issued by','发布机构')}</dt><dd>{alert.issuingAuthority || unavailable}</dd></div>
      <div><dt>{tr('Issued at','发布时间')}</dt><dd>{alert.issuedAt ? <time dateTime={alert.issuedAt}>{alert.issuedAt.replace('T',' ')}</time> : unavailable}</dd></div>
      <div><dt>{tr('Level','级别')}</dt><dd>{alert.severityLabel || unavailable}</dd></div>
      <div><dt>{tr('Status','状态')}</dt><dd>{alert.status || unavailable}</dd></div>
    </dl>
  </>
}

export function WeatherAlerts({ observation }: Props) {
  const { locale } = useI18n()
  const tr = trFor(locale)
  const [active, setActive] = useState<Alert|null>(null)
  const alerts = observation?.alerts
  if (!alerts?.length) return null
  const selected = active && alerts.includes(active) ? active : null
  return <section className="wx-insight-section" data-qa="live-weather-alerts" aria-label={tr('Weather alerts','天气预警')}>
    <h2>{tr('Weather alerts','天气预警')}</h2>
    {alerts.map((alert,i) => <article key={i} className="wx-insight-card wx-glass" data-weather-collider={'live-alert-'+i}>
      <button type="button" className="wx-insight-trigger" aria-haspopup="dialog" onClick={() => setActive(alert)}>
        <span className="wx-insight-indicator" aria-hidden="true">!</span><strong>{alert.title}</strong><span aria-hidden="true">›</span>
      </button>
      <AlertDetails alert={alert} tr={tr} />
    </article>)}
    <WeatherDialog open={!!selected} onClose={() => setActive(null)} dataQa="live-weather-alert-dialog"
      title={selected?.title ?? tr('Weather alert','天气预警')} eyebrow={tr('Weather alert','天气预警')}>
      {selected && <><AlertDetails alert={selected} tr={tr} />
        <p className="wx-alert-body">{selected.description || tr('No full bulletin was provided.','数据源未提供预警全文。')}</p>
        <p>{tr('For instructions and updates, consult the issuing authority.','具体指引和最新消息请以发布机构为准。')}</p>
      </>}
    </WeatherDialog>
  </section>
}

type Metric = { id:string; label:string; value:string; note?:string; graphic?:ReactNode }

function Gauge({ position }: { position: number }) {
  return <svg aria-hidden="true" className="wx-insight-gauge" viewBox="0 0 90 28">
    <path d="M4 16H86" pathLength="24" strokeDasharray="1 1" />
    <circle cx={4 + 82 * bounded(position,0,1)} cy="16" r="3.5" />
  </svg>
}
function Solar({ progress }: { progress: number|null }) {
  const angle = progress === null ? null : Math.PI * (1 - bounded(progress,0,1))
  return <svg aria-hidden="true" className="wx-insight-gauge" viewBox="0 0 90 34">
    <path d="M6 31 A39 27 0 0 1 84 31" strokeDasharray="3 3" />
    {angle !== null && <circle cx={45+39*Math.cos(angle)} cy={31-27*Math.sin(angle)} r="3.5" />}
  </svg>
}
const fmt = (n:number, places=0) => String(Number(n.toFixed(places)))

export function WeatherMetrics({ observation }: Props) {
  const { locale } = useI18n()
  const tr = trFor(locale)
  const o = observation
  const missing = tr('Unavailable','暂无')
  const rh = finite(o?.humidity) && o.humidity >= 0 && o.humidity <= 100 ? o.humidity : null
  const actualC = o ? celsius(o.temperature,o.units.temperature) : null
  const dewC = actualC !== null && rh !== null ? dew(actualC,rh) : null
  const displayDew = dewC === null ? null : ['°F','F','fahrenheit'].includes(o?.units.temperature ?? '') ? dewC*9/5+32 : dewC
  const unit = o?.units.temperature || ''
  const delta = o && finite(o.apparentTemperature) ? o.apparentTemperature-o.temperature : null
  const windUnit = o?.units.windSpeed.trim().toLowerCase()
  const factor = windUnit ? speedFactors.get(windUnit) : undefined
  const wind = finite(o?.windSpeed) && o.windSpeed >= 0 ? o.windSpeed : null
  const ms = wind !== null && factor !== undefined ? wind*factor : null
  const force = ms === null ? -1 : beaufort.findIndex(n=>ms<n)
  const heading = finite(o?.windDirection) ? ((o.windDirection%360)+360)%360 : null
  const direction = heading === null ? null : (locale === 'zh' ? compassZh : compass)[Math.round(heading/22.5)%16]
  const rise = readTime(o?.sunrise), set = readTime(o?.sunset)
  const now = finite(o?.localHour) && o.localHour >= 0 && o.localHour < 24 ? o.localHour * 60 : null
  const day = rise && set ? ((set.minutes - rise.minutes)+1440)%1440 : 0
  const elapsed = now !== null && rise ? ((now - rise.minutes)+1440)%1440 : null
  const solarPosition = elapsed !== null && day > 0 && elapsed <= day ? elapsed/day : null
  const pressureUnit = o?.units.pressure.trim().toLowerCase()
  const hpa = finite(o?.pressure) && o.pressure > 0 ? ['hpa','mbar','mb'].includes(pressureUnit ?? '') ? o.pressure
    : pressureUnit === 'pa' ? o.pressure/100 : pressureUnit === 'kpa' ? o.pressure*10 : null : null
  const uv = finite(o?.uvIndex) && o.uvIndex >= 0 ? o.uvIndex : null
  const cards:Metric[] = [
    {id:'uv',label:tr('UV index','紫外线'),value:uv === null ? missing : fmt(uv,1),graphic:uv === null ? undefined : <Gauge position={uv/11} />},
    {id:'humidity',label:tr('Humidity','湿度'),value:rh === null ? missing : fmt(rh)+'%',note:tr('Dew point','露点')+' · '+(displayDew === null ? missing : fmt(displayDew,1)+unit)},
    {id:'feels',label:tr('Feels like','体感温度'),value:o && finite(o.apparentTemperature) ? fmt(o.apparentTemperature)+unit : missing,
      note:delta === null ? undefined : (delta > 0 ? '+' : '')+fmt(delta,1)+unit+' · '+tr('vs. measured','较实测')},
    {id:'wind',label:tr('Wind','风力'),value:wind === null ? missing : fmt(wind,1)+' '+o?.units.windSpeed,
      note:[ms === null ? null : tr('Beaufort','蒲福风级')+' '+(force === -1 ? 12 : force),direction ? direction+' '+fmt(heading!)+'°' : null].filter(Boolean).join(' · ')},
    {id:'sun',label:tr('Sunrise & sunset','日出日落'),value:rise || set ? (rise?.text ?? '—')+' / '+(set?.text ?? '—') : missing,
      note:tr('Local time','当地时间'),graphic:day > 0 ? <Solar progress={solarPosition} /> : undefined},
    {id:'pressure',label:tr('Pressure','气压'),value:hpa !== null ? fmt(hpa,1)+' hPa' : finite(o?.pressure) && o.units.pressure ? fmt(o.pressure,1)+' '+o.units.pressure : missing,
      graphic:hpa === null ? undefined : <Gauge position={(hpa-950)/100} />},
  ]
  return <section className="wx-insight-section" data-qa="live-weather-metrics">
    <h2>{tr('Weather details','天气详情')}</h2>
    <div className="wx-insight-grid">{cards.map(card => <article className="wx-insight-card wx-glass" key={card.id}
      data-weather-collider={'live-metric-'+card.id}>
      <h3>{card.label}</h3><strong>{card.value}</strong>{card.graphic}{card.note && <small>{card.note}</small>}
    </article>)}</div>
  </section>
}

type Advice = { id:string; title:string; summary:string; detail:string; local:boolean }
export function WeatherAdvice({ observation }: Props) {
  const { locale } = useI18n()
  const [active,setActive] = useState<string|null>(null)
  const tr = trFor(locale)
  const o = observation
  const missing = tr('Unavailable','暂无')
  const basis = tr('No relevant measurement was supplied.','数据源未提供相关实测值。')
  const labels = [
    ['umbrella',tr('Umbrella','带伞')],['clothing',tr('Clothing','穿衣')],['outdoor',tr('Outdoors','户外')],
    ['sun',tr('Sun exposure','防晒')],['visibility',tr('Visibility','能见度')],['drying',tr('Outdoor drying','晾晒')],
  ] as const
  const tc = o ? celsius(o.temperature,o.units.temperature) : null
  const rate = finite(o?.precipitation) && o.precipitation >= 0 ? o.precipitation : null
  const data: Record<string,[string,string]> = {}
  if (rate !== null) data.umbrella = [rate > 0 ? tr('Pack an umbrella','建议带伞') : tr('No precipitation observed','当前未观测到降水'),tr('Based on the latest observed precipitation, not a prediction.','依据最近一次降水观测，不代表之后不会下雨。')]
  if (tc !== null) data.clothing = [tc < 15 ? tr('Bring a layer','可加一层外套') : tr('Light layers','可考虑轻便衣物'),tr('A local rule of thumb uses 15°C as a layering threshold. Wind and personal comfort can change this.','本地提示以 15°C 为分层穿衣参考，实际体感还受风和个人偏好影响。')]
  if (finite(o?.visibility) && o.visibility >= 0) {
    const visibility = o.visibility
    data.visibility = [fmt(visibility/1000,1)+' km',visibility < 1000 ? tr('Visibility is below 1 km. Allow extra time and check local travel advisories.','能见度低于 1 公里，出行预留时间并关注当地通知。') : tr('Latest observed visibility. Conditions can change by location.','最近一次实测能见度，不同地段可能有差别。')]
    data.outdoor = [visibility < 1000 ? tr('Check conditions first','出门前先核对情况') : tr('Check the forecast','出门前查看预报'),tr('Uses the latest visibility as a starting point; check local warnings before heading out.','仅以最近能见度作参考，出门前请核对本地预警。')]
  }
  if (finite(o?.uvIndex) && o.uvIndex >= 0) data.sun = [tr('UV index','紫外线指数')+' '+fmt(o.uvIndex,1),tr('Latest observed UV index; check the hourly forecast for outdoor plans.','最近一次紫外线实测值；计划户外活动时可查看逐小时预报。')]
  if (finite(o?.humidity) && o.humidity >= 0 && o.humidity <= 100 && rate !== null) data.drying = [rate > 0 || o.humidity >= 75 ? tr('Drying may be slow','户外晾晒可能较慢') : tr('Check later rainfall','晾晒前看后续降水'),tr('Uses current precipitation and a local 75% humidity threshold, not a drying-time forecast.','参考当前降水及本地 75% 湿度阈值，不预报晾干时间。')]
  const advice:Advice[] = labels.map(([id,title]) => {
    const supplied = o?.advice.items.find(item => item.kind === id)
    // Current adapters generate these three from provider measurements; do not
    // display their missing-input defaults as measured or provider-authored advice.
    const hasBasis = id === 'umbrella' ? rate !== null || !!o?.hourly.some(hour => finite(hour.precipitation) || finite(hour.precipitationProbability))
      : id === 'clothing' ? tc !== null
      : id === 'outdoor' ? finite(o?.windSpeed) || finite(o?.uvIndex) || finite(o?.visibility) || rate !== null : false
    if (supplied && hasBasis) {
      if (locale === 'zh') {
        const summary = {
          umbrella: supplied.level === 'caution' ? '建议带伞' : supplied.level === 'consider' ? '可备一把伞' : '降水信号较弱',
          clothing: data.clothing?.[0] ?? '查看体感温度',
          outdoor: supplied.level === 'clear' ? '出门前查看预报' : '出门前核对天气',
        }[id as 'umbrella'|'clothing'|'outdoor']
        return {id,title,summary,detail:data[id]?.[1] ?? '依据已提供的实测和预报数据生成，不替代官方预警。',local:true}
      }
      return {id,title,summary:supplied.summary,detail:supplied.detail,local:true}
    }
    return {id,title,summary:data[id]?.[0] ?? missing,detail:data[id]?.[1] ?? basis,local:!!data[id]}
  })
  const selected = advice.find(item=>item.id===active)
  return <section className="wx-insight-section" data-qa="live-weather-advice">
    <h2>{tr('Everyday weather','生活指数')}</h2>
    <div className="wx-insight-grid">{advice.map(item => <article className="wx-insight-card wx-glass" key={item.id}
      data-weather-collider={'live-advice-'+item.id}>
      <button type="button" className="wx-insight-trigger" aria-haspopup="dialog" onClick={()=>setActive(item.id)}>
        <span>{item.title}<strong>{item.summary}</strong></span><span aria-hidden="true">›</span>
      </button>
    </article>)}</div>
    <WeatherDialog open={!!selected} onClose={()=>setActive(null)} title={selected?.title ?? tr('Everyday weather','生活指数')}
      dataQa="live-weather-advice-dialog" eyebrow={selected?.local ? tr('Local weather guidance','本地天气提示') : undefined}>
      <p>{selected?.detail}</p>
    </WeatherDialog>
  </section>
}
