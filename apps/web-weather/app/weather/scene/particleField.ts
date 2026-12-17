import type { WeatherVisualKind, WeatherVisualIntensity } from '../visualModel'

export interface ParticleInput {
  kind: WeatherVisualKind
  intensity: WeatherVisualIntensity
  wind: number
  temperature: number
  ratio: number
}

const CAP = 650
const SPLASH_CAP = 120
const SNOW_CAP = 500
const bands = ['light','moderate','heavy','storm'] as const
const terminal = [4.5,6.5,8,9]
const speeds = [[520,720],[860,1180],[1280,1850],[1280,1850]]
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min,n))
const finite = (n: number, fallback = 0) => Number.isFinite(n) ? n : fallback
const band = (name: WeatherVisualIntensity) => Math.max(0,bands.indexOf(name))

export function particleBudget(kind: WeatherVisualKind, intensity: WeatherVisualIntensity, w: number, h: number, ratio = 1) {
  if (!(w > 0 && h > 0) || !Number.isFinite(w*h)) return 0
  const i = Math.min(2,band(intensity))
  const params = kind === 'rain' ? [[90,50,260],[190,110,460],[310,180,650]][i]
    : kind === 'snow' ? [[80,45,220],[160,90,380],[260,150,520]][i]
      : kind === 'sand' || kind === 'dust' ? [180,100,380]
        : kind === 'fog' || kind === 'haze' ? [45,25,110]
          : kind === 'hail' ? [120,55,260] : null
  if (!params) return 0
  const [base, min, max] = params
  return Math.round(clamp(Math.round(base * (w*h/(390*844)) ** .58),min,max) * clamp(finite(ratio,1),0,1))
}

export function rainAngle(wind: number, intensity: WeatherVisualIntensity) {
  const bound = 28 * Math.PI / 180
  return clamp(Math.atan2(.45 * finite(wind),terminal[band(intensity)]),-bound,bound)
}


export function atmosphereMoteRadius(kind: 'fog' | 'haze', variation: number) {
  return kind === 'haze' ? .75 + clamp(variation,0,1)*2 : 1 + clamp(variation,0,1)*2.5
}

export function backgroundParticleOpacity(kind: WeatherVisualKind, bucket: number) {
  const depth=clamp(bucket,0,2)
  return kind === 'rain' ? .145 + depth*.093 : kind === 'fog' || kind === 'haze' ? .025 + depth*.028 : .29 + depth*.125
}

export function groundSplashLifetime(randomValue: number) {
  return .20 + clamp(randomValue,0,1)*.15
}

export function createParticleField(seed = 0x513278) {
  let rng = seed | 0 || 1
  function random() {
    rng ^= rng << 13; rng ^= rng >>> 17; rng ^= rng << 5
    return (rng >>> 0) / 4294967296
  }
  const x=new Float32Array(CAP), y=new Float32Array(CAP), size=new Float32Array(CAP), variation=new Float32Array(CAP)
  const phase=new Float32Array(CAP), opacity=new Uint8Array(CAP)
  const sx=new Float32Array(SPLASH_CAP), sy=new Float32Array(SPLASH_CAP)
  const slife=new Float32Array(SPLASH_CAP), svx=new Float32Array(SPLASH_CAP), svy=new Float32Array(SPLASH_CAP)
  const ground=new Float32Array(96)
  let width=0, height=0, count=0, splashes=0, accumulated=0, time=0
  let kind: WeatherVisualKind='clear'
  let intensity: WeatherVisualIntensity='light'
  let angle=0, temperature=0
  function clear() {
    count=0; splashes=0; accumulated=0; time=0; ground.fill(0)
  }
  function resize(w: number,h: number) {
    width=Math.max(0,finite(w)); height=Math.max(0,finite(h)); clear()
  }
  function spawn(i: number, spread: boolean) {
    x[i]=random()*width; y[i]=spread ? random()*height : -6-random()*32
    size[i]=random(); variation[i]=random(); phase[i]=random()*Math.PI*2
    opacity[i]=Math.floor(random()*3)
  }
  function splash(px: number,py: number) {
    if(splashes>=SPLASH_CAP) return
    const i=splashes++
    sx[i]=px; sy[i]=py; slife[i]=groundSplashLifetime(random())
    svx[i]=(random()-.5)*75; svy[i]=-(18+random()*55)
  }
  function step(dtSeconds: number,input: ParticleInput) {
    const dt=clamp(finite(dtSeconds),0,.06)
    time+=dt
    if(kind!==input.kind) { count=0; splashes=0; kind=input.kind }
    intensity=input.intensity
    temperature=finite(input.temperature)
    angle=rainAngle(input.wind,intensity)
    const target=particleBudget(kind,intensity,width,height,input.ratio)
    if(count>target) count=target
    while(count<target) spawn(count++,true)
    const [lo,hi]=speeds[band(intensity)]
    const wind=clamp(finite(input.wind),-70,70)
    const rainSlope=Math.tan(angle)
    for(let i=0;i<count;i++) {
      const r=variation[i], s=size[i]
      let vx=0,vy=0
      if(kind==='rain') { vy=lo+(hi-lo)*r; vx=vy*rainSlope }
      else if(kind==='snow') { vy=32+110*r; vx=wind*3+Math.sin(time*1.9+phase[i])*25 }
      else if(kind==='hail') { vy=460+590*r; vx=wind*5 }
      else if(kind==='sand'||kind==='dust') {
        vx=(wind<0?-1:1)*(38+Math.abs(wind)*7+r*92); vy=Math.sin(time*(1+s)+phase[i])*(7+s*19)
        if(y[i]>height*.78) vy*=.51
      } else {
        vx=(wind<0?-1:1)*(12+r*16); vy=Math.sin(time*.4+phase[i])*2
      }
      x[i]+=vx*dt; y[i]+=vy*dt
      if(y[i]>=height) {
        if(kind==='snow' && accumulated<SNOW_CAP && temperature<=0) {
          const cell=clamp(Math.floor(x[i]/Math.max(1,width)*ground.length),0,ground.length-1)
          ground[cell]+=Math.min(1,SNOW_CAP-accumulated); accumulated=Math.min(SNOW_CAP,accumulated+1)
        } else if((kind==='rain'||kind==='hail') && random()<.48) splash(x[i],height-2)
        spawn(i,false)
      }
      if(x[i]<-26) x[i]+=width+52
      else if(x[i]>width+26) x[i]-=width+52
    }
    for(let i=0;i<splashes;) {
      slife[i]-=dt
      if(slife[i]<=0) {
        const last=--splashes
        sx[i]=sx[last]; sy[i]=sy[last]; svx[i]=svx[last]; svy[i]=svy[last]; slife[i]=slife[last]
        continue
      }
      sx[i]+=svx[i]*dt; sy[i]+=svy[i]*dt; svy[i]+=250*dt; i++
    }
    if(temperature>0 && accumulated>0) {
      const melt=Math.exp(-Math.min(temperature,15)*.13*dt)
      accumulated*=melt
      for(let i=0;i<ground.length;i++) ground[i]*=melt
    }
  }
  function draw(ctx: CanvasRenderingContext2D) {
    if (!(width>0&&height>0)) return
    ctx.save()
    try {
      const slope=Math.tan(angle)
      ctx.fillStyle=kind==='snow'?(temperature<-5?'#b7e1fb':'#eff8ff')
        :kind==='sand'||kind==='dust'?'#d6a069':kind==='haze'?'#d8bd9d':kind==='fog'?'#d6e3ed'
          :kind==='hail'?'#b5eaff':'#bce9ff'
      for(let bucket=0;bucket<3;bucket++) {
        ctx.globalAlpha=backgroundParticleOpacity(kind,bucket)
        ctx.beginPath()
        for(let i=0;i<count;i++) {
          if(opacity[i]!==bucket || y[i]<0) continue
          const px=x[i],py=y[i],s=size[i]
          if(kind==='rain') {
            const len=9+s*15+band(intensity)*3, dx=slope*len, radius=1+s*.2
            ctx.moveTo(px-dx-.3,py-len); ctx.lineTo(px-dx+.3,py-len)
            ctx.lineTo(px+radius,py); ctx.lineTo(px-radius,py); ctx.closePath()
          } else if(kind==='sand'||kind==='dust') {
            const r=1+s*2.4, twist=Math.sin(phase[i]+time*1.3)*r*.65
            ctx.moveTo(px-r,py+twist); ctx.lineTo(px+twist,py-r*.61)
            ctx.lineTo(px+r,py); ctx.lineTo(px-twist,py+r*.55); ctx.closePath()
            if(py>height*.83 && i%7===0) {
              ctx.moveTo(px+r*3,py)
              ctx.ellipse(px,py,r*3,r*.7,0,0,Math.PI*2)
            }
          } else {
            const r=kind==='hail'?1.4+s*2.7:kind==='snow'?.7+s*2.1:atmosphereMoteRadius(kind==='haze'?'haze':'fog',s)
            ctx.moveTo(px+r,py)
            ctx.ellipse(px,py,r,kind==='snow'?r*.86:r*.65,0,0,Math.PI*2)
          }
        }
        ctx.fill()
      }
      if(splashes) {
        ctx.globalAlpha=.43
        ctx.fillStyle='#d2efff'
        ctx.beginPath()
        for(let i=0;i<splashes;i++) {
          const r=.48+slife[i]*2
          ctx.moveTo(sx[i]+r,sy[i])
          ctx.ellipse(sx[i],sy[i],r,r*.65,0,0,Math.PI*2)
        }
        ctx.fill()
      }
      if(accumulated>.03) {
        ctx.fillStyle=temperature<-5?'#a4d0ec':'#e1f3fa'
        ctx.globalAlpha=.51
        ctx.beginPath(); ctx.moveTo(0,height)
        for(let i=0;i<ground.length;i++) ctx.lineTo(i/(ground.length-1)*width,height-Math.min(11,ground[i]*.53))
        ctx.lineTo(width,height); ctx.closePath(); ctx.fill()
      }
    } finally {ctx.restore()}
  }
  return {resize,step,draw,clear,get count(){return count},get accumulated(){return accumulated},get splashCount(){return splashes}}
}
