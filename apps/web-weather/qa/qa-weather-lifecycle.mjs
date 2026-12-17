import assert from 'node:assert/strict'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { preview } from 'vite'

const root=fileURLToPath(new URL('../../../',import.meta.url))
const outDir=path.resolve(root,process.env.QA_DIST||'dist')
const evidence=path.join(root,'.qa','weather-lifecycle')
const read=(target,name)=>target.locator('[data-qa="'+name+'"]')
const server=await preview({root,build:{outDir},preview:{host:'127.0.0.1',port:0}})
let browser
try {
  const origin='http://127.0.0.1:'+server.httpServer.address().port
  browser=await chromium.launch({...(process.env.QA_LIFECYCLE_CHANNEL?{channel:process.env.QA_LIFECYCLE_CHANNEL}:{}),args:['--mute-audio']})
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'en-US',serviceWorkers:'block'})
  const outside=[], errors=[]
  await context.routeWebSocket('**/*',socket=>{outside.push('socket');socket.close()})
  await context.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.origin===origin && !url.pathname.startsWith('/api/')) return route.continue()
    outside.push(url.origin+url.pathname)
    return route.abort()
  })
  await context.addInitScript(()=>{
    window.__lifecycle={audio:0,closed:0,resumed:0,frames:0,gps:0}
    const deny=()=>{window.__lifecycle.gps++;throw Error('Lifecycle QA forbids geolocation')}
    Object.defineProperty(navigator.geolocation,'getCurrentPosition',{value:deny})
    Object.defineProperty(navigator.geolocation,'watchPosition',{value:deny})
    const Audio=window.AudioContext
    if(Audio) window.AudioContext=class extends Audio {
      constructor(...args){super(...args);window.__lifecycle.audio++}
      resume(){window.__lifecycle.resumed++;return super.resume()}
      close(){window.__lifecycle.closed++;return super.close()}
    }
    const clear=CanvasRenderingContext2D.prototype.clearRect
    CanvasRenderingContext2D.prototype.clearRect=function(...args){
      if(this.canvas.dataset.qa==='react-weather-canvas') window.__lifecycle.frames++
      return clear.apply(this,args)
    }
    let hidden=false
    Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>hidden?'hidden':'visible'})
    Object.defineProperty(document,'hidden',{configurable:true,get:()=>hidden})
    window.__setLifecycleHidden=value=>{hidden=value;document.dispatchEvent(new Event('visibilitychange'))}
  })
  const page=await context.newPage()
  page.on('pageerror',error=>errors.push(error.message))
  await page.goto(origin+'/weather')
  const iframe=page.frameLocator('iframe')
  await read(iframe,'live-weather-root').waitFor()
  const child=page.frames().find(frame=>frame.parentFrame()&&frame.url().includes('/weather-experience/'))
  assert.ok(child)
  const state=()=>child.evaluate(()=>({...window.__lifecycle}))
  const enter=async()=>{
    await read(iframe,'live-weather-preview').evaluate(el=>el.click())
    await read(iframe,'react-weather-preset-rainy').evaluate(el=>el.click())
    await read(iframe,'react-weather-canvas').waitFor()
    await read(iframe,'mobile-weather-foreground').waitFor({state:'visible'})
    await child.waitForFunction(()=>{const c=document.querySelector('[data-qa=mobile-weather-foreground]'); return c?.dataset.active==='true' && c.width>1 && c.height>1})
  }
  await enter()
  const controls=read(iframe,'live-weather-sound')
  const rect=await child.evaluate(()=>{
    const canvas=q=>[...document.querySelectorAll('[data-qa="'+q+'"]')].map(x=>{
      const r=x.getBoundingClientRect()
      return [r.x,r.y,r.width,r.height,getComputedStyle(x).pointerEvents]
    })
    const ability=['100svh','100dvh','100lvh'].map(v=>CSS.supports('height',v))
    return {scene:canvas('react-weather-canvas'),foreground:canvas('mobile-weather-foreground'),
      viewport:[innerWidth,innerHeight],ability,meta:document.querySelector('meta[name="viewport"]')?.content||''}
  })
  assert.deepEqual(rect.ability,[true,true,true])
  assert.match(rect.meta,/viewport-fit=cover/)
  for(const list of [rect.scene,rect.foreground]){
    assert.equal(list.length,1)
    assert.deepEqual(list[0].slice(0,4),[0,0,...rect.viewport])
    assert.equal(list[0][4],'none')
  }
  assert.equal((await state()).audio,0)
  await page.waitForTimeout(5600)
  const cdp=await context.newCDPSession(page)
  const untrusted=await cdp.send('Runtime.evaluate',{expression:"(() => {const w=document.querySelector('iframe').contentWindow;const active=w.navigator.userActivation.isActive;w.document.querySelector('[data-qa=live-weather-sound]').click();return active})()",userGesture:false,returnByValue:true})
  assert.equal(untrusted.result.value,false)
  assert.equal((await state()).audio,0)
  await controls.click()
  await child.waitForFunction(()=>window.__lifecycle.audio===1&&window.__lifecycle.resumed>0)
  await child.evaluate(()=>window.__setLifecycleHidden(true))
  await child.waitForFunction(()=>window.__lifecycle.closed===1)
  await page.waitForTimeout(160)
  const quiet=(await state()).frames
  await page.waitForTimeout(220)
  assert.equal((await state()).frames,quiet)
  await child.evaluate(()=>window.__setLifecycleHidden(false))
  await child.waitForFunction(previous=>window.__lifecycle.frames>previous,quiet)
  assert.equal((await state()).audio,1)
  assert.equal(await controls.getAttribute('aria-pressed'),'false')
  await controls.click()
  await child.waitForFunction(()=>window.__lifecycle.audio===2)
  await page.emulateMedia({reducedMotion:'reduce'})
  await child.waitForFunction(()=>window.__lifecycle.closed===2)
  assert.ok(await controls.isVisible())
  await page.waitForTimeout(180)
  const still=(await state()).frames
  await page.waitForTimeout(180)
  assert.equal((await state()).frames,still)
  let transparencyError=null
  try { await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-transparency',value:'reduce'}]}) }
  catch(error){ transparencyError=String(error.message) }
  const transparency=await child.evaluate(async()=>{
    const sheet=[...document.styleSheets].flatMap(s=>{try{return [...s.cssRules]}catch{return []}})
      .map(rule=>rule.cssText).join('\n')
    const media=matchMedia('(prefers-reduced-transparency: reduce)')
    const probe=document.createElement('div')
    probe.className='wx-glass'
    const scope=document.querySelector('[data-wx-scene]')
    scope?.append(probe)
    const probeFilter=scope?getComputedStyle(probe).backdropFilter:null
    probe.remove()
    return {matches:media.matches,probeFilter,heroFilter:document.querySelector(".wx-hero-protect") ? getComputedStyle(document.querySelector(".wx-hero-protect")).backdropFilter : null,rule:/prefers-reduced-transparency:\s*reduce/.test(sheet),
      safeArea:/safe-area-inset/.test(sheet)}
  })
  assert.ok(transparency.rule&&transparency.safeArea); if(transparency.matches) assert.equal(transparency.probeFilter,"none"); transparency.protocolError=transparencyError
  await read(iframe,'live-weather-close-preview').evaluate(el=>el.click())
  await read(iframe,'react-weather-canvas').waitFor({state:'detached'})
  await page.emulateMedia({reducedMotion:'no-preference'})
  await enter()
  assert.equal((await state()).audio,2)
  assert.equal((await state()).gps,0)
  assert.deepEqual(outside,[])
  assert.deepEqual(errors,[])
  const report={rect,transparency,visibility:'instrumented document.hidden/visibilityState with real application events',
    state:await state(),limits:'Headless Chromium has zero device safe area; iOS Safari, Android WeChat and physical reduced-transparency system settings not verified.'}
  await mkdir(evidence,{recursive:true})
  await writeFile(path.join(evidence,'report.json'),JSON.stringify(report,null,2))
  console.log(JSON.stringify(report))
} finally {
  await browser?.close()
  await new Promise(resolve=>server.httpServer.close(resolve))
}
