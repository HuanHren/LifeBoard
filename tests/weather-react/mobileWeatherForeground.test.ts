import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../../src/modules/weather/react/weatherTypes'
import {
  collideForegroundTop, foregroundParcelCount, measureForegroundBacking, projectForegroundBead,
} from '../../src/modules/weather/react/scene/mobileWeatherForeground'

describe('foreground particles at real mobile card geometry', () => {
  it('finds the true first crossed roof rather than an occluded or phantom screen edge', () => {
    const cards = [
      { width: 140, height: 25, x: 25, y: 87, kind: 'button' as const },
      { width: 220, height: 42, x: 15, y: 40, kind: 'card' as const },
      { width: 260, height: 80, x: 0, y: -25, kind: 'card' as const },
    ]
    const hit = collideForegroundTop({ x: 30, y: 12 }, { x: 41, y: 120 }, cards)
    expect(hit?.card).toBe(cards[1])
    expect(hit?.y).toBe(40)
    expect(hit?.x).toBeCloseTo(32.85)
    expect(collideForegroundTop({ x: 3, y: 45 }, { x: 78, y: 50 }, cards)).toBeNull()
    expect(collideForegroundTop({ x: 40, y: 120 }, { x: 40, y: 40 }, cards)).toBeNull()
  })

  it('keeps a bead attached as the same card scrolls and resizes', () => {
    const initial = { x: 15, y: 300, width: 210, height: 90 }
    expect(projectForegroundBead(initial, .7, .25)).toEqual({ x: 162, y: 322.5 })
    expect(projectForegroundBead({ ...initial, y: 47, width: 280 }, .7, .25)).toEqual({ x: 211, y: 69.5 })
  })

  it('runs only eligible colored precipitation with a bounded mobile count', () => {
    expect(foregroundParcelCount('sunny', DEFAULT_CONFIG)).toBe(0)
    expect(foregroundParcelCount('foggy', DEFAULT_CONFIG)).toBe(0)
    expect(foregroundParcelCount('rainy', { ...DEFAULT_CONFIG, particleCount: 0 })).toBe(0)
    expect(foregroundParcelCount('rainy', DEFAULT_CONFIG)).toBeGreaterThan(12)
    expect(foregroundParcelCount('icy', DEFAULT_CONFIG)).toBeGreaterThan(0)
    expect(foregroundParcelCount('hail', { ...DEFAULT_CONFIG, particleCount: 0, hailCount: 20 })).toBeGreaterThan(0)
    expect(foregroundParcelCount('snowy', { ...DEFAULT_CONFIG, particleCount: 5000 })).toBeLessThanOrEqual(60)
  })

  it('never allocates a full uncapped three-DPR mobile buffer', () => {
    expect(measureForegroundBacking(390, 844, 3)).toEqual({ width: 585, height: 1266 })
    const huge = measureForegroundBacking(800, 3200, 3)
    expect(huge.width * huge.height).toBeLessThanOrEqual(1_350_000)
    expect(measureForegroundBacking(0, 0, 3)).toEqual({ width: 1, height: 1 })
  })
})
