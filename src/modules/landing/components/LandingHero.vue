<script setup lang="ts">
import { RouterLink } from 'vue-router'
import type { TranslationKey } from '@/i18n/keys'
import { useI18n } from '@/i18n/useI18n'
import BaseIcon from '@/components/base/BaseIcon.vue'
import BrandMark from '@/components/base/BrandMark.vue'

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

    <div class="landing-workspace-preview" aria-hidden="true">
      <div class="landing-workspace-preview__bar">
        <span class="landing-workspace-preview__brand"><BrandMark /> LifeBoard</span>
        <span class="landing-workspace-preview__current"><BaseIcon name="home" size="sm" /> {{ t('navigation.home.label') }}</span>
        <BaseIcon name="calendar" size="sm" />
        <BaseIcon name="weather" size="sm" />
      </div>
      <div class="landing-workspace-preview__body">
        <p class="landing-workspace-preview__eyebrow">{{ t('landing.preview.today') }}</p>
        <p class="landing-workspace-preview__title">{{ t('home.today.title') }}</p>
        <div class="landing-workspace-preview__grid">
          <div class="landing-workspace-preview__tile">
            <p class="landing-workspace-preview__label"><BaseIcon name="todos" size="sm" /> {{ t('navigation.todos.label') }}</p>
            <p class="landing-workspace-preview__detail">{{ t('landing.demo.todos.sample') }}</p>
            <div class="landing-workspace-preview__lines"><span /><span /></div>
          </div>
          <div class="landing-workspace-preview__tile landing-workspace-preview__tile--weather">
            <p class="landing-workspace-preview__label"><BaseIcon name="weather" size="sm" /> {{ t('navigation.weather.label') }}</p>
            <p class="landing-workspace-preview__temperature">26°</p>
            <p class="landing-workspace-preview__detail">{{ t('landing.demo.weather.condition') }}</p>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>
