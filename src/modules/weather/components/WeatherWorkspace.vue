<script setup lang="ts">
import { computed, onMounted, shallowRef, watch } from 'vue'
import { storeToRefs } from 'pinia'
import BaseEmpty from '@/components/base/BaseEmpty.vue'
import BaseError from '@/components/base/BaseError.vue'
import { useI18n } from '@/i18n/useI18n'
import AirQualityPanel from '@/modules/weather/components/AirQualityPanel.vue'
import DailyForecastStrip from '@/modules/weather/components/DailyForecastStrip.vue'
import HourlyForecastStrip from '@/modules/weather/components/HourlyForecastStrip.vue'
import PrecipitationTimeline from '@/modules/weather/components/PrecipitationTimeline.vue'
import ShortTermPrecipitationPanel from '@/modules/weather/components/ShortTermPrecipitationPanel.vue'
import WeatherAdvicePanel from '@/modules/weather/components/WeatherAdvicePanel.vue'
import WeatherAlertSection from '@/modules/weather/components/WeatherAlertSection.vue'
import WeatherAttribution from '@/modules/weather/components/WeatherAttribution.vue'
import WeatherDetailsGrid from '@/modules/weather/components/WeatherDetailsGrid.vue'
import WeatherHero from '@/modules/weather/components/WeatherHero.vue'
import WeatherLoadingState from '@/modules/weather/components/WeatherLoadingState.vue'
import WeatherProviderNotice from '@/modules/weather/components/WeatherProviderNotice.vue'
import WeatherRecoveryNotice from '@/modules/weather/components/WeatherRecoveryNotice.vue'
import XiaomiExtendedWeatherRegion from '@/modules/weather/components/XiaomiExtendedWeatherRegion.vue'
import { COMPACT_DAILY_FORECAST_LENGTH } from '@/modules/weather/constants/weather'
import WeatherEffectManager from '@/modules/weather/effects/WeatherEffectManager.vue'
import { buildXiaomiExtendedWeatherViewModel } from '@/modules/weather/extended/xiaomiExtendedWeatherAdapters'
import { useWeatherStore } from '@/modules/weather/stores/weather'
import { formatLocationName } from '@/modules/weather/utils/weatherFormatting'
import { resolveWeatherAlertStatus } from '@/modules/weather/utils/weatherAlerts'
import { localizeWeatherError } from '@/modules/weather/utils/weatherI18n'

const skyTone = shallowRef<'day' | 'night' | 'storm'>()
const weatherStore = useWeatherStore()
const { locale, t } = useI18n()
const {
  selectedLocation,
  weather,
  providerSnapshot,
  forecastStatus,
  forecastError,
  displayAirQuality,
  displayAirQualityStatus,
  displayAirQualityError,
  provider,
  effectiveProvider,
  providerAvailability,
  hasCaiyunToken,
  forecastCacheUpdatedAt,
  dataFreshness,
  recoveryState,
  servingProvider,
  fallbackFromProvider,
  retryAvailableAt,
} = storeToRefs(weatherStore)
const {
  initializeWeather,
  loadForecast,
  retryForecast,
  retryAirQuality,
  setLocale,
} = weatherStore
const compactDailyForecast = computed(() =>
  weather.value?.daily.slice(0, COMPACT_DAILY_FORECAST_LENGTH) ?? [],
)
const activeLocationLabel = computed(() => {
  const location = weather.value?.location ?? selectedLocation.value

  return location ? formatLocationName(location) : t('weather.page.noCity')
})
const showPreviousForecastError = computed(
  () => Boolean(weather.value) && forecastStatus.value === 'error' &&
    recoveryState.value === 'idle' && Boolean(forecastError.value),
)
const weatherAlertStatus = computed(() => resolveWeatherAlertStatus(weather.value))
const xiaomiExtendedWeather = computed(() => {
  if (effectiveProvider.value !== 'xiaomi') return undefined

  return buildXiaomiExtendedWeatherViewModel(
    providerSnapshot.value,
    locale.value,
  ).viewModel
})
onMounted(() => {
  void initializeWeather()
})

watch(locale, setLocale, { immediate: true })
</script>

<template>
  <div
    class="weather-workspace relative isolate flex min-w-0 max-w-full flex-col gap-6 pb-[var(--mobile-nav-clearance)] lg:pb-0"
    data-weather-effects-region
  >
    <template v-if="weather">
      <h1 class="sr-only">{{ t('weather.page.title') }}</h1>
      <WeatherHero
        :air-quality="displayAirQuality"
        :weather="weather"
        :sky-tone="skyTone"
        procedural-artwork
      />
    </template>
    <header v-else class="flex min-w-0 max-w-full flex-col gap-4 border-b border-[var(--color-border-soft)] pb-[var(--space-4)] lg:flex-row lg:items-end lg:justify-between">
      <div class="min-w-0 max-w-3xl space-y-3">
        <p class="text-sm font-medium text-[var(--color-text-secondary)]">
          {{ t('weather.page.cityContext', { city: activeLocationLabel }) }}
        </p>
        <h1 class="text-page-title text-balance text-[var(--color-text-primary)]">
          {{ t('weather.page.title') }}
        </h1>
        <p class="max-w-2xl text-base leading-7 text-pretty text-[var(--color-text-secondary)]">
          {{ t('weather.page.description') }}
        </p>
      </div>

      <div class="flex min-w-0 max-w-full flex-wrap items-center gap-2">
        <RouterLink
          class="control-focus interactive-surface inline-flex min-h-11 items-center justify-center rounded-[var(--radius-sm)] px-3 text-sm font-medium text-[var(--color-accent-text)] hover:bg-[var(--color-accent-wash)]"
          :to="{ name: 'weather-cities' }"
        >
          {{ t('weather.hero.manageCities') }}
        </RouterLink>
      </div>
    </header>

    <div class="weather-workspace__tools">
      <WeatherEffectManager :forecast="weather" @sky-tone="skyTone = $event" />
      <RouterLink
        class="weather-workspace__forecast-link control-focus interactive-surface inline-flex min-h-11 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-control-border)] bg-[var(--color-surface-raised)] px-3 text-center text-sm font-medium text-[var(--color-text-primary)] transition hover:border-[var(--color-accent)] hover:bg-[var(--color-surface-interactive)]"
        :to="{ name: 'weather-15-day' }"
        :aria-label="t('weather.longRange.viewAction')"
      >
        {{ t('weather.longRange.shortAction') }}
      </RouterLink>
    </div>

    <div v-if="!weather">
      <WeatherProviderNotice
        data-weather-collider="provider-notice"
        :availability-reason="providerAvailability.available ? undefined : providerAvailability.reason"
        :preferred-provider="provider"
        :has-caiyun-token="hasCaiyunToken"
        :provider="effectiveProvider"
      />
    </div>

    <section
      v-if="!weather && !selectedLocation && forecastStatus === 'idle'"
      aria-labelledby="weather-setup-title"
      data-weather-collider="city-setup"
    >
      <h2 id="weather-setup-title" class="sr-only">
        {{ t('weather.state.setupTitle') }}
      </h2>
      <BaseEmpty
        :description="t('weather.state.setupDescription')"
        :title="t('weather.state.setupHeading')"
      />
    </section>

    <section
      v-else-if="!weather && selectedLocation && provider === 'caiyun' && !hasCaiyunToken && forecastStatus === 'idle'"
      aria-labelledby="weather-provider-setup-title"
      data-weather-collider="provider-setup"
    >
      <h2 id="weather-provider-setup-title" class="sr-only">
        {{ t('weather.state.providerSetupTitle') }}
      </h2>
      <BaseEmpty
        :description="t('weather.state.caiyunTokenMissingDescription')"
        :title="t('weather.state.caiyunTokenMissingHeading')"
      />
    </section>

    <section
      v-else-if="!weather && forecastStatus === 'loading'"
      aria-labelledby="weather-loading-title"
    >
      <h2 id="weather-loading-title" class="sr-only">
        {{ t('weather.state.loadingTitle') }}
      </h2>
      <WeatherLoadingState />
    </section>

    <section
      v-else-if="!weather && forecastStatus === 'error'"
      aria-labelledby="weather-error-title"
      data-weather-collider="forecast-error"
    >
      <h2 id="weather-error-title" class="sr-only">
        {{ t('weather.state.errorTitle') }}
      </h2>
      <BaseError
        :action-label="t('weather.state.retry')"
        :message="
          localizeWeatherError(forecastError, t) ??
          t('weather.state.errorFallback')
        "
        :title="t('weather.state.errorHeading')"
        @action="loadForecast()"
      />
    </section>

    <div v-else-if="weather" class="min-w-0 max-w-full space-y-6">
      <p class="sr-only" role="status">
        {{ t('weather.state.loaded', { city: weather.location.name }) }}
      </p>

      <div class="grid min-w-0 max-w-full gap-3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
        <WeatherAdvicePanel :advice="weather.advice" data-weather-collider="advice" />
        <div class="min-w-0 max-w-full space-y-3">
          <WeatherRecoveryNotice
            data-weather-collider="recovery-notice"
            :cached-at="forecastCacheUpdatedAt"
            :data-freshness="dataFreshness"
            :recovery-state="recoveryState"
            :retry-available-at="retryAvailableAt"
            @retry="retryForecast"
          />
          <p
            v-if="showPreviousForecastError"
            data-weather-collider="update-failed"
            class="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface-raised)] px-4 py-3 text-sm leading-6 text-[var(--color-text-secondary)]"
            role="status"
          >
            {{ t('weather.state.updateFailed') }}
            {{ localizeWeatherError(forecastError, t) ?? t('weather.state.errorFallback') }}
          </p>
        </div>
      </div>
      <WeatherAlertSection
        v-if="weather.providerCapabilities?.alerts !== false"
        :alerts="weather.alerts"
        :status="weatherAlertStatus"
        data-weather-collider="alert"
      />
    </div>

    <div v-if="weather" class="min-w-0 max-w-full space-y-8">
      <HourlyForecastStrip :items="weather.hourly" :units="weather.units" />

      <div class="grid min-w-0 max-w-full items-start gap-4 xl:grid-cols-2">
        <PrecipitationTimeline :items="weather.hourly" :units="weather.units" />
        <ShortTermPrecipitationPanel
          v-if="weather.providerCapabilities?.shortTermPrecipitation !== false"
          :provider="servingProvider ?? weather.provider"
          :short-term="weather.shortTermPrecipitation"
          :units="weather.units"
          data-weather-collider="short-term"
        />
      </div>

      <DailyForecastStrip
        v-if="compactDailyForecast.length > 0"
        :description="
          weather.provider === 'caiyun'
            ? t('weather.daily.caiyunDescription')
            : undefined
        "
        :items="compactDailyForecast"
        :scroll-label="
          weather.provider === 'caiyun'
            ? t('weather.daily.caiyunScrollLabel')
            : undefined
        "
        :title="
          weather.provider === 'caiyun'
            ? t('weather.daily.caiyunTitle')
            : undefined
        "
        :units="weather.units"
      />
      <p
        v-else
        data-weather-collider="daily-unavailable"
        class="rounded-[var(--radius-md)] border border-[var(--color-border-soft)] bg-[var(--color-surface-raised)] px-4 py-3 text-sm leading-6 text-[var(--color-text-secondary)]"
      >
        {{ t('weather.daily.caiyunUnavailable') }}
      </p>

      <div class="grid min-w-0 max-w-full items-start gap-4 xl:grid-cols-[minmax(0,1.05fr)_minmax(20rem,0.95fr)]">
        <WeatherDetailsGrid :weather="weather" />
        <AirQualityPanel
          :air-quality="displayAirQuality"
          :error="displayAirQualityError"
          :status="displayAirQualityStatus"
          data-weather-collider="air-quality"
          @retry="retryAirQuality"
        />
      </div>

      <XiaomiExtendedWeatherRegion
        v-if="xiaomiExtendedWeather"
        :model="xiaomiExtendedWeather"
      />

      <div class="min-w-0 max-w-full space-y-3">
        <WeatherProviderNotice
          data-weather-collider="provider-notice"
          :availability-reason="providerAvailability.available ? undefined : providerAvailability.reason"
          :fallback-from-provider="fallbackFromProvider"
          :has-caiyun-token="hasCaiyunToken"
          :preferred-provider="provider"
          :provider="weather.provider"
        />
        <WeatherAttribution :provider="weather.provider" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.weather-workspace {
  /* The viewport-fixed drain has its own hit area; weather cards end before it. */
  --weather-drain-size: 2.75rem;
  --weather-drain-gap: 0.55rem;
  --weather-drain-inset: calc(var(--page-shell-inline) + env(safe-area-inset-right, 0px));
  padding-inline-end: calc(var(--weather-drain-size) + var(--weather-drain-gap));
}

.weather-workspace__tools {
  display: flex;
  min-width: 0;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 0.65rem;
}

.weather-workspace__tools > :first-child {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 100%;
}

.weather-workspace__tools > :first-child:has([data-qa="weather-effect-lab"][open]) {
  flex: 1 1 100%;
}

@media (max-width: 56.249rem) {
  .weather-workspace {
    --weather-drain-inset: max(0.25rem, env(safe-area-inset-right, 0px));
    --weather-drain-gap: 0.3rem;
    /* The page shell already contributes part of the clear side lane. */
    padding-inline-end: max(0px, calc(var(--weather-drain-size) + var(--weather-drain-inset) + var(--weather-drain-gap) - var(--page-shell-inline)));
  }
}

.weather-workspace__forecast-link {
  max-width: 100%;
  position: relative;
  z-index: 4;
}
</style>
