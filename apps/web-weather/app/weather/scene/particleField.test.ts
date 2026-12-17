import { describe, expect, it } from 'vitest'
import { atmosphereMoteRadius, backgroundParticleOpacity, createParticleField, groundSplashLifetime, particleBudget, rainAngle } from './particleField'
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

  it('keeps air haze like fine backlit dust and rain in three restrained depth bands', () => {
    expect(atmosphereMoteRadius('haze', 1)).toBeLessThan(3)
    expect(atmosphereMoteRadius('fog', 1)).toBeLessThan(4)
    const rain = [0, 1, 2].map(bucket => backgroundParticleOpacity('rain', bucket))
    expect(rain[0]).toBeLessThan(rain[1]!)
    expect(rain[1]).toBeLessThan(rain[2]!)
    expect(rain[2]).toBeLessThan(.36)
    expect(backgroundParticleOpacity('haze', 2)).toBeLessThan(.1)
    expect(groundSplashLifetime(0)).toBeCloseTo(.20)
    expect(groundSplashLifetime(1)).toBeCloseTo(.35)
  })
})
