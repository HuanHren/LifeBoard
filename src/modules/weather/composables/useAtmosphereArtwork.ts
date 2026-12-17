import { computed, nextTick, ref, shallowRef, watch, type ComputedRef, type Ref, type ShallowRef } from 'vue'
import { type WeatherAtmosphereAssetSet, type WeatherAtmosphereAssetSource } from '@/modules/weather/constants/weatherAtmosphereAssets'
import type { ConfigDrivenWeatherScenePlan } from '@/modules/weather/scenes/runtime/weatherSceneRuntimeTypes'
import type { WeatherSceneRenderQuality, WeatherSceneViewport } from '@/modules/weather/scenes/weatherSceneTypes'
import type { WeatherAtmosphere } from '@/modules/weather/utils/weatherAtmosphere'
import type { ResolvedWeatherVisual } from '@/modules/weather/visual/types'

type BaseFormatState = 'prefer-avif' | 'webp-only' | 'visual-fallback'

const baseFormatStateByVisualIdentity = new Map<string, BaseFormatState>()
type AtmosphereLayer = 'base' | 'depth' | 'foreground'
export type BaseArtworkReadiness = 'loaded' | 'failed' | 'absent'

type ArtworkInput = {
  props: Readonly<{ atmosphere: WeatherAtmosphere; visual?: ResolvedWeatherVisual; proceduralArtwork?: boolean }>
  baseImageRef: Readonly<ShallowRef<HTMLImageElement | null>>
  assetSet: ComputedRef<WeatherAtmosphereAssetSet>
  configDrivenRenderPlan: ComputedRef<ConfigDrivenWeatherScenePlan | null>
  renderQuality: ComputedRef<WeatherSceneRenderQuality>
  prefersReducedMotion: Readonly<Ref<boolean>>
  viewport: Readonly<Ref<WeatherSceneViewport>>
  onBaseReady: (state: BaseArtworkReadiness) => void
}

export function useAtmosphereArtwork({
  props, baseImageRef, assetSet, configDrivenRenderPlan, renderQuality,
  prefersReducedMotion, viewport, onBaseReady,
}: ArtworkInput) {
  const failedLayers = ref<Set<AtmosphereLayer>>(new Set())
  const baseFormatState = shallowRef<BaseFormatState>('prefer-avif')
  const loadedBaseImage = shallowRef<HTMLImageElement | null>(null)

  const shouldUseStaticNightPoster = computed(() =>
    props.atmosphere === 'partly-cloudy-night' &&
    (prefersReducedMotion.value || renderQuality.value === 'static') &&
    Boolean(assetSet.value.base),
  )
  const resolvedBase = computed(() => {
    if (props.proceduralArtwork) return null

    if (configDrivenRenderPlan.value) {
      return {
        desktop: configDrivenRenderPlan.value.asset.desktop,
        mobile: configDrivenRenderPlan.value.asset.mobile,
      }
    }

    if (shouldUseStaticNightPoster.value) {
      return assetSet.value.base
    }

    if (!props.visual?.hasRegisteredVisual) {
      return null
    }

    if (!props.visual.desktopAsset && !props.visual.mobileAsset) {
      return null
    }

    return {
      desktop: props.visual.desktopAsset,
      mobile: props.visual.mobileAsset,
    }
  })
  const baseDesktopSource = computed(
    () => resolvedBase.value?.desktop,
  )
  const baseMobileSource = computed(
    () => resolvedBase.value?.mobile,
  )
  const baseFallbackSource = computed(
    () => {
      if (baseFormatState.value === 'visual-fallback') {
        return null
      }

      if (baseFormatState.value === 'webp-only') {
        return (
          baseDesktopSource.value?.webp ??
          baseDesktopSource.value?.png ??
          baseMobileSource.value?.webp ??
          baseMobileSource.value?.png ??
          null
        )
      }

      return (
        baseDesktopSource.value?.webp ??
        baseDesktopSource.value?.avif ??
        baseDesktopSource.value?.png ??
        baseMobileSource.value?.webp ??
        baseMobileSource.value?.avif ??
        baseMobileSource.value?.png ??
        null
      )
    },
  )
  const depthSource = computed(() =>
    props.proceduralArtwork || props.visual ? undefined : assetSet.value.depth,
  )
  const foregroundSource = computed(() =>
    props.proceduralArtwork || props.visual ? undefined : assetSet.value.foreground,
  )
  const hasBaseAsset = computed(
    () => Boolean(baseFallbackSource.value) && !failedLayers.value.has('base'),
  )
  const hasDepthAsset = computed(
    () => hasLayerSource(depthSource.value) && !failedLayers.value.has('depth'),
  )
  const hasForegroundAsset = computed(
    () =>
      hasLayerSource(foregroundSource.value) &&
      !failedLayers.value.has('foreground'),
  )
  const hasAnyAsset = computed(
    () => hasBaseAsset.value || hasDepthAsset.value || hasForegroundAsset.value,
  )
  const hasBaseWebpFallback = computed(
    () => Boolean(baseDesktopSource.value?.webp || baseMobileSource.value?.webp),
  )
  const visualIdentity = computed(() => [
    props.visual?.condition ?? 'legacy',
    props.visual?.timeline ?? 'day',
    baseDesktopSource.value?.avif ?? '',
    baseDesktopSource.value?.webp ?? '',
    baseDesktopSource.value?.png ?? '',
    baseMobileSource.value?.avif ?? '',
    baseMobileSource.value?.webp ?? '',
    baseMobileSource.value?.png ?? '',
  ].join('|'))

  function hasLayerSource(source: WeatherAtmosphereAssetSource | undefined) {
    return Boolean(source?.webp || source?.avif || source?.png)
  }

  function setBaseFormatState(nextState: BaseFormatState) {
    baseFormatState.value = nextState
    baseFormatStateByVisualIdentity.set(visualIdentity.value, nextState)
  }

  function markLayerFailed(layer: AtmosphereLayer) {
    if (layer === 'base') {
      loadedBaseImage.value = null
    }

    if (layer === 'base' && baseFormatState.value === 'prefer-avif') {
      if (hasBaseWebpFallback.value) {
        setBaseFormatState('webp-only')
        return
      }
    }

    if (layer === 'base' && baseFormatState.value === 'webp-only') {
      setBaseFormatState('visual-fallback')
    }

    failedLayers.value = new Set(failedLayers.value).add(layer)

    if (layer === 'base') {
      onBaseReady('failed')
    }
  }

  function markBaseLoaded() {
    if (loadedBaseImage.value === baseImageRef.value) return
    loadedBaseImage.value = baseImageRef.value
    onBaseReady('loaded')
  }

  function markCompleteBaseImageLoaded(expectedIdentity = visualIdentity.value) {
    void nextTick(() => {
      const image = baseImageRef.value

      if (
        visualIdentity.value === expectedIdentity &&
        image &&
        image.complete &&
        image.naturalWidth > 0 &&
        image.naturalHeight > 0
      ) {
        markBaseLoaded()
      }
    })
  }

  watch(
    visualIdentity,
    (identity) => {
      const preservedFormatState = baseFormatStateByVisualIdentity.get(identity)
      baseFormatState.value = preservedFormatState ?? 'prefer-avif'

      if (!preservedFormatState) {
        baseFormatStateByVisualIdentity.set(identity, 'prefer-avif')
      }

      failedLayers.value = new Set()
      loadedBaseImage.value = null
      markCompleteBaseImageLoaded(identity)
    },
    { immediate: true },
  )
  watch(viewport, () => {
    loadedBaseImage.value = null
    markCompleteBaseImageLoaded()
  })

  watch(
    () => [baseFallbackSource.value, baseFormatState.value] as const,
    ([source, formatState]) => {
      if (!source && formatState !== 'visual-fallback') {
        onBaseReady('absent')
      }
    },
    { immediate: true },
  )

  return { baseFormatState, loadedBaseImage, baseDesktopSource, baseMobileSource, baseFallbackSource, depthSource, foregroundSource, hasBaseAsset, hasDepthAsset, hasForegroundAsset, hasAnyAsset, visualIdentity, markLayerFailed, markBaseLoaded }
}
