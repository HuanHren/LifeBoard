<script lang="ts">
import type { WeatherEffectsConfig as LabSavedConfig } from './weatherEffectTypes'

type LabMode = 'forecast' | 'preview'
type LabQuality = 'auto' | 'low' | 'medium' | 'high' | 'off'
interface LabMemory {
  mode: LabMode
  scenario: string
  intensity: number
  overrides: Partial<LabSavedConfig>
  quality: LabQuality
}

// This document's lifetime only. Never retain location, forecast, audio authorization,
// ongoing accumulated material, or any browser storage changes across route navigation.
let labMemory: LabMemory | undefined
</script>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, shallowRef, useTemplateRef, watch } from 'vue'
import { useI18n } from '@/i18n/useI18n'
import type { WeatherSnapshot } from '@/modules/weather/types/weather'
import { createWeatherEffectSimulation } from './weatherEffectSimulation'
import { createWeatherEffectRenderer } from './weatherEffectRenderer'
import { weatherEffectFromForecast, makeWeatherEffectPreset, withWeatherEffectsConfig } from './normalizeWeatherEffects'
import { WEATHER_EFFECT_TYPES, type WeatherEffectType, type WeatherEffectsConfig } from './weatherEffectTypes'
import { intersectEffectCards, resolveEffectBackingScale, resolveEffectViewport } from './weatherEffectViewport'
import { useWeatherEffectAudio } from './useWeatherThunderAudio'
import { hasWeatherEffectMotion } from './weatherEffectLifecycle'

const props = withDefaults(defineProps<{ forecast: WeatherSnapshot | null; active?: boolean }>(), { active: true })
const emit = defineEmits<{ skyTone: [tone: 'day' | 'night' | 'storm'] }>()
const { t } = useI18n()
const mode = shallowRef<LabMode>(labMemory?.mode ?? 'forecast')
const previewPresets = {
  'few-clouds': { type: 'partly-cloudy', intensity: 23, appearance: { cloudCover: 0.23, cloudDensity: 0.24, windSpeed: 0.09 } },
  cloudy: { type: 'partly-cloudy', intensity: 55, appearance: { cloudCover: 0.72, cloudDensity: 0.62, windSpeed: 0.2 } },
  'rain-light': { type: 'rain', intensity: 23, appearance: { cloudCover: 0.52, cloudDensity: 0.44, windSpeed: 0.13, visibility: 0.86 } },
  'rain-moderate': { type: 'rain', intensity: 55, appearance: { cloudCover: 0.7, cloudDensity: 0.62, windSpeed: 0.26, visibility: 0.62 } },
  'rain-heavy': { type: 'rain', intensity: 80, appearance: { cloudCover: 0.86, cloudDensity: 0.80, windSpeed: 0.45, visibility: 0.38 } },
  'rain-torrential': { type: 'rain', intensity: 100, appearance: { cloudCover: 0.98, cloudDensity: 0.92, windSpeed: 0.66, visibility: 0.16 } },
  'snow-light': { type: 'snow', intensity: 23, appearance: { cloudCover: 0.57, cloudDensity: 0.48, windSpeed: 0.12, visibility: 0.8, temperature: -3 } },
  'snow-heavy': { type: 'snow', intensity: 80, appearance: { cloudCover: 0.84, cloudDensity: 0.75, windSpeed: 0.28, visibility: 0.4, temperature: -7 } },
  blizzard: { type: 'snow', intensity: 100, appearance: { cloudCover: 0.96, cloudDensity: 0.88, windSpeed: 0.85, windDirection: 265, visibility: 0.08, temperature: -12 } },
} as const satisfies Record<string, { type: WeatherEffectType; intensity: number; appearance: Partial<WeatherEffectsConfig> }>
type NamedPreviewPreset = keyof typeof previewPresets
type PreviewScenario = WeatherEffectType | 'clear-night' | NamedPreviewPreset
const scenarios = ['clear', 'clear-night', ...WEATHER_EFFECT_TYPES.filter(type => type !== 'clear'),
  ...Object.keys(previewPresets) as NamedPreviewPreset[]] as const
const scenario = shallowRef<PreviewScenario>(scenarios.find((item) => item === labMemory?.scenario) ?? 'rain')
function isNamedPreviewPreset(value: PreviewScenario): value is NamedPreviewPreset {
  return Object.hasOwn(previewPresets, value)
}
const previewOverrides = shallowRef<Partial<WeatherEffectsConfig>>({ ...labMemory?.overrides })
const scalarControls = ['cloudCover', 'cloudDensity', 'rainRate', 'snowRate', 'hailRate', 'windSpeed', 'windDirection',
  'fogDensity', 'dustRate', 'thunderProbability', 'visibility', 'temperature'] as const
const intensity = shallowRef(labMemory?.intensity ?? 65)
const quality = shallowRef<LabQuality>(labMemory?.quality ?? 'auto')
const canvasUnavailable = shallowRef(false)
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const drainButton = useTemplateRef<HTMLButtonElement>('drainButton')
const effectiveWeather = computed(() => {
  if (mode.value !== 'preview') return weatherEffectFromForecast(props.active ? props.forecast : null)
  const choice = scenario.value
  const preset = makeWeatherEffectPreset(choice === 'clear-night' ? 'clear' : isNamedPreviewPreset(choice) ? previewPresets[choice].type : choice, intensity.value / 100)
  return withWeatherEffectsConfig(preset, {
    ...(choice === 'clear-night' ? { isNight: true } : isNamedPreviewPreset(choice) ? previewPresets[choice].appearance : {}),
    ...previewOverrides.value,
  })
})
const previewValues = computed(() => mode.value === 'preview' ? effectiveWeather.value.appearance : undefined)

function sliderUnit(key: typeof scalarControls[number]) {
  return key === 'windDirection' ? '°' : key === 'temperature' ? ' °C' : '%'
}
function sliderValue(key: typeof scalarControls[number]) {
  const raw = previewValues.value?.[key] ?? 0
  return Math.round(key === 'windDirection' || key === 'temperature' ? raw : raw * 100)
}
function changeSlider(key: typeof scalarControls[number], event: Event) {
  const value = (event.currentTarget as HTMLInputElement).valueAsNumber
  if (!Number.isFinite(value)) return
  previewOverrides.value = {
    ...previewOverrides.value,
    [key]: key === 'windDirection' || key === 'temperature' ? value : value / 100,
  }
}
function changePreviewNight(event: Event) {
  previewOverrides.value = { ...previewOverrides.value, isNight: (event.currentTarget as HTMLInputElement).checked }
}
function resetPreviewOverrides() {
  previewOverrides.value = {}
}

function applyPreviewPreset() {
  resetPreviewOverrides()
  if (isNamedPreviewPreset(scenario.value)) intensity.value = previewPresets[scenario.value].intensity
}
const reducedMotion = shallowRef(false)
const forcedColors = shallowRef(false)
const visible = shallowRef(false)
const drainReady = shallowRef(false)
const draining = shallowRef(false)
const hasAccumulation = shallowRef(false)
const actionStatus = shallowRef<'none' | 'reset' | 'open' | 'closed' | 'finished'>('none')
const audio = useWeatherEffectAudio()
const soundEnabled = audio.enabled
const soundUnavailable = audio.unavailable
const canInteract = computed(() => mode.value === 'preview' || Boolean(props.forecast && props.active))
const staticOnly = computed(() => quality.value === 'off' || canvasUnavailable.value || forcedColors.value)
const canStartAudio = computed(() => canInteract.value && !reducedMotion.value && !staticOnly.value && visible.value)
const liveStatus = computed(() => {
  if (!canInteract.value) return t('weather.effects.noData')
  if (actionStatus.value !== 'none') return t(`weather.effects.status.${actionStatus.value}`)
  if (draining.value) return t('weather.effects.status.open')
  return t(drainReady.value ? 'weather.effects.status.ready' : 'weather.effects.status.wait')
})
const qaEnabled = typeof window !== 'undefined' && ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname) &&
  (import.meta.env.DEV || import.meta.env.VITE_ENABLE_WEATHER_EFFECTS_QA === 'true') &&
  new URLSearchParams(location.search).get('weatherEffectsQA') === '1'
const seed = qaEnabled ? 0x75686231 : globalThis.crypto?.getRandomValues(new Uint32Array(1))[0]
const simulation = createWeatherEffectSimulation(seed)
let qaPaused = false
const renderer = createWeatherEffectRenderer()
const { state } = simulation
// Avoid making particle and collision arrays reactive: publishing only action-state
// transitions keeps input focus and screen-reader announcements stable at 60Hz.
function syncControls() {
  const wasDraining = draining.value
  draining.value = state.draining
  hasAccumulation.value = state.waterLevel > 0.08 || state.snowLevel > 0.08 || state.dustLevel > 0.004
  drainReady.value = state.hasDrainable
  if (wasDraining && !draining.value && actionStatus.value === 'open') actionStatus.value = 'finished'
  if (drainReady.value && (actionStatus.value === 'reset' || actionStatus.value === 'finished')) actionStatus.value = 'none'
}

let region: HTMLElement | null = null
let context: CanvasRenderingContext2D | null = null
let resizeObserver: ResizeObserver | null = null
let intersectionObserver: IntersectionObserver | null = null
let mutationObserver: MutationObserver | null = null
let prefersReduced: MediaQueryList | null = null
let prefersForcedColors: MediaQueryList | null = null
let viewport: VisualViewport | null | undefined
let activeFrame: number | null = null
let previousTime: number | null = null
let lastAnimationFrameTime: number | null = null
let lastLight = 0
let onScreen = false
let measured = false
let geometryDirty = true
let colliderListDirty = true
let geometryKey = ''
let geometryStamp = ''
let scenarioDirty = true
let transitionTail = 0
let frameCount = 0
let geometryMeasures = 0
let colliderSequence = 0
const ids = new WeakMap<HTMLElement, string>()
const observed = new Set<HTMLElement>()
const enabledQuality = () => quality.value === 'auto' || quality.value === 'off'
  ? (state.width < 640 ? 'medium' : 'high') : quality.value

function cardId(card: HTMLElement) {
  const declaredId = card.getAttribute('data-weather-collider')?.trim()
  if (declaredId) return declaredId
  let id = ids.get(card)
  if (id === undefined) {
    id = `collider-${++colliderSequence}`
    ids.set(card, id)
  }
  return id
}

function refreshColliders() {
  if (!region) return
  const next = new Set(region.querySelectorAll<HTMLElement>('[data-weather-collider]'))
  for (const card of observed) {
    if (next.has(card)) continue
    resizeObserver?.unobserve(card)
    observed.delete(card)
  }
  for (const card of next) {
    if (observed.has(card)) continue
    observed.add(card)
    resizeObserver?.observe(card)
  }
}

function readGeometry(regionElement: HTMLElement) {
  const rect = regionElement.getBoundingClientRect()
  const left = viewport?.offsetLeft ?? 0
  const top = viewport?.offsetTop ?? 0
  const width = viewport?.width ?? document.documentElement.clientWidth
  const height = viewport?.height ?? document.documentElement.clientHeight
  const visualBounds = { left, top, right: left + width, bottom: top + height }
  // A browser can commit scrolling, zoom, or a layout move before its corresponding observer/event.
  // This inexpensive stamp reads one rect up front; measure all colliders only when needed.
  const stamp = [window.scrollX, window.scrollY, left, top, width, height, window.devicePixelRatio,
    rect.left, rect.top, rect.right, rect.bottom, regionElement.clientLeft, regionElement.clientTop].join(',')
  return { rect, visualBounds, stamp }
}

function measure(geometry: ReturnType<typeof readGeometry>) {
  const element = canvas.value
  if (!region || !element) return
  const { rect, visualBounds, stamp } = geometry
  geometryDirty = false
  geometryStamp = stamp
  geometryMeasures += 1
  if (colliderListDirty) {
    refreshColliders()
    colliderListDirty = false
  }
  const view = resolveEffectViewport(rect, visualBounds, region.clientLeft, region.clientTop)
  measured = Boolean(view)
  if (!view) {
    element.style.visibility = 'hidden'
    return
  }
  const { width, height, offsetX, offsetY } = view
  // Measure DOM before mutating the overlay. Collider extents belong to the source elements;
  // only their visibility is intersected. The Canvas itself is clipped, not these edges.
  const colliders = [...observed].flatMap((card) => {
    const area = intersectEffectCards(view, [card.getBoundingClientRect()])[0]
    return area ? [{ id: cardId(card), ...area }] : []
  })
  const transform = `translate(${offsetX}px, ${offsetY}px)`
  if (element.style.transform !== transform) element.style.transform = transform
  if (element.style.width !== `${width}px`) element.style.width = `${width}px`
  if (element.style.height !== `${height}px`) element.style.height = `${height}px`
  if (element.style.visibility) element.style.visibility = ''
  const cap = quality.value === 'low' ? 1 : quality.value === 'medium' || (quality.value === 'auto' && width < 640) ? 1.35 : 1.65
  const scale = resolveEffectBackingScale(width, height, window.devicePixelRatio, cap)
  const backingWidth = Math.max(1, Math.floor(width * scale))
  const backingHeight = Math.max(1, Math.floor(height * scale))
  if (element.width !== backingWidth) element.width = backingWidth
  if (element.height !== backingHeight) element.height = backingHeight

  const nextKey = JSON.stringify([width, height, ...colliders.map((card) =>
    [card.id, card.x, card.y, card.width, card.height])])
  if (nextKey !== geometryKey) {
    if ((width < 640) !== (state.width < 640)) scenarioDirty = true // responsive auto quality
    simulation.resize(width, height, colliders)
    geometryKey = nextKey
  }
  if (state.draining || state.drainStrength > 0) syncDrainAnchor(view.left)
}

function syncDrainAnchor(layerLeft?: number) {
  const left = layerLeft ?? canvas.value?.getBoundingClientRect().left
  const button = drainButton.value?.getBoundingClientRect()
  if (left !== undefined && button) simulation.setDrainAnchor(button.left + button.width / 2 - left)
}

function draw() {
  const element = canvas.value
  if (!context || !element || !measured || state.width <= 0 || state.height <= 0) return
  context.setTransform(element.width / state.width, 0, 0, element.height / state.height, 0, 0)
  renderer.render(context, state)
}

function mayDraw() {
  return region !== null && context !== null && onScreen && document.visibilityState === 'visible' && !staticOnly.value
}

function syncVisible() {
  visible.value = region !== null && onScreen && document.visibilityState === 'visible'
  audio.setAllowed(canStartAudio.value)
}

function mayAnimate() {
  if (!canInteract.value || reducedMotion.value || qaPaused) return false
  return hasWeatherEffectMotion({
    weather: state.weather,
    draining: state.draining,
    drainStrength: state.drainStrength,
    motionTail: transitionTail,
    hasAccumulation: hasAccumulation.value,
    hasTransient: state.particles.length > 0 || state.ripples.length > 0 ||
      state.strikes.length > 0 || state.fractures.length > 0 || state.beads.length > 0 ||
      state.snowDrifts.length > 0 || state.hailstones.length > 0 || state.dustDeposits.length > 0,
  })
}

function schedule() {
  if (activeFrame !== null || !mayDraw()) return
  activeFrame = requestAnimationFrame(frame)
}

function cancelFrame() {
  if (activeFrame !== null) cancelAnimationFrame(activeFrame)
  activeFrame = null
  previousTime = null
}

function step(seconds: number, withAudio: boolean) {
  simulation.step(seconds)
  transitionTail = Math.max(0, transitionTail - seconds)
  if (withAudio && state.lightningCount > lastLight) audio.playThunder()
  lastLight = state.lightningCount
}

function refresh(forceGeometry = false) {
  if (region) {
    const geometry = readGeometry(region)
    if (forceGeometry) colliderListDirty = true
    if (forceGeometry || geometryDirty || geometry.stamp !== geometryStamp) measure(geometry)
  }
  if (scenarioDirty) {
    simulation.setWeather(effectiveWeather.value, reducedMotion.value, enabledQuality())
    // Let a returning clear sky settle, rather than freezing its crossfade midway.
    transitionTail = reducedMotion.value ? 0 : 1.35
    scenarioDirty = false
  }
}

function frame(time: number) {
  activeFrame = null
  if (!mayDraw()) {
    previousTime = null
    return
  }
  // A repeated RAF timestamp cannot advance or repaint this canvas. Keep any
  // pending geometry/scenario work for the next animation timestamp instead.
  if (time === lastAnimationFrameTime) {
    schedule()
    return
  }
  lastAnimationFrameTime = time
  frameCount += 1
  refresh()
  if (measured && mayAnimate()) {
    if (previousTime !== null) step(Math.max(0, Math.min((time - previousTime) / 1000, 0.04)), true)
    previousTime = time
  } else {
    previousTime = null
  }
  syncControls()
  draw()
  if (measured && mayAnimate()) schedule()
}

function requestGeometry() {
  geometryDirty = true
  schedule()
}

function handleVisibility() {
  syncVisible()
  if (mayDraw()) requestGeometry()
  else cancelFrame()
}

function handlePreferences() {
  reducedMotion.value = prefersReduced?.matches ?? false
  forcedColors.value = prefersForcedColors?.matches ?? false
  if (!mayDraw()) cancelFrame()
  handleVisibility()
}

function switchDrain() {
  if (!canInteract.value || staticOnly.value || (!drainReady.value && !draining.value)) return
  refresh(true)
  syncDrainAnchor()
  if (reducedMotion.value || forcedColors.value) {
    simulation.clearAccumulations()
    actionStatus.value = 'finished'
    syncControls()
    schedule()
    return
  }
  const wasDraining = state.draining
  simulation.toggleDrain()
  actionStatus.value = state.draining ? 'open' : wasDraining ? 'closed' : 'none'
  syncControls()
  schedule()
}

function reset() {
  simulation.clearAccumulations()
  actionStatus.value = 'reset'
  syncControls()
  schedule()
}

function changeSound(event: Event) {
  const checkbox = event.currentTarget as HTMLInputElement
  audio.toggleFromGesture(checkbox.checked)
  checkbox.checked = soundEnabled.value
}

function switchedForecastMode() {
  qaPaused = false
  simulation.clearAccumulations()
  actionStatus.value = 'none'
  syncControls()
}

watch(mode, switchedForecastMode, { flush: 'sync' })
watch(scenario, applyPreviewPreset, { flush: 'sync' })
watch(effectiveWeather, (effect) => {
  const config = effect.appearance
  audio.setAtmosphere(config?.rainRate ?? effect.rainRate / 30, Math.max(0, (config?.windSpeed ?? effect.windSpeed / 28) - 0.14))
  emit('skyTone', config?.isNight ? 'night' : ['rain', 'thunderstorm', 'hail', 'sleet'].includes(effect.type) ? 'storm' : 'day')
}, { immediate: true })
watch([effectiveWeather, activeFlag, reducedMotion], () => {
  scenarioDirty = true
  if (!canInteract.value) {
    simulation.clearAccumulations()
    syncControls()
  }
  syncVisible()
  schedule()
})
function activeFlag() { return props.active }
watch(quality, () => {
  scenarioDirty = true
  if (staticOnly.value) cancelFrame()
  syncVisible()
  requestGeometry()
})

function inspectQa() {
  return {
    mode: mode.value, frames: frameCount, running: activeFrame !== null, geometryMeasures,
    width: state.width, height: state.height, cardCount: state.cards.length,
    visible: visible.value, reducedMotion: reducedMotion.value, soundEnabled: soundEnabled.value,
    ...(mode.value === 'preview' ? {
      cards: state.cards.map(({ id, x, y, width, height }) => ({ id, x, y, width, height })),
      type: state.weather.type, appearance: state.weather.appearance,
      elapsedSeconds: state.elapsedSeconds, fog: state.fog, thunderFlash: state.thunderFlash,
      particles: state.particles.reduce<Record<string, number>>((counts, particle) => {
        counts[particle.kind] = (counts[particle.kind] ?? 0) + 1
        return counts
      }, {}),
      waterLevel: state.waterLevel, snowLevel: state.snowLevel, dustLevel: state.dustLevel,
      draining: state.draining, drainStrength: state.drainStrength, drainX: state.drainX, drainY: state.drainY,
      lightningCount: state.lightningCount, cardHits: { ...state.cardHits },
      snowPacks: state.snowPacks.map(({ cardId, heights }) => ({ cardId, heights: [...heights] })),
      strikes: state.strikes.map(({ cardId }) => ({ cardId })),
      fractures: state.fractures.map(({ cardId }) => ({ cardId })),
      beads: state.beads.map(({ cardId }) => ({ cardId })),
      snowDrifts: state.snowDrifts.map(({ cardId }) => ({ cardId })),
      hailstones: state.hailstones.map(({ cardId }) => ({ cardId })),
      dustDeposits: state.dustDeposits.map(({ cardId }) => ({ cardId })),
    } : {}),
  }
}

function advanceQa(seconds: number) {
  if (mode.value !== 'preview' || !mayDraw() || !Number.isFinite(seconds)) return inspectQa()
  refresh(true)
  // Fixed steps and bounded loop; never processes real weather or makes sound.
  const steps = Math.round(Math.max(0, Math.min(60, seconds)) * 30)
  if (measured) for (let i = 0; i < steps; i++) step(1 / 30, false)
  syncControls()
  draw()
  return inspectQa()
}

function pauseQa(paused: boolean) {
  if (mode.value !== 'preview') return inspectQa()
  qaPaused = paused === true
  previousTime = null
  schedule()
  return inspectQa()
}

function catchUpQa() {
  if (mode.value !== 'preview' || !mayDraw()) return inspectQa()
  refresh(true)
  syncControls()
  draw()
  return inspectQa()
}

const qa = { inspect: inspectQa, catchUp: catchUpQa, advance: advanceQa, pause: pauseQa }
type QaWindow = Window & { __lifeBoardWeatherEffectsQA?: typeof qa }
let flags: QaWindow | null = null
onMounted(() => {
  const element = canvas.value
  region = element?.closest<HTMLElement>('[data-weather-effects-region]') ?? null
  if (!element || !region) return
  try { context = element.getContext('2d') } catch { context = null }
  canvasUnavailable.value = context === null
  if (!context) return
  prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)')
  prefersForcedColors = window.matchMedia('(forced-colors: active)')
  viewport = window.visualViewport
  prefersReduced.addEventListener('change', handlePreferences)
  prefersForcedColors.addEventListener('change', handlePreferences)
  window.addEventListener('resize', requestGeometry, { passive: true })
  window.addEventListener('orientationchange', requestGeometry, { passive: true })
  window.addEventListener('scroll', requestGeometry, { passive: true, capture: true })
  viewport?.addEventListener('scroll', requestGeometry, { passive: true })
  viewport?.addEventListener('resize', requestGeometry, { passive: true })
  document.addEventListener('visibilitychange', handleVisibility)
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(requestGeometry)
    resizeObserver.observe(region)
  }
  if (typeof MutationObserver !== 'undefined') {
    mutationObserver = new MutationObserver((records) => {
      const selectors = '[data-weather-collider]'
      let needsGeometry = false
      for (const record of records) {
        if (record.target === element) continue // Never respond to the overlay's own backing updates.
        if (record.type === 'attributes') {
          if (record.attributeName === 'data-weather-collider') colliderListDirty = true
          needsGeometry = true
        } else if ([...record.addedNodes, ...record.removedNodes].some((node) =>
          node instanceof Element && (node.matches(selectors) || node.querySelector(selectors)))) {
          colliderListDirty = true
          needsGeometry = true
        }
      }
      if (needsGeometry) requestGeometry()
    })
    mutationObserver.observe(region, {
      childList: true, subtree: true, attributes: true,
      attributeFilter: ['data-weather-collider', 'class', 'style', 'open', 'hidden'],
    })
  }
  if (typeof IntersectionObserver !== 'undefined') {
    intersectionObserver = new IntersectionObserver(([entry]) => {
      onScreen = Boolean(entry?.isIntersecting)
      handleVisibility()
    })
    intersectionObserver.observe(region)
  } else {
    onScreen = true
  }
  if (qaEnabled) {
    flags = window as QaWindow
    flags.__lifeBoardWeatherEffectsQA = qa
  }
  handlePreferences()
})

onBeforeUnmount(() => {
  labMemory = {
    mode: mode.value, scenario: scenario.value, intensity: intensity.value,
    overrides: { ...previewOverrides.value }, quality: quality.value,
  }
  cancelFrame()
  intersectionObserver?.disconnect()
  resizeObserver?.disconnect()
  mutationObserver?.disconnect()
  observed.clear()
  prefersReduced?.removeEventListener('change', handlePreferences)
  prefersForcedColors?.removeEventListener('change', handlePreferences)
  window.removeEventListener('resize', requestGeometry)
  window.removeEventListener('orientationchange', requestGeometry)
  window.removeEventListener('scroll', requestGeometry, true)
  viewport?.removeEventListener('scroll', requestGeometry)
  viewport?.removeEventListener('resize', requestGeometry)
  document.removeEventListener('visibilitychange', handleVisibility)
  if (flags?.__lifeBoardWeatherEffectsQA === qa) delete flags.__lifeBoardWeatherEffectsQA
  audio.dispose()
  renderer.dispose()
  region = null
  context = null
})
</script>

<template>
  <section class="weather-effects-controls" aria-labelledby="weather-effects-title">
    <canvas v-show="!staticOnly" ref="canvas" data-qa="weather-effect-canvas" class="weather-effects-stage" aria-hidden="true" />
    <details class="weather-effects-lab" data-qa="weather-effect-lab">
      <summary class="weather-effects-lab__toggle" data-qa="weather-effect-lab-toggle">
        <span class="weather-effects-lab__identity">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M9 3h6m-5 0v6l-5.3 8.3A2.2 2.2 0 0 0 6.6 21h10.8a2.2 2.2 0 0 0 1.9-3.7L14 9V3M8 14h8m-5 3h.01"/>
          </svg>
          <span id="weather-effects-title">{{ t('weather.effects.labToggle') }}</span>
        </span>
        <span class="weather-effects-lab__mode" :data-preview="mode === 'preview'">
          {{ t(mode === 'preview' ? 'weather.effects.labPreview' : 'weather.effects.labForecast') }}
        </span>
        <svg class="weather-effects-lab__chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="m6 9 6 6 6-6"/>
        </svg>
      </summary>
      <div class="weather-effects-panel">
        <header>
          <p class="weather-effects-panel__title">{{ t('weather.effects.labSettings') }}</p>
          <p>{{ t('weather.effects.description') }}</p>
        </header>
        <div class="weather-effects-options">
          <label>
            <span>{{ t('weather.effects.mode') }}</span>
            <select v-model="mode" data-qa="weather-effect-mode">
              <option value="forecast">{{ t('weather.effects.mode.forecast') }}</option>
              <option value="preview">{{ t('weather.effects.mode.preview') }}</option>
            </select>
          </label>
          <label v-if="mode === 'preview'">
            <span>{{ t('weather.effects.scenario') }}</span>
            <select v-model="scenario" data-qa="weather-effect-scenario">
              <option v-for="preset in scenarios" :key="preset" :value="preset">
                {{ t(`weather.effects.scenario.${preset}`) }}
              </option>
            </select>
          </label>
          <label v-if="mode === 'preview'" class="weather-effects-intensity">
            <span>{{ t('weather.effects.intensity') }}</span>
            <span class="weather-effects-range">
              <input v-model.number="intensity" data-qa="weather-effect-intensity" type="range" min="0" max="100" step="1">
              <span aria-hidden="true">{{ intensity }}%</span>
            </span>
          </label>
          <label>
            <span>{{ t('weather.effects.quality') }}</span>
            <select v-model="quality" data-qa="weather-effect-quality">
              <option value="auto">{{ t('weather.effects.quality.auto') }}</option>
              <option value="low">{{ t('weather.effects.quality.low') }}</option>
              <option value="medium">{{ t('weather.effects.quality.medium') }}</option>
              <option value="high">{{ t('weather.effects.quality.high') }}</option>
              <option value="off">{{ t('weather.effects.quality.off') }}</option>
            </select>
          </label>
          <label class="weather-effects-toggle">
            <input
              data-qa="weather-effect-sound"
              type="checkbox"
              :checked="soundEnabled"
              :disabled="(!canStartAudio && !soundEnabled) || soundUnavailable"
              @change="changeSound"
            >
            <span>{{ t('weather.effects.sound') }}</span>
          </label>
        </div>
        <details v-if="mode === 'preview'" class="weather-effects-advanced" data-qa="weather-effect-advanced">
          <summary>{{ t('weather.effects.advanced') }}</summary>
          <p>{{ t('weather.effects.advanced.description') }}</p>
          <div class="weather-effects-options">
            <label v-for="key in scalarControls" :key="key" class="weather-effects-intensity">
              <span>{{ t(`weather.effects.advanced.${key}`) }}</span>
              <span class="weather-effects-range">
                <input
                  :data-qa="`weather-effect-advanced-${key}`"
                  type="range"
                  :min="key === 'temperature' ? -30 : 0"
                  :max="key === 'temperature' ? 45 : key === 'windDirection' ? 359 : 100"
                  step="1"
                  :value="sliderValue(key)"
                  :aria-valuetext="`${sliderValue(key)}${sliderUnit(key)}`"
                  @input="changeSlider(key, $event)"
                >
                <span aria-hidden="true">{{ sliderValue(key) }}{{ sliderUnit(key) }}</span>
              </span>
            </label>
            <label class="weather-effects-toggle">
              <input data-qa="weather-effect-advanced-isNight" type="checkbox" :checked="previewValues?.isNight" @change="changePreviewNight">
              <span>{{ t('weather.effects.advanced.isNight') }}</span>
            </label>
            <button type="button" class="weather-effects-restore" @click="applyPreviewPreset">
              {{ t('weather.effects.advanced.reset') }}
            </button>
          </div>
        </details>
        <p v-if="staticOnly" class="weather-effects-note">{{ t('weather.effects.staticNote') }}</p>
        <p v-else-if="reducedMotion" class="weather-effects-note">{{ t('weather.effects.motionPaused') }}</p>
        <p v-else-if="mode === 'preview'" class="weather-effects-note">{{ t('weather.effects.previewNote') }}</p>
        <div class="weather-effects-flow">
          <button data-qa="weather-effect-reset" type="button" :disabled="!canInteract" @click="reset">
            {{ t('weather.effects.reset') }}
          </button>
        </div>
      </div>
    </details>
    <p id="weather-effect-status" class="sr-only" data-qa="weather-effect-status" role="status">{{ liveStatus }}</p>
    <button
      ref="drainButton"
      data-qa="weather-effect-drain"
      class="weather-effects-drain"
      type="button"
      :aria-pressed="draining"
      :disabled="!canInteract"
      :aria-disabled="!canInteract || staticOnly || (!drainReady && !draining)"
      aria-describedby="weather-effect-status"
      :aria-label="t(draining ? 'weather.effects.drain.stop' : 'weather.effects.drain.start')"
      :title="t(draining ? 'weather.effects.drain.stop' : 'weather.effects.drain.start')"
      @click="switchDrain"
    >
      <svg viewBox="0 0 32 32" width="26" height="26" fill="none" aria-hidden="true" focusable="false">
        <path d="M5 4h11v12H5zM16 12h12v4H16M5 16v2a7 7 0 0 0 6 7l-1 4h10v-4a9 9 0 0 0 7-9H5Z" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M8 8h4m1 13c3 1.2 6.3 1 9-1" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
      </svg>
    </button>
  </section>
</template>

<style scoped src="./weatherEffectManager.css"></style>
