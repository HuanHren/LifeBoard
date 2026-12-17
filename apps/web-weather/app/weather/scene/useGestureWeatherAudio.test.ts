import { expect, it } from 'vitest'
import { weatherAudioMix, mayEnableWeatherAudio } from './useGestureWeatherAudio'

it('requires a visible active gesture when the platform reports activation', () => {
  expect(mayEnableWeatherAudio(false, 'visible', false)).toBe(false)
  expect(mayEnableWeatherAudio(false, 'hidden', true)).toBe(false)
  expect(mayEnableWeatherAudio(true, 'visible', true)).toBe(false)
  expect(mayEnableWeatherAudio(false, 'visible', true)).toBe(true)
})

it('creates quiet weather-dependent procedural levels and bounded stereo', () => {
  expect(weatherAudioMix(null, NaN)).toEqual({ precipitation: 0, windLevel: 0, pan: 0 })
  expect(weatherAudioMix({kind: 'rain', intensity: 'storm', thunder: true}, -9)).toMatchObject({ precipitation: .9, pan: -.8 })
  expect(weatherAudioMix({kind: 'snow', intensity: 'light', thunder: false}, 0).precipitation).toBeLessThan(.2)
  expect(weatherAudioMix({kind: 'clear', intensity: 'light', thunder: false}, 0).precipitation).toBe(0)
})
