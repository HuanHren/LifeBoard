import { describe, expect, it } from 'vitest'
import { resolveEffectViewport, resolveEffectBackingScale, intersectEffectCards } from '@/modules/weather/effects/weatherEffectViewport'

describe('weather effect viewport geometry', () => {
  it('clips a tall region to the current visual viewport and reports a region-local offset', () => {
    const region = { left: 31, top: -614, right: 1110, bottom: 3070 }
    const visible = { left: 12, top: 22, right: 989, bottom: 720 }
    expect(resolveEffectViewport(region, visible, 1, 2)).toEqual({
      left: 31, top: 22, width: 958, height: 698, offsetX: -1, offsetY: 634,
    })
  })

  it('does not return a canvas rectangle for an offscreen region', () => {
    expect(resolveEffectViewport(
      { left: 12, top: 860, right: 399, bottom: 2420 },
      { left: 0, top: 0, right: 390, bottom: 844 },
    )).toBeNull()
  })

  it('filters invisible slabs without inventing cropped sides, bottoms, or roofs', () => {
    expect(intersectEffectCards(
      { left: 12, top: 200, width: 386, height: 420 },
      [
        { left: 4, top: 220, right: 173, bottom: 315 },
        { left: 200, top: 196, right: 414, bottom: 252 },
        { left: 200, top: 624, right: 340, bottom: 725 },
        { left: 404, top: 250, right: 460, bottom: 450 },
      ],
    )).toEqual([{ x: -8, y: 20, width: 169, height: 95 }, { x: 188, y: -4, width: 214, height: 56 }])
  })

  it('allows a fractional backing scale to enforce the pixel budget on large displays', () => {
    expect(resolveEffectBackingScale(960, 560, 3, 1.5)).toBe(1.5)
    const scale = resolveEffectBackingScale(4000, 2600, 2, 2, 3_500_000)
    expect(scale).toBeLessThan(1)
    expect(Math.floor(4000 * scale) * Math.floor(2600 * scale)).toBeLessThanOrEqual(3_500_000)
  })
})
