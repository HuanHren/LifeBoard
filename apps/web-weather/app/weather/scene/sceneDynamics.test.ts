import { describe, expect, it } from 'vitest'
import { blendProgress, createQualityMeter, sceneBacking, sceneScroll, sceneStep } from './sceneDynamics'

describe('weather scene clock and budgets', () => {
  it('caps simulation steps and treats non-monotonic or missing timestamps as a fresh frame', () => {
    expect(sceneStep(1000, 2000)).toBe(.05)
    expect(sceneStep(2000, 1000)).toBe(0)
    expect(sceneStep(undefined, 1000)).toBe(1 / 60)
  })
  it('limits high tier to 2x and low tier to 1.5x without CSS size changes', () => {
    expect(sceneBacking(390, 844, 3, true)).toEqual({ width: 585, height: 1266, scale: 1.5 })
    expect(sceneBacking(1920, 1080, 2.5, false)).toEqual({ width: 3840, height: 2160, scale: 2 })
  })
  it('reduces only after 30 slow samples and recovers only after sustained headroom', () => {
    const meter = createQualityMeter()
    for (let i = 0; i < 29; i++) expect(meter.push(36)).toBe(false)
    expect(meter.push(36)).toBe(true)
    for (let i = 0; i < 89; i++) expect(meter.push(16)).toBe(true)
    expect(meter.push(16)).toBe(false)
  })
  it('uses paired 800ms ease-in-out fade and clamps overscroll', () => {
    expect(blendProgress(200)).toBe(.125)
    expect(blendProgress(400)).toBe(.5)
    expect(blendProgress(600)).toBe(.875)
    expect(blendProgress(900)).toBe(1)
    expect(sceneScroll(-50)).toEqual({ scrim: .04, heroOpacity: 1, heroY: 0, barOpacity: 0 })
    expect(sceneScroll(110)).toMatchObject({ scrim: .25, barOpacity: 0, heroY: -19.8 })
    expect(sceneScroll(260)).toMatchObject({ scrim: .46, heroOpacity: 0, barOpacity: 1 })
  })
})
