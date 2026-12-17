<script setup lang="ts">
import { RouterLink, type RouteLocationRaw } from 'vue-router'
import BaseIcon, { type BaseIconName } from '@/components/base/BaseIcon.vue'
import type { TranslationKey } from '@/i18n/keys'
import { useI18n } from '@/i18n/useI18n'

interface EntryItem {
  key: string
  labelKey: TranslationKey
  descriptionKey: TranslationKey
  icon: BaseIconName
  to: RouteLocationRaw
  priority: 'primary' | 'secondary' | 'compact'
}

const { t } = useI18n()
const entryItems: EntryItem[] = [
  {
    key: 'workspace',
    labelKey: 'navigation.workspace.label',
    descriptionKey: 'landing.entry.workspace',
    icon: 'home',
    to: { name: 'workspace' },
    priority: 'primary',
  },
  {
    key: 'weather',
    labelKey: 'navigation.weather.label',
    descriptionKey: 'landing.entry.weather',
    icon: 'weather',
    to: { name: 'weather' },
    priority: 'secondary',
  },
  {
    key: 'todos',
    labelKey: 'navigation.todos.label',
    descriptionKey: 'landing.entry.todos',
    icon: 'todos',
    to: { name: 'todos' },
    priority: 'compact',
  },
  {
    key: 'bookmarks',
    labelKey: 'navigation.bookmarks.label',
    descriptionKey: 'landing.entry.bookmarks',
    icon: 'bookmarks',
    to: { name: 'bookmarks' },
    priority: 'compact',
  },
  {
    key: 'tools',
    labelKey: 'navigation.tools.label',
    descriptionKey: 'landing.entry.tools',
    icon: 'tools',
    to: { name: 'tools' },
    priority: 'compact',
  },
]
</script>

<template>
  <section class="landing-entry" aria-labelledby="landing-entry-title">
    <div class="landing-section-heading landing-section-heading--compact">
      <p class="landing-section-heading__kicker">{{ t('landing.entry.kicker') }}</p>
      <h2 id="landing-entry-title">{{ t('landing.entry.title') }}</h2>
      <p>{{ t('landing.entry.description') }}</p>
    </div>

    <div class="landing-entry__grid">
      <RouterLink
        v-for="item in entryItems"
        :key="item.key"
        :to="item.to"
        class="interactive-surface landing-entry__item"
        :class="`landing-entry__item--${item.priority}`"
      >
        <span class="landing-entry__icon" aria-hidden="true">
          <BaseIcon :name="item.icon" />
        </span>
        <span>
          <span class="landing-entry__title">{{ t(item.labelKey) }}</span>
          <span class="landing-entry__description">{{ t(item.descriptionKey) }}</span>
        </span>
      </RouterLink>
    </div>
  </section>
</template>
