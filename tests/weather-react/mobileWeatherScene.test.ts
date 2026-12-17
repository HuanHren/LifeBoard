import { describe, expect, it } from 'vitest'
import { mobileRainCloudStrength } from '@/modules/weather/react/scene/sceneAtmosphere'

describe('mobile upper rain cloud bank', () => {
  it('preserves original desktop and dry scenes', () => {
    expect(mobileRainCloudStrength(1440, 'rainy', .6)).toBe(0)
    expect(mobileRainCloudStrength(390, 'cloudy', .6)).toBe(0)
    expect(mobileRainCloudStrength(390, 'rainy', 0)).toBe(0)
  })

  it('uses actual cloud cover to softly deepen the upper mobile rain/hail sky only', () => {
    const light = mobileRainCloudStrength(390, 'rainy', .25)
    const dense = mobileRainCloudStrength(390, 'rainy', .85)
    expect(light).toBeGreaterThan(0)
    expect(dense).toBeGreaterThan(light)
    expect(mobileRainCloudStrength(390, 'hail', 1)).toBeLessThan(.24)
  })
})
