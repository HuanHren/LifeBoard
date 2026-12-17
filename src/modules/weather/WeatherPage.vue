<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, shallowRef, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { useI18n } from '@/i18n/useI18n'
import XiaomiCurrentLocationDialog from '@/modules/weather/components/XiaomiCurrentLocationDialog.vue'
import { useCurrentLocationWeather } from '@/modules/weather/composables/useCurrentLocationWeather'
import { useWeatherStore } from '@/modules/weather/stores/weather'
import { formatLocationName } from '@/modules/weather/utils/weatherFormatting'
import { localizeAdviceItem, localizeCurrentLocationResolutionError, localizeWeatherCondition, localizeWeatherError } from '@/modules/weather/utils/weatherI18n'
import { getAirQualityCategory } from '@/modules/weather/utils/airQuality'
import { createAirQualityLocationId } from '@/modules/weather/utils/airQualityNormalizer'
import type { TranslationKey } from '@/i18n/keys'
import type { WeatherLocation } from '@/modules/weather/types/weather'
import { DEFAULT_HOST_STATE, readWeatherChildMessage, weatherEnvelope, WEATHER_EXPERIENCE_PATH,
  type WeatherHostPayload, type WeatherNav } from '@/modules/weather/react/weatherBridge'
import { liveWeatherPresentation } from '@/modules/weather/react/liveWeatherState'
import { weatherDisplayPayload, weatherSnapshotsMatchLocation } from '@/modules/weather/react/weatherModel'

const isLegacyQa = import.meta.env.VITE_ENABLE_WEATHER_EFFECTS_QA === 'true' && ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)
const LegacyWeather = isLegacyQa ? defineAsyncComponent(() => import('./LegacyWeatherQaPage.vue')) : null
const router = useRouter()
const store = useWeatherStore()
const { locale, t } = useI18n()
const iframe = shallowRef<HTMLIFrameElement | null>(null)
const ready = shallowRef(false)
const failed = shallowRef(false)
const selectionFailed = shallowRef(false)
let readyTimer: ReturnType<typeof setTimeout> | undefined
let searchEpoch = 0
let selectionEpoch = 0
let optionSequence = 0
const candidates = new Map<string, WeatherLocation>()
const names = { home: 'workspace', cities: 'weather-cities', 'long-range': 'weather-15-day' } as const satisfies Record<WeatherNav, string>

function post(payload: WeatherHostPayload) {
  iframe.value?.contentWindow?.postMessage({ ...weatherEnvelope, ...payload }, location.origin)
}
const workflow = useCurrentLocationWeather({
  locale,
  fallbackName: () => t('home.weather.currentLocationLabel'),
  onSelected: () => { post({ type: 'selected', successful: true }) },
  onManualSearch: () => { void router.push({ name: names.cities }) },
})
const { dialogOpen, dialogMode, selectedCandidateIndex, errorCode, isBusy, candidates: deviceCandidates } = workflow
const geoError = computed(() => localizeCurrentLocationResolutionError(errorCode.value, t))
const intendedLocation = computed(() => store.pendingForecastLocation ?? store.selectedLocation)
const acceptedSnapshot = computed(() => {
  const snapshot = store.weather
  return snapshot && weatherSnapshotsMatchLocation(snapshot, intendedLocation.value) ? snapshot : null
})
const locationLabel = computed(() => {
  const city = acceptedSnapshot.value?.location ?? intendedLocation.value
  return city ? formatLocationName(city) : ''
})
const language = computed(() => locale.value === 'zh-CN' ? 'zh' as const : 'en' as const)
const airQualityLabel = computed(() => {
  const air = store.displayAirQuality
  const snapshot = acceptedSnapshot.value
  if (!air || !snapshot || air.locationId !== createAirQualityLocationId(snapshot.location)) return null
  const value = air.usAqi ?? air.europeanAqi
  const scale = air.usAqi !== null ? 'us-aqi' : 'european-aqi'
  const category = getAirQualityCategory(scale, value)
  if (value === null || !category) return null
  const label = t(`weather.airQuality.category.${scale}.${category.categoryId}` as TranslationKey)
  return { value: Math.round(value), category: label }
})
const bridgeState = computed(() => {
  const snapshot = acceptedSnapshot.value
  const payload = snapshot ? weatherDisplayPayload(snapshot, locationLabel.value, (code) =>
    localizeWeatherCondition({ code, label: '', shortLabel: '' }, t), store.providerSnapshot) : null
  if (payload?.observation.advice) {
    payload.observation.advice = {
      ...payload.observation.advice,
      items: payload.observation.advice.items.map((item) => ({ ...item, ...localizeAdviceItem(item, t) })),
    }
  }
  return {
    ...DEFAULT_HOST_STATE,
    ...payload,
    ...liveWeatherPresentation({
      initialized: store.isInitialized, hasIntendedLocation: Boolean(intendedLocation.value),
      hasMatchingSnapshot: Boolean(snapshot), forecastStatus: store.forecastStatus,
      freshness: store.dataFreshness, selectionFailed: selectionFailed.value,
    }),
    language: language.value,
    airQuality: airQualityLabel.value,
    locationLabel: locationLabel.value,
    locationMessage: selectionFailed.value ? t('weather.cities.selectionFailed')
      : dialogOpen.value ? null : geoError.value ?? (store.forecastError ? localizeWeatherError(store.forecastError, t) : null),
    hasSelectedLocation: Boolean(intendedLocation.value),
    isLocating: isBusy.value,
    lastUpdated: snapshot ? store.lastUpdatedAt : null,
  }
})

function syncFrame() { if (ready.value) post({ type: 'state', state: bridgeState.value }) }
watch(bridgeState, syncFrame)
if (!isLegacyQa) watch(locale, store.setLocale, { immediate: true })

async function receive(event: MessageEvent) {
  if (event.origin !== location.origin || event.source !== iframe.value?.contentWindow || !iframe.value) return
  const message = readWeatherChildMessage(event.data)
  if (!message) return
  switch (message.type) {
    case 'ready':
      ready.value = true
      failed.value = false
      clearTimeout(readyTimer)
      syncFrame()
      break
    case 'navigate':
      await router.push({ name: names[message.target] })
      break
    case 'locate':
      if (!isBusy.value && !dialogOpen.value) {
        selectionEpoch += 1
        selectionFailed.value = false
        void workflow.requestCurrentLocation()
      }
      break
    case 'refresh': {
      const city = intendedLocation.value
      if (!city || store.forecastStatus === 'loading') break
      const selected = store.selectedLocation
      selectionFailed.value = false
      if (selected && createAirQualityLocationId(selected) === createAirQualityLocationId(city)) void store.retryForecast()
      else void store.selectLocation(city)
      break
    }
    case 'search': {
      if (message.query.length < 2) {
        post({ type: 'search-results', id: message.id, results: [] })
        break
      }
      const epoch = ++searchEpoch
      candidates.clear()
      await store.searchCities(message.query, locale.value)
      const options = epoch === searchEpoch && store.searchQuery === message.query ? store.searchResults.slice(0, 5) : []
      const results = options.map((city) => {
        const id = `result-${++optionSequence}`
        candidates.set(id, city)
        return { id, label: formatLocationName(city) }
      })
      post({ type: 'search-results', id: message.id, results })
      break
    }
    case 'choose': {
      const city = candidates.get(message.resultId)
      if (!city) break
      candidates.clear()
      selectionFailed.value = false
      const request = ++selectionEpoch
      const successful = await store.selectLocation(city)
      if (request !== selectionEpoch) break
      selectionFailed.value = !successful
      post({ type: 'selected', successful, id: message.id })
      break
    }
  }
}

onMounted(() => {
  if (isLegacyQa) return
  window.addEventListener('message', receive)
  void store.initializeWeather()
  readyTimer = setTimeout(() => { if (!ready.value) failed.value = true }, 12000)
})
onBeforeUnmount(() => {
  window.removeEventListener('message', receive)
  clearTimeout(readyTimer)
  if (!isLegacyQa) store.clearSearchResults()
  candidates.clear()
  searchEpoch += 1
  selectionEpoch += 1
})
</script>

<template>
  <component :is="LegacyWeather" v-if="LegacyWeather" />
  <section v-else class="relative h-dvh w-full overflow-hidden bg-slate-950" aria-labelledby="weather-hero-title">
    <h1 id="weather-hero-title" class="sr-only">{{ locationLabel || t('weather.page.title') }}</h1>
    <iframe
      ref="iframe"
      data-qa="react-weather-experience"
      :src="WEATHER_EXPERIENCE_PATH"
      :title="t('weather.page.title')"
      class="absolute inset-0 h-full w-full border-0"
      allowfullscreen
      allow="fullscreen 'self'; geolocation 'none'"
    />
    <div v-if="failed" class="absolute left-4 top-4 max-w-sm space-y-3 rounded-xl bg-white p-4 text-slate-900" role="alert">
      <p>{{ t('weather.page.title') }}: {{ language === 'zh' ? '天气场景暂时无法加载。' : 'The weather scene could not load.' }}</p>
      <RouterLink :to="{ name: names.cities }" class="underline">{{ t('weather.hero.manageCities') }}</RouterLink>
      <RouterLink :to="{ name: names.home }" class="ml-4 underline">LifeBoard</RouterLink>
    </div>
    <XiaomiCurrentLocationDialog
      :open="dialogOpen" :mode="dialogMode" :candidates="deviceCandidates" :selected-index="selectedCandidateIndex"
      :error-message="geoError" @cancel="workflow.cancel" @continue="workflow.continueResolution"
      @confirm="workflow.confirmCandidate" @select="workflow.selectCandidate" @manual="workflow.chooseOtherLocation"
    />
  </section>
</template>
