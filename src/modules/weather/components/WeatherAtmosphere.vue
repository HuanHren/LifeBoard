<script setup lang="ts">
import { computed, onScopeDispose, shallowRef, useTemplateRef, watch } from 'vue'
import { WeatherPixiLayer } from '@/modules/weather/renderers/pixi'
import type { PixiWeatherReferenceScene } from '@/modules/weather/renderers/pixi'
import type { LocalWeatherReferenceScene } from '@/modules/weather/renderers/pixi/local-reference'
import type {
  PixiWeatherRendererStatus,
  PixiWeatherVisualKey,
} from '@/modules/weather/renderers/pixi'
import type { WeatherLighting } from '@/modules/weather/types/weatherLighting'
import type { WeatherSnapshot } from '@/modules/weather/types/weather'
import type { WeatherSolarPhaseResult } from '@/modules/weather/types/weatherSolarPhase'
import type { WeatherAtmosphere } from '@/modules/weather/utils/weatherAtmosphere'
import type { ResolvedWeatherVisual } from '@/modules/weather/visual/types'
import { resolveVendorWeatherScene } from '@/modules/weather/visual/vendor'

type LocalWeatherReferenceModule = typeof import('@/modules/weather/renderers/pixi/local-reference')
import { useAtmosphereScene } from '@/modules/weather/composables/useAtmosphereScene'
import { useAtmosphereArtwork, type BaseArtworkReadiness } from '@/modules/weather/composables/useAtmosphereArtwork'

interface Props {
  atmosphere: WeatherAtmosphere
  lighting?: WeatherLighting
  solarPhase?: WeatherSolarPhaseResult
  visual?: ResolvedWeatherVisual
  visualState?: 'stable' | 'outgoing' | 'incoming'
  weather?: WeatherSnapshot
  proceduralArtwork?: boolean
  skyTone?: 'day' | 'night' | 'storm'
}

const props = defineProps<Props>()
const emit = defineEmits<{
  baseReady: [readiness: BaseArtworkReadiness]
}>()
const baseImageRef = useTemplateRef<HTMLImageElement>('baseImage')
const localReferenceScene = shallowRef<LocalWeatherReferenceScene | null>(null)
const vendorWeatherScene = shallowRef<PixiWeatherReferenceScene | null>(null)
const vendorWeatherResolved = shallowRef(false)
const pixiStatus = shallowRef<PixiWeatherRendererStatus>('idle')
const pixiLayerCount = shallowRef(0)
const pixiLoadedLayerCount = shallowRef(0)
const pixiPerformanceTier = shallowRef('static')
let localReferenceRequestId = 0
let vendorWeatherRequestId = 0
const { assetSet, renderQuality, configDrivenRenderPlan, prefersReducedMotion, forcedColors, viewport } = useAtmosphereScene(props)
const {
  baseFormatState, loadedBaseImage, baseDesktopSource, baseMobileSource, baseFallbackSource,
  depthSource, foregroundSource, hasBaseAsset, hasDepthAsset, hasForegroundAsset, hasAnyAsset,
  visualIdentity, markLayerFailed, markBaseLoaded,
} = useAtmosphereArtwork({
  props, baseImageRef, assetSet, configDrivenRenderPlan, renderQuality, prefersReducedMotion, viewport,
  onBaseReady: (state) => emit('baseReady', state),
})

const localReferenceAssetsEnabled =
  import.meta.env.DEV &&
  import.meta.env.VITE_ENABLE_LOCAL_WEATHER_REFERENCE_ASSETS === 'true'

const pixiVisualKey = computed<PixiWeatherVisualKey | null>(() => {
  if (configDrivenRenderPlan.value) {
    return null
  }

  if (
    props.visual?.condition !== 'partly-cloudy' ||
    (
      props.visual.timeline !== 'day' &&
      props.visual.timeline !== 'night'
    )
  ) {
    return null
  }

  return props.visual.timeline === 'night'
    ? 'partly-cloudy-night'
    : 'partly-cloudy-day'
})
const localReferenceRequestKey = computed(() => {
  if (
    props.proceduralArtwork ||
    !props.visual ||
    props.visual.effectGroup === 'unknown' ||
    prefersReducedMotion.value ||
    configDrivenRenderPlan.value !== null ||
    !vendorWeatherResolved.value ||
    vendorWeatherScene.value !== null
  ) {
    return null
  }

  return `${props.visual.effectGroup}:${props.visual.intensity}:${props.visual.timeline}`
})
const vendorWeatherRequestKey = computed(() => {
  if (
    props.proceduralArtwork ||
    !props.visual ||
    props.visual.effectGroup === 'unknown' ||
    prefersReducedMotion.value ||
    configDrivenRenderPlan.value !== null
  ) {
    return null
  }

  return `${props.visual.effectGroup}:${props.visual.intensity}:${props.visual.timeline}`
})
const referenceScene = computed<PixiWeatherReferenceScene | null>(
  () => vendorWeatherScene.value ?? localReferenceScene.value,
)
const shouldEnablePixi = computed(
  () =>
    !props.proceduralArtwork && props.visualState !== 'outgoing' && !forcedColors.value && !prefersReducedMotion.value &&
    baseFormatState.value !== 'visual-fallback' &&
    (
      (configDrivenRenderPlan.value !== null && loadedBaseImage.value !== null) ||
      (pixiVisualKey.value !== null && loadedBaseImage.value !== null) ||
      referenceScene.value !== null
    ),
)
const assetOrigin = computed(() => {
  if (props.proceduralArtwork) return 'procedural'

  if (configDrivenRenderPlan.value) {
    return 'config-driven'
  }

  if (vendorWeatherScene.value) {
    return 'authorized-vendor'
  }

  if (localReferenceScene.value) {
    return 'local-reference'
  }

  if (baseFormatState.value === 'visual-fallback') {
    return 'fallback'
  }

  if (hasBaseAsset.value) {
    return 'fallback'
  }

  return 'fallback'
})
const sceneKey = computed(() =>
  configDrivenRenderPlan.value?.id ?? referenceScene.value?.key ?? 'fallback',
)
const sceneFamily = computed(
  () =>
    configDrivenRenderPlan.value?.id ??
    referenceScene.value?.family ??
    props.visual?.effectGroup ??
    'unknown',
)
const layerCount = computed(() =>
  configDrivenRenderPlan.value?.layerCount ??
  referenceScene.value?.layers.length ??
  pixiLayerCount.value,
)
const loadedLayerCount = computed(() =>
  configDrivenRenderPlan.value?.loadedLayerCount ?? pixiLoadedLayerCount.value,
)
const effectiveFallbackClass = computed(() =>
  baseFormatState.value === 'visual-fallback'
    ? 'weather-atmosphere--neutral'
    : assetSet.value.fallbackClass,
)
const canDriftDepth = computed(
  () => Boolean(assetSet.value.shouldDriftDepth) && hasDepthAsset.value,
)
const motionPreset = computed(
  () => props.visual?.motionPreset ?? assetSet.value.motionPreset ?? 'static',
)
const safeLighting = computed<WeatherLighting>(() => props.lighting ?? {
  lightLevel: 0.62,
  lightWarmth: 0.48,
  lightX: 78,
  lightY: 28,
  ambientOpacity: 0.3,
  highlightOpacity: 0.24,
  hazeOpacity: 0.2,
  cloudShadowOpacity: 0.18,
  contrastStrength: 0.38,
  nightDepth: 0,
  precipitationOpacity: 0,
  snowLightOpacity: 0,
  stormShadowOpacity: 0,
  foregroundMode: 'dark',
})
const atmosphereStyle = computed(() => ({
  '--weather-atmosphere-object-position-desktop':
    assetSet.value.objectPosition.desktop,
  '--weather-atmosphere-object-position-mobile':
    assetSet.value.objectPosition.mobile,
  '--weather-atmosphere-depth-position':
    assetSet.value.objectPosition.depth ?? assetSet.value.objectPosition.desktop,
  '--weather-atmosphere-foreground-position':
    assetSet.value.objectPosition.foreground ??
    assetSet.value.objectPosition.desktop,
  '--weather-light-level': String(safeLighting.value.lightLevel),
  '--weather-light-warmth': String(safeLighting.value.lightWarmth),
  '--weather-light-x': `${safeLighting.value.lightX}%`,
  '--weather-light-y': `${safeLighting.value.lightY}%`,
  '--weather-ambient-opacity': String(safeLighting.value.ambientOpacity),
  '--weather-highlight-opacity': String(safeLighting.value.highlightOpacity),
  '--weather-haze-opacity': String(safeLighting.value.hazeOpacity),
  '--weather-cloud-shadow-opacity': String(safeLighting.value.cloudShadowOpacity),
  '--weather-contrast-strength': String(safeLighting.value.contrastStrength),
  '--weather-night-depth': String(safeLighting.value.nightDepth),
  '--weather-lighting-precipitation-opacity': String(
    safeLighting.value.precipitationOpacity,
  ),
  '--weather-snow-light-opacity': String(safeLighting.value.snowLightOpacity),
  '--weather-storm-shadow-opacity': String(safeLighting.value.stormShadowOpacity),
}))
function updatePixiStatus(status: PixiWeatherRendererStatus) {
  pixiStatus.value = status
}

function updatePixiMetrics(metrics: {
  layerCount: number
  loadedLayerCount: number
  performanceTier: string
}) {
  pixiLayerCount.value = metrics.layerCount
  pixiLoadedLayerCount.value = metrics.loadedLayerCount
  pixiPerformanceTier.value = metrics.performanceTier
}

watch(visualIdentity, () => {
    pixiStatus.value = 'idle'
    pixiLayerCount.value = 0
    pixiLoadedLayerCount.value = 0
    pixiPerformanceTier.value = 'static'
})
watch(
  vendorWeatherRequestKey,
  async (key) => {
    const requestId = ++vendorWeatherRequestId
    vendorWeatherScene.value = null
    vendorWeatherResolved.value = false

    if (!key || !props.visual) {
      vendorWeatherResolved.value = true
      return
    }

    const scene = await resolveVendorWeatherScene({
      condition: props.visual.condition,
      effectGroup: props.visual.effectGroup,
      intensity: props.visual.intensity,
      timeline: props.visual.timeline,
      weatherCode: props.visual.weatherCode,
    })

    if (requestId === vendorWeatherRequestId) {
      vendorWeatherScene.value = scene
      vendorWeatherResolved.value = true
    }
  },
  { immediate: true },
)

watch(
  localReferenceRequestKey,
  async (key) => {
    const requestId = ++localReferenceRequestId
    localReferenceScene.value = null

    if (!key || !props.visual || !localReferenceAssetsEnabled) {
      return
    }

    const localReferenceModulePath =
      '/src/modules/weather/renderers/pixi/local-reference/index.ts'
    const { resolveLocalWeatherReferenceScene } = await import(
      /* @vite-ignore */ localReferenceModulePath
    ) as LocalWeatherReferenceModule
    if (requestId !== localReferenceRequestId) return
    const scene = await resolveLocalWeatherReferenceScene({
      effectGroup: props.visual.effectGroup,
      intensity: props.visual.intensity,
      timeline: props.visual.timeline,
    })

    if (requestId === localReferenceRequestId) {
      localReferenceScene.value = scene
    }
  },
  { immediate: true },
)

onScopeDispose(() => { localReferenceRequestId += 1; vendorWeatherRequestId += 1 })
</script>

<template>
  <div
    aria-hidden="true"
    class="weather-atmosphere"
    :class="[
      effectiveFallbackClass,
      {
        'weather-atmosphere--has-assets': hasAnyAsset,
        'weather-atmosphere--drift-depth': canDriftDepth,
      },
      `weather-atmosphere--motion-${motionPreset}`,
    ]"
    :data-atmosphere="atmosphere"
    :data-weather-artwork="proceduralArtwork ? 'procedural' : undefined"
    :data-procedural-sky="skyTone"
    :data-weather-asset-origin="assetOrigin"
    :data-effect-group="visual?.effectGroup ?? 'legacy'"
    :data-fallback-reason="visual?.fallbackReason ?? 'registered'"
    :data-format-state="baseFormatState"
    :data-intensity="visual?.intensity ?? 'none'"
    :data-life-board-condition="visual?.condition ?? 'unknown'"
    :data-neutral-fallback-active="baseFormatState === 'visual-fallback' ? 'true' : 'false'"
    :data-weather-condition-code="visual?.weatherCode ?? ''"
    :data-weather-intensity="visual?.intensity ?? 'none'"
    :data-weather-layer-count="layerCount"
    :data-weather-loaded-layer-count="loadedLayerCount"
    :data-weather-performance-tier="pixiPerformanceTier"
    :data-weather-pixi-status="pixiStatus"
    :data-weather-scene-family="sceneFamily"
    :data-pixi-status="pixiStatus"
    :data-weather-scene-key="sceneKey"
    :data-weather-timeline="visual?.timeline ?? 'day'"
    :data-timeline="visual?.timeline ?? 'day'"
    :style="atmosphereStyle"
  >
    <span class="weather-atmosphere__wash" />
    <span class="weather-atmosphere__horizon" />
    <span class="weather-atmosphere__ambient" />
    <span class="weather-atmosphere__highlight" />

    <picture
      v-if="!proceduralArtwork && hasBaseAsset"
      class="weather-atmosphere__asset weather-atmosphere__asset--base"
    >
      <source
        v-if="baseFormatState === 'prefer-avif' && baseMobileSource?.avif"
        media="(max-width: 39.9375rem)"
        :srcset="baseMobileSource.avif"
        type="image/avif"
      >
      <source
        v-if="baseMobileSource?.webp"
        media="(max-width: 39.9375rem)"
        :srcset="baseMobileSource.webp"
        type="image/webp"
      >
      <source
        v-if="baseMobileSource?.png"
        media="(max-width: 39.9375rem)"
        :srcset="baseMobileSource.png"
        type="image/png"
      >
      <source
        v-if="baseFormatState === 'prefer-avif' && baseDesktopSource?.avif"
        :srcset="baseDesktopSource.avif"
        type="image/avif"
      >
      <source
        v-if="baseDesktopSource?.webp"
        :srcset="baseDesktopSource.webp"
        type="image/webp"
      >
      <source
        v-if="baseDesktopSource?.png"
        :srcset="baseDesktopSource.png"
        type="image/png"
      >
      <img
        ref="baseImage"
        alt=""
        class="weather-atmosphere__image weather-atmosphere__image--base"
        decoding="async"
        fetchpriority="high"
        :src="baseFallbackSource ?? ''"
        @error="markLayerFailed('base')"
        @load="markBaseLoaded"
      >
    </picture>

    <WeatherPixiLayer
      v-if="!proceduralArtwork && (configDrivenRenderPlan || pixiVisualKey || referenceScene)"
      :enabled="shouldEnablePixi"
      :image-element="loadedBaseImage"
      :reference-scene="referenceScene"
      :scene-plan="configDrivenRenderPlan"
      :visual-key="pixiVisualKey"
      @metrics="updatePixiMetrics"
      @status-change="updatePixiStatus"
    />

    <picture
      v-if="!proceduralArtwork && hasDepthAsset"
      class="weather-atmosphere__asset weather-atmosphere__asset--depth"
    >
      <source
        v-if="depthSource?.avif"
        :srcset="depthSource.avif"
        type="image/avif"
      >
      <source
        v-if="depthSource?.webp"
        :srcset="depthSource.webp"
        type="image/webp"
      >
      <source
        v-if="depthSource?.png"
        :srcset="depthSource.png"
        type="image/png"
      >
      <img
        alt=""
        class="weather-atmosphere__image weather-atmosphere__image--depth"
        decoding="async"
        loading="lazy"
        :src="depthSource?.webp ?? depthSource?.avif ?? depthSource?.png ?? ''"
        @error="markLayerFailed('depth')"
      >
    </picture>

    <picture
      v-if="!proceduralArtwork && hasForegroundAsset"
      class="weather-atmosphere__asset weather-atmosphere__asset--foreground"
    >
      <source
        v-if="foregroundSource?.avif"
        :srcset="foregroundSource.avif"
        type="image/avif"
      >
      <source
        v-if="foregroundSource?.webp"
        :srcset="foregroundSource.webp"
        type="image/webp"
      >
      <source
        v-if="foregroundSource?.png"
        :srcset="foregroundSource.png"
        type="image/png"
      >
      <img
        alt=""
        class="weather-atmosphere__image weather-atmosphere__image--foreground"
        decoding="async"
        loading="lazy"
        :src="
          foregroundSource?.webp ?? foregroundSource?.avif ?? foregroundSource?.png ?? ''
        "
        @error="markLayerFailed('foreground')"
      >
    </picture>

    <span class="weather-atmosphere__detail" />
    <span v-if="!proceduralArtwork" class="weather-atmosphere__precipitation" />
    <span class="weather-atmosphere__contrast" />
  </div>
</template>

<style scoped src="./WeatherAtmosphere.css"></style>
