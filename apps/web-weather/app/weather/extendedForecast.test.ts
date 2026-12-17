import { describe, expect, it } from 'vitest'
import { createLegacySnapshot } from '../../../../tests/weather-w3/fixtures'
import { weatherDisplayPayload } from '../../../../src/modules/weather/react/weatherModel'

describe('extended forecast display projection', () => {
  it('keeps the legacy four days and exposes up to 15 distinct dated provider rows without guessing', () => {
    const snapshot = createLegacySnapshot()
    snapshot.current = { ...snapshot.current, time: '2030-01-02T10:00' }
    const fixtureDay = snapshot.daily[0]!
    const dup = { ...fixtureDay, date: '2030-01-02' }
    snapshot.daily = [dup, dup, ...Array.from({ length: 20 }, (_, i) => ({
      ...fixtureDay, date: '2030-01-' + String(3 + i).padStart(2, '0'), precipitationProbabilityMax: null,
    }))]
    const { observation } = weatherDisplayPayload(snapshot, 'Synthetic')
    expect(observation.daily).toHaveLength(4)
    expect(observation.extendedDaily).toHaveLength(15)
    expect(new Set(observation.extendedDaily?.map(day => day.date)).size).toBe(15)
    expect(observation.extendedDaily?.[14]?.date).toBe('2030-01-16')
    expect(observation.extendedDaily?.[0]?.nightCondition).toBeUndefined()
    expect(observation.extendedDaily?.[1]?.precipitationProbability).toBeNull()
  })
})
