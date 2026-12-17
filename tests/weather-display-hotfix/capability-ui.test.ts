import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { adaptLegacyWeatherSnapshot, adaptProviderSnapshotForDisplay } from '@/modules/weather/providers/weatherSnapshotAdapters'
import { createLegacySnapshot } from '../weather-w3/fixtures'

const hourlySource = readFileSync(new URL('../../src/modules/weather/components/HourlyForecastStrip.vue', import.meta.url), 'utf8')
const dailySource = readFileSync(new URL('../../src/modules/weather/components/DailyForecastStrip.vue', import.meta.url), 'utf8')
const precipitationSource = readFileSync(new URL('../../src/modules/weather/components/PrecipitationTimeline.vue', import.meta.url), 'utf8')

describe('capability-aware forecast rendering', () => {
  it('keeps hourly wind conditional and moves optional precipitation to its own real card without duplication', () => {
    expect(hourlySource).toContain('v-if="item.windSpeed !== null"')
    expect(hourlySource).toContain('formatWind(item.windSpeed, units.windSpeed)')
    expect(hourlySource).not.toMatch(/item\.precipitation(?:Probability)?\b/)
    expect(precipitationSource).toContain('data-weather-collider="precipitation-timeline"')
    expect(precipitationSource).toContain('v-if="hasUsableData"')
    expect(precipitationSource).toContain('Number.isFinite(item.precipitationProbability) || Number.isFinite(item.precipitation)')
    expect(precipitationSource).toContain('v-if="item.precipitationProbability !== null"')
    expect(precipitationSource).toContain('chance: formatPercentage(item.precipitationProbability)')
    expect(precipitationSource).toContain('amount: formatPrecipitation(item.precipitation, units.precipitation)')
    for (const source of [hourlySource, precipitationSource]) {
      expect(source).not.toMatch(/provider\s*===\s*['"]xiaomi/)
    }
  })

  it('hides unsupported daily probability and gust rows independently', () => {
    expect(dailySource).toContain('item.precipitationProbabilityMax !== null || item.windGustsMax !== null')
    expect(dailySource).toContain('v-if="item.precipitationProbabilityMax !== null"')
    expect(dailySource).toContain('v-if="item.windGustsMax !== null"')
    expect(dailySource).not.toMatch(/provider\s*===\s*['"]xiaomi/)
  })

  it('keeps representative Open-Meteo display data unchanged', () => {
    const legacy = createLegacySnapshot()
    expect(adaptProviderSnapshotForDisplay(adaptLegacyWeatherSnapshot(legacy))).toEqual(legacy)
  })
})
