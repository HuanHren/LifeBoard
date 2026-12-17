import { describe, expect, it } from 'vitest'
import { rasterizeProceduralWeatherTile } from '../../src/modules/weather/react/scene/proceduralAssets'

const width = 130
const height = 75
const field = (kind: 'cloud' | 'fog', variant: number, seed = 31) =>
  rasterizeProceduralWeatherTile(kind, variant, 'bright', seed, width, height)
const locate = (pixels: Uint8ClampedArray, x: number, y: number, channel = 3) =>
  pixels[(y * width + x) * 4 + channel]!
const mean = (pixels: Uint8ClampedArray, channel: number, ux0: number, uy0: number, ux1: number, uy1: number) => {
  let sum = 0, count = 0
  for (let y = Math.floor(uy0 * height); y < Math.floor(uy1 * height); y++) {
    for (let x = Math.floor(ux0 * width); x < Math.floor(ux1 * width); x++) {
      sum += locate(pixels, x, y, channel)
      count++
    }
  }
  return sum / count
}

describe('original procedural sky and fog textures', () => {
  it('makes two continuous tileable cloud banks with opposite values and feathered lower lips', () => {
    const bright = field('cloud', 0), dark = field('cloud', 1)
    expect(mean(bright, 0, 0, 0, 1, 0.4)).toBeGreaterThan(220)
    expect(mean(dark, 0, 0, 0, 1, 0.4)).toBeLessThan(55)
    for (const tile of [bright, dark]) {
      expect(mean(tile, 3, 0, 0.03, 1, 0.4)).toBeGreaterThan(150)
      expect(mean(tile, 3, 0, 0.85, 1, 1)).toBeLessThan(45)
      for (let y = 0; y < height; y++) expect(locate(tile, 0, y)).toBe(locate(tile, width - 1, y))
    }
  })

  it('makes sparse asymmetric wisps rather than a third continuous wall', () => {
    const wisps = field('cloud', 2)
    expect(mean(wisps, 3, 0.52, 0.15, 1, 0.9)).toBeGreaterThan(28)
    expect(mean(wisps, 3, 0.0, 0.0, 0.42, 1)).toBeLessThan(10)
    expect(mean(wisps, 3, 0, 0, 1, 1)).toBeLessThan(75)
  })

  it('makes a turbulent grey base and the same pale alpha fog for both drifting layers', () => {
    const base = field('fog', 0), mask = field('fog', 1)
    expect(mean(base, 3, 0, 0, 1, 1)).toBe(255)
    expect(mean(base, 0, 0, 0, 1, 0.32)).toBeLessThan(mean(base, 0, 0, 0.6, 1, 0.85))
    expect(mean(mask, 3, 0.2, 0.3, 0.8, 0.8)).toBeGreaterThan(60)
    expect(mean(mask, 3, 0, 0, 1, 0.08)).toBeLessThan(25)
    expect(mask).toEqual(field('fog', 2))
  })

  it('is deterministic in one style/seed but produces original variation across seeds', () => {
    expect(field('cloud', 0)).toEqual(field('cloud', 0))
    expect(field('cloud', 0, 19)).not.toEqual(field('cloud', 0))
    expect(rasterizeProceduralWeatherTile('cloud', 0, 'night', 31, width, height)).not.toEqual(field('cloud', 0))
  })
})
