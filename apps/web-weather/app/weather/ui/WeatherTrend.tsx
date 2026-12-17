'use client'
import { useEffect, useMemo, useState } from 'react'
import type { LiveWeatherObservation } from '../../../../../src/modules/weather/react/weatherModel'
import { useI18n } from '../../../../../src/modules/weather/react/ui/i18n'
import WeatherDialog from './WeatherDialog'
import { weatherTrendModel } from './weatherTrendModel'
import './weatherTrend.css'

export default function WeatherTrend({observation}: {observation:LiveWeatherObservation}) {
  const {locale}=useI18n()
  const zh=locale==='zh'
  const title=zh?'降水趋势推演（非实时雷达回波）':'Precipitation trend (not live radar echoes)'
  const model=useMemo(()=>weatherTrendModel(observation.shortTermPrecipitation?.items??[],observation.hourly,observation.units.precipitation),
    [observation.shortTermPrecipitation,observation.hourly,observation.units.precipitation])
  const [open,setOpen]=useState(false)
  const [playing,setPlaying]=useState(false)
  const [index,setIndex]=useState(0)
  const [speed,setSpeed]=useState(1)
  const last=(model?.points.length??1)-1
  const current=Math.min(index,last)
  function close(){setPlaying(false);setOpen(false)}
  useEffect(()=>{
    if(!open) return
    const stop=()=>{if(document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) setPlaying(false)}
    const media=matchMedia('(prefers-reduced-motion: reduce)')
    media.addEventListener('change',stop)
    document.addEventListener('visibilitychange',stop)
    return ()=>{media.removeEventListener('change',stop); document.removeEventListener('visibilitychange',stop)}
  },[open])
  useEffect(()=>{
    if(!open||!playing||current>=last||document.hidden||matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const id=window.setTimeout(()=>setIndex(v=>Math.min(last,v+1)),850/speed)
    return ()=>clearTimeout(id)
  },[open,playing,current,last,speed])
  const source=model?.kind==='short'?(zh?'短时预报 · 供应商降水强度指数':'Short-term forecast · provider intensity index'):
    model?.kind==='probability'?(zh?'逐小时预报 · 降水概率':'Hourly forecast · chance of precipitation'):
    (zh?'逐小时预报 · 降水量':'Hourly forecast · precipitation amount')
  const point=model?.points[current]
  const peak=Math.max(.01,...(model?.points.map(p=>p.value)??[]))
  function time(value:string){return value.slice(0,16).replace('T',' ')+(value.endsWith('Z')?' UTC':(value.match(/[+-]\d{2}:?\d{2}$/)?.[0]??''))}
  function toggle(){
    if(matchMedia('(prefers-reduced-motion: reduce)').matches||last<=0){setPlaying(false);return}
    if(current>=last){setIndex(0);setPlaying(true)} else setPlaying(v=>!v)
  }
  function chart(selected?:number){
    return <div className="lb-weather-trend-bars" aria-hidden="true">{model?.points.map((p,i)=>
      <i key={p.time} data-selected={i===selected} style={{height:Math.max(3,p.value/peak*100)+'%'}} />)}</div>
  }
  return <section className="lb-weather-trend" data-weather-foreground-collider="card">
    <h2 data-weather-foreground-protect>{title}</h2>
    {model?<><p data-weather-foreground-protect>{source}</p>{chart()}<button type="button"
      data-qa="live-weather-open-trend" data-weather-foreground-collider="button"
      onClick={()=>{setPlaying(false);setIndex(0);setOpen(true)}}><span data-weather-foreground-protect>{zh?'查看趋势':'View trend'}</span></button></>:
      <p data-weather-foreground-protect>{zh?'暂无可用降水预报数据':'No precipitation forecast data available.'}</p>}
    <WeatherDialog open={open} onClose={close} title={title} dataQa="live-weather-trend-dialog">
      <div className="lb-weather-trend-detail">
        {model&&point?<><p>{source}</p>{chart(current)}
          <p><time dateTime={point.time}>{time(point.time)}</time> · <strong>{new Intl.NumberFormat(locale,{maximumFractionDigits:3}).format(point.value)} {model.unit}</strong></p>
          <input type="range" min={0} max={last} step={1} value={current}
            data-qa="live-weather-trend-cursor" aria-label={zh?'预报时间':'Forecast time'} aria-valuetext={time(point.time)}
            onChange={e=>{setPlaying(false);setIndex(Number(e.currentTarget.value))}} />
          <div className="lb-weather-trend-controls"><button type="button" data-qa="live-weather-trend-play"
            disabled={last<1} onClick={toggle}>{playing&&current<last?(zh?'暂停':'Pause'):(zh?'播放':'Play')}</button>
            <label>{zh?'速度':'Speed'} <select value={speed} onChange={e=>setSpeed(Number(e.currentTarget.value))}>
              {[.5,1,1.5,2].map(v=><option key={v} value={v}>{v}×</option>)}</select></label></div>
        </>:<p>{zh?'暂无可用降水预报数据':'No precipitation forecast data available.'}</p>}
      </div>
    </WeatherDialog>
  </section>
}
