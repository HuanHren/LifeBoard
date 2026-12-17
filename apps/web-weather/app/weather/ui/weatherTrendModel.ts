type Sample = {time:string; precipitation:number | null}
type Hour = Sample & {precipitationProbability:number | null}
export function weatherTrendModel(short: readonly Sample[], hours: readonly Hour[], unit:string) {
  function collect(data: readonly Sample[], read:(item:Sample)=>number|null, cap:number,max=Infinity) {
    const seen=new Set<string>()
    return data.flatMap(item=>{
      const value=read(item)
      if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(item.time) || !Number.isFinite(Date.parse(item.time)) ||
        value===null || !Number.isFinite(value) || value<0 || value>max || seen.has(item.time)) return []
      seen.add(item.time)
      return [{time:item.time,value}]
    }).sort((a,b)=>a.time.localeCompare(b.time)).slice(0,cap)
  }
  const minute=collect(short,item=>item.precipitation,120)
  if(minute.length) return {kind:'short',unit:'',points:minute} as const
  const amount=collect(hours,item=>item.precipitation,24)
  if(amount.length) return {kind:'amount',unit,points:amount} as const
  const chance=collect(hours,item=>(item as Hour).precipitationProbability,24,100)
  return chance.length ? {kind:'probability',unit:'%',points:chance} as const : null
}
