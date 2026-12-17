import { describe, expect, it } from 'vitest'
import { createParticleField, particleBudget, rainAngle } from './particleField'
describe('bounded M2 particle field', () => {
  it('matches the phone budget, scales by area, and caps storm', () => {
    expect(particleBudget('rain','light',390,844)).toBe(90)
    expect(particleBudget('rain','moderate',390,844,.65)).toBe(124)
    expect(particleBudget('rain','storm',8000,8000)).toBe(650)
    expect(particleBudget('snow','heavy',8000,8000)).toBe(520)
    expect(particleBudget('clear','light',390,844)).toBe(0)
    expect(rainAngle(1e5,'heavy')).toBeCloseTo(28 * Math.PI / 180)
    expect(rainAngle(-10,'moderate')).toBeLessThan(0)
  })
  it('keeps finite counts across settling, transition and resize', () => {
    const field = createParticleField(1)
    field.resize(390,844)
    const input = { intensity:'heavy', wind:10, temperature:-8, ratio:1 } as const
    for(let i=0;i<200;i++) field.step(1/60,{...input,kind:'snow'})
    expect(field.count).toBe(260)
    expect(field.accumulated).toBeGreaterThan(0)
    expect(field.accumulated).toBeLessThanOrEqual(500)
    field.step(.1,{...input,kind:'clear'})
    expect(field.count).toBe(0)
    field.clear()
    expect(field.accumulated).toBe(0)
  })
})
