<script setup lang="ts">
import { useI18n } from '@/i18n/useI18n'
import type { HourlyForecastItem, WeatherUnits } from '@/modules/weather/types/weather'
import {
  formatHour,
  formatTemperature,
  formatWind,
} from '@/modules/weather/utils/weatherFormatting'
import { localizeWeatherCondition } from '@/modules/weather/utils/weatherI18n'

interface Props {
  items: HourlyForecastItem[]
  units: WeatherUnits
}

defineProps<Props>()
const { locale, t } = useI18n()
</script>

<template>
  <section class="min-w-0 max-w-full" aria-labelledby="hourly-forecast-title">
    <div class="min-w-0 max-w-2xl">
      <h2
        id="hourly-forecast-title"
        class="text-section-title text-balance text-[var(--color-text-primary)]"
      >
        {{ t('weather.hourly.title') }}
      </h2>
      <p class="mt-2 text-sm leading-6 text-pretty text-[var(--color-text-secondary)]">
        {{ t('weather.hourly.description') }}
      </p>
    </div>

    <div
      class="forecast-scroll mt-4 min-w-0 max-w-full overflow-x-auto border-block border-[var(--color-border-soft)] focus-visible:outline-offset-4"
      :aria-label="t('weather.hourly.scrollLabel')"
      data-weather-collider="hourly-strip"
      tabindex="0"
    >
      <ol class="flex w-max snap-x snap-proximity gap-2">
        <li
          v-for="(item, index) in items"
          :key="item.time"
          class="w-24 shrink-0 snap-start border-e border-[var(--color-border-soft)] px-3 py-3 sm:w-28 sm:px-4 [&:last-child]:border-e-0"
          :class="
            index === 0
              ? 'bg-[var(--color-accent-wash)]'
              : 'bg-[var(--color-surface-raised)]'
          "
        >
          <time
            :datetime="item.time"
            class="block text-sm font-semibold text-[var(--color-text-primary)]"
          >
            {{ index === 0 ? t('weather.hourly.now') : formatHour(item.time, locale) }}
          </time>
          <p class="mt-3 text-lg font-semibold tabular-nums text-[var(--color-text-primary)]">
            {{ formatTemperature(item.temperature, units.temperature) }}
          </p>
          <p class="mt-1 min-h-9 text-caption leading-5 text-pretty text-[var(--color-text-secondary)]">
            {{ localizeWeatherCondition(item.condition, t, true) }}
          </p>
          <dl v-if="item.windSpeed !== null" class="mt-2 border-t border-[var(--color-border-soft)] pt-2">
            <dt class="text-caption text-[var(--color-text-secondary)]">
              {{ t('weather.current.wind') }}
            </dt>
            <dd class="mt-0.5 text-sm font-medium tabular-nums text-[var(--color-text-primary)]">
              {{ formatWind(item.windSpeed, units.windSpeed) }}
            </dd>
          </dl>
        </li>
      </ol>
    </div>
  </section>
</template>
