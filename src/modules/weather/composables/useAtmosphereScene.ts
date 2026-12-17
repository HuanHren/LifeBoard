import { computed, onScopeDispose, shallowRef } from 'vue'
import { isSaveDataEnabled } from '@/modules/weather/renderers/pixi/pixiWeatherCapabilities'
import { buildWeatherSceneContext } from '@/modules/weather/scenes/buildWeatherSceneContext'
import { resolveWeatherScene } from '@/modules/weather/scenes/resolveWeatherScene'
import { buildWeatherSceneRenderPlan } from '@/modules/weather/scenes/runtime/buildWeatherSceneRenderPlan'
import type { ConfigDrivenWeatherScenePlan } from '@/modules/weather/scenes/runtime/weatherSceneRuntimeTypes'
import type { WeatherSceneRenderQuality, WeatherSceneViewport } from '@/modules/weather/scenes/weatherSceneTypes'
import type { WeatherSnapshot } from '@/modules/weather/types/weather'
import type { WeatherSolarPhaseResult } from '@/modules/weather/types/weatherSolarPhase'
import type { WeatherAtmosphere } from '@/modules/weather/utils/weatherAtmosphere'
import { getWeatherAtmosphereAssets } from '@/modules/weather/constants/weatherAtmosphereAssets'

interface SceneInput {
  atmosphere: WeatherAtmosphere
  solarPhase?: WeatherSolarPhaseResult
  weather?: WeatherSnapshot
  proceduralArtwork?: boolean
}

export function useAtmosphereScene(props: Readonly<SceneInput>) {
  const prefersReducedMotion = shallowRef(false)
  const viewport = shallowRef<WeatherSceneViewport>('desktop')
  const forcedColors = shallowRef(false)
  let reducedMotionQuery: MediaQueryList | null = null
  let mobileQuery: MediaQueryList | null = null
  let tabletQuery: MediaQueryList | null = null

  const assetSet = computed(() => getWeatherAtmosphereAssets(props.atmosphere))
  const renderQuality = computed<WeatherSceneRenderQuality>(() => {
    if (prefersReducedMotion.value || forcedColors.value) {
      return 'static'
    }

    if (isSaveDataEnabled()) {
      return 'low'
    }

    if (viewport.value === 'mobile') {
      return 'low'
    }

    if (viewport.value === 'tablet') {
      return 'balanced'
    }

    return 'high'
  })
  const configDrivenScene = computed(() => {
    if (props.proceduralArtwork || !props.weather || !props.solarPhase) {
      return null
    }

    return resolveWeatherScene(
      buildWeatherSceneContext({
        weather: props.weather,
        solarPhase: props.solarPhase,
        viewport: viewport.value,
        quality: renderQuality.value,
        reducedMotion: prefersReducedMotion.value || forcedColors.value,
      }),
    )
  })
  const configDrivenRenderPlanResult = computed(() => {
    if (!configDrivenScene.value) {
      return null
    }

    return buildWeatherSceneRenderPlan(configDrivenScene.value)
  })
  const configDrivenRenderPlan = computed<ConfigDrivenWeatherScenePlan | null>(() =>
    configDrivenRenderPlanResult.value?.ok
      ? configDrivenRenderPlanResult.value.plan
      : null,
  )

  function updateViewportFromQueries() {
    if (mobileQuery?.matches) {
      viewport.value = 'mobile'
      return
    }

    if (tabletQuery?.matches) {
      viewport.value = 'tablet'
      return
    }

    viewport.value = 'desktop'
  }

  function installSceneMediaListeners() {
    if (typeof window === 'undefined') {
      return
    }

    reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    const colorsQuery = window.matchMedia('(forced-colors: active)')
    forcedColors.value = colorsQuery.matches
    const handleColorsChange = (event: MediaQueryListEvent) => { forcedColors.value = event.matches }
    colorsQuery.addEventListener('change', handleColorsChange)
    mobileQuery = window.matchMedia('(max-width: 39.9375rem)')
    tabletQuery = window.matchMedia('(min-width: 40rem) and (max-width: 74.9375rem)')
    prefersReducedMotion.value = reducedMotionQuery.matches
    updateViewportFromQueries()

    const handleReducedMotionChange = (event: MediaQueryListEvent) => {
      prefersReducedMotion.value = event.matches
    }
    const handleViewportChange = () => {
      updateViewportFromQueries()
    }

    reducedMotionQuery.addEventListener('change', handleReducedMotionChange)
    mobileQuery.addEventListener('change', handleViewportChange)
    tabletQuery.addEventListener('change', handleViewportChange)

    onScopeDispose(() => {
      colorsQuery.removeEventListener('change', handleColorsChange)
      reducedMotionQuery?.removeEventListener('change', handleReducedMotionChange)
      mobileQuery?.removeEventListener('change', handleViewportChange)
      tabletQuery?.removeEventListener('change', handleViewportChange)
    })
  }

  installSceneMediaListeners()

  return { assetSet, renderQuality, configDrivenRenderPlan, prefersReducedMotion, forcedColors, viewport }
}
