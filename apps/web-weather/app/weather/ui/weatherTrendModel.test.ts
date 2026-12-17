import { expect,it } from 'vitest'
import { weatherTrendModel } from './weatherTrendModel'
const hour={time:'2026-12-17T08:00',precipitation:0,precipitationProbability:15}
it('keeps the source and units separate and never fills missing values',()=>{
 expect(weatherTrendModel([], [hour], 'mm')).toMatchObject({kind:'amount',unit:'mm',points:[{value:0}]})
 expect(weatherTrendModel([], [{...hour,precipitation:null}], 'mm')).toMatchObject({kind:'probability',unit:'%'})
 expect(weatherTrendModel([{time:hour.time,precipitation:.3}], [hour], 'mm')).toMatchObject({kind:'short',unit:''})
 expect(weatherTrendModel([], [{...hour,precipitation:null,precipitationProbability:null}], 'mm')).toBeNull()
})
