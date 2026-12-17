'use client'

import { useEffect, useRef, type CSSProperties } from 'react'
import type { resolveWeatherVisual } from '../visualModel'
import './cloudDeck.css'

type CloudDeckProps = {
  visual: ReturnType<typeof resolveWeatherVisual>
  /** Signed horizontal surface component in metres per second. */
  wind: number
  /** Cloud fraction in [0, 1]. */
  cover: number
  paused: boolean
}
const cycle = 75_000
const unit = (n: number) => Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0

export default function CloudDeck({ visual, wind, cover, paused }: CloudDeckProps) {
  const warm = [visual.kind, ...visual.secondary].some((kind) => kind === 'haze' || kind === 'sand' || kind === 'dust')
  // Calm visibility layers still diffuse slowly. The reported wind and particles are unchanged.
  const drift = warm && Math.abs(wind) < .015 ? 1.4 : wind
  const far = useRef<HTMLDivElement>(null)
  const near = useRef<HTMLDivElement>(null)
  const animations = useRef<Animation[]>([])
  const control = useRef({ wind: drift, paused })
  const sync = useRef<() => void>(() => {})

  useEffect(() => {
    const layers = [far.current, near.current]
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    animations.current = layers.flatMap((layer, index) => {
      if (!layer || typeof layer.animate !== 'function') return []
      const animation = layer.animate(
        [{ transform: 'translate3d(0,0,0)' }, { transform: 'translate3d(-50%,0,0)' }],
        { duration: cycle, iterations: Infinity, easing: 'linear' },
      )
      animation.pause()
      // Start mid-cycle with enough whole cycles behind it for arbitrary reverse wind.
      animation.currentTime = cycle * (512.375 + index * .18)
      return [animation]
    })
    const update = () => {
      const { wind: currentWind, paused: blocked } = control.current
      const ratio = Number.isFinite(currentWind) ? Math.max(-3, Math.min(3, currentWind / 7)) : 0
      animations.current.forEach((animation, index) => {
        if (media.matches || blocked || document.hidden || Math.abs(ratio) < .002) {
          animation.pause()
          return
        }
        const rate = ratio * (index === 0 ? .35 : 1)
        if (animation.playbackRate !== rate) animation.updatePlaybackRate(rate)
        if (animation.playState !== 'running') animation.play()
      })
    }
    sync.current = update
    document.addEventListener('visibilitychange', update)
    media.addEventListener('change', update)
    update()
    return () => {
      document.removeEventListener('visibilitychange', update)
      media.removeEventListener('change', update)
      animations.current.forEach((animation) => animation.cancel())
      animations.current = []
      sync.current = () => {}
    }
  }, [])
  useEffect(() => {
    control.current = { wind: drift, paused }
    sync.current()
  }, [drift, paused])

  const wet = visual.kind === 'rain' || visual.kind === 'hail' || visual.kind === 'snow'
  const strength = Math.max(unit(cover), warm ? .52 : wet ? .6 : visual.kind === 'fog' ? .45 : 0)
  const light = visual.solar === 'night' ? 'moon' : 'sun'
  const showLight = !warm && !wet && visual.kind !== 'fog'
  return (
    <div className="wx-cloud-deck" aria-hidden="true"
      data-wx-bank={warm ? 'warm' : wet ? 'wet' : 'neutral'}
      data-wx-solar={visual.solar}
      style={{ '--wx-bank-opacity': strength, '--wx-light-opacity': showLight ? 1 - .78 * strength : 0 } as CSSProperties}>
      {showLight && <div className="wx-celestial" data-wx-light={light} />}
      <div className="wx-bank-window">
        <div className="wx-bank-track wx-bank-track--far" ref={far}><i /><i /></div>
        <div className="wx-bank-track wx-bank-track--near" ref={near}><i /><i /></div>
      </div>
    </div>
  )
}
