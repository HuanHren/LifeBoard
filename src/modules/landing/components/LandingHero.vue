<script setup lang="ts">
import { RouterLink } from 'vue-router'
import type { TranslationKey } from '@/i18n/keys'
import { useI18n } from '@/i18n/useI18n'
import workspacePreview from '../../../../docs/screenshots/home.png?url'

const { t } = useI18n()
const heroTitleLines = [
  'landing.hero.titleLineOne',
  'landing.hero.titleLineTwo',
] satisfies TranslationKey[]
</script>

<template>
  <section class="landing-hero" aria-labelledby="landing-title">
    <div class="landing-hero__weather-field" aria-hidden="true">
      <span class="landing-sun" />
      <span class="landing-cloud landing-cloud--one" />
      <span class="landing-cloud landing-cloud--two" />
      <span class="landing-mist landing-mist--one" />
      <span class="landing-mist landing-mist--two" />
    </div>

    <div class="landing-hero__content">
      <p class="landing-hero__kicker">{{ t('landing.hero.kicker') }}</p>
      <h1 id="landing-title" class="landing-hero__title">
        <span v-for="line in heroTitleLines" :key="line">{{ t(line) }}</span>
      </h1>
      <p class="landing-hero__description">
        {{ t('landing.hero.description') }}
      </p>
      <div class="landing-hero__actions" :aria-label="t('landing.hero.actionsLabel')">
        <RouterLink
          :to="{ name: 'workspace' }"
          class="interactive-surface landing-button landing-button--primary"
        >
          {{ t('landing.cta.enterWorkspace') }}
        </RouterLink>
        <RouterLink
          :to="{ name: 'weather' }"
          class="interactive-surface landing-button landing-button--secondary"
        >
          {{ t('landing.cta.viewWeather') }}
        </RouterLink>
      </div>
    </div>

    <figure class="landing-hero__visual landing-hero__real" aria-hidden="true">
      <img :src="workspacePreview" alt="" width="1440" height="900" decoding="async" loading="lazy">
    </figure>
  </section>
</template>
