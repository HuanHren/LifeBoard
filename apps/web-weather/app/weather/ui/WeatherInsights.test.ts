import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { I18nProvider } from '../../../../../src/modules/weather/react/ui/i18n'
import type { LiveWeatherObservation } from '../../../../../src/modules/weather/react/weatherModel'
import { WeatherAdvice, WeatherAlerts, WeatherMetrics } from './WeatherInsights'

const empty:LiveWeatherObservation = {
  locationName:'Fixture', temperature:20, apparentTemperature:null, temperatureMax:null,temperatureMin:null,
  conditionCode:0,conditionLabel:'Clear',scene:'sunny',isDay:true,observedAt:null,localDate:null,localHour:null,
  sunrise:null,sunset:null,visibility:null,humidity:null,pressure:null,uvIndex:null,windSpeed:null,windDirection:null,
  precipitation:null,provider:'openMeteo',hourly:[],daily:[],alerts:[],shortTermPrecipitation:null,
  advice:{items:[],notes:[]},units:{temperature:'°C',precipitation:'mm',windSpeed:'km/h',humidity:'%',pressure:'hPa',visibility:'m',uvIndex:'',probability:'%'},
}
const render = (view:ComponentType<{observation:LiveWeatherObservation|null}>, observation:LiveWeatherObservation|null) =>
  renderToStaticMarkup(createElement(I18nProvider, {children:createElement(view,{observation})}))

describe('weather insights', () => {
  it('renders six genuine metrics, converting units and using the observation location clock', () => {
    const o = {...empty, humidity:50, pressure:101300, localHour:12, observedAt:'2026-12-01T00:00:00Z',
      sunrise:'2026-12-01T06:00', sunset:'2026-12-01T18:00', windDirection:90, windSpeed:36,
      uvIndex:3, apparentTemperature:22, units:{...empty.units,pressure:'Pa'}}
    const html = render(WeatherMetrics,o)
    expect(html.match(/data-weather-collider="live-metric-/g)).toHaveLength(6)
    expect(html).toContain('Dew point · 9.3°C')
    expect(html).toContain('1013 hPa')
    expect(html).toContain('Beaufort 5 · E 90°')
    expect(html).toContain('cx="45" cy="4"')
  })
  it('does not invent UV or assume unsupported wind units are m/s', () => {
    const html = render(WeatherMetrics,{...empty,windSpeed:3,units:{...empty.units,windSpeed:'mystery'}})
    expect(html).toContain('Unavailable')
    expect(html).not.toContain('Beaufort')
  })
  it('shows real warning metadata and does not present synthetic alerts', () => {
    expect(render(WeatherAlerts,empty)).not.toContain('live-weather-alerts')
    const html = render(WeatherAlerts,{...empty,alerts:[{provider:'caiyun', title:'Storm alert',description:'Bulletin text',
      issuingAuthority:'Fixture authority',issuedAt:'2026-12-01T06:00Z',severityLabel:'Amber',status:'Active'}]})
    expect(html).toContain('live-weather-alerts')
    expect(html).toContain('Fixture authority')
    expect(html).toContain('Amber')
    expect(html).toContain('Active')
  })
  it('offers six advice detail actions but blocks fallback provider advice without measurements', () => {
    const html = render(WeatherAdvice,{...empty,advice:{notes:[],items:[{kind:'umbrella', title:'Umbrella',
      summary:'False reassurance', detail:'Derived from missing input',level:'clear'}]}})
    expect(html.match(/aria-haspopup="dialog"/g)).toHaveLength(6)
    expect(html).not.toContain('False reassurance')
    expect(render(WeatherAdvice,{...empty,precipitation:2})).toContain('Pack an umbrella')
  })
})
