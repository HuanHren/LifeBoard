<script setup lang="ts">
import { computed, onMounted } from 'vue'
import PageLayout from '@/components/base/PageLayout.vue'
import BaseIcon from '@/components/base/BaseIcon.vue'
import type { BaseIconName } from '@/components/base/BaseIcon.vue'
import HomeNextUp from '@/modules/home/HomeNextUp.vue'
import HomeQuickAccess from '@/modules/home/HomeQuickAccess.vue'
import HomeTodayHeader from '@/modules/home/HomeTodayHeader.vue'
import HomeWeatherSummary from '@/modules/home/HomeWeatherSummary.vue'
import TodayFocusPanel from '@/modules/home/TodayFocusPanel.vue'
import { useI18n } from '@/i18n/useI18n'
import { useHomeDashboard } from '@/modules/home/composables/useHomeDashboard'

const { t, formatNumber } = useI18n()
const dashboard = useHomeDashboard()
const nextCountdown = computed(() => dashboard.countdownRows.value[0] ?? null)
const totalTodayTasks = computed(
  () => dashboard.todayFocusTasks.value.length + dashboard.todayTaskOverflowCount.value,
)
const activeCountdownCount = computed(() => dashboard.countdownRows.value.length)
const quickBookmarkCount = computed(() => dashboard.bookmarkRows.value.length)
const weatherReady = computed(() => dashboard.weatherStore.hasWeather)
const statusRailItems = computed<
  {
    key: string
    icon: BaseIconName
    value: string
    label: string
    featured: boolean
  }[]
>(() => [
  {
    key: 'today',
    icon: 'todos',
    value:
      totalTodayTasks.value > 0
        ? formatNumber(totalTodayTasks.value)
        : t('home.workspace.emptyTodayTasks'),
    label: t('home.workspace.todayTasks'),
    featured: true,
  },
  {
    key: 'dates',
    icon: 'check',
    value:
      activeCountdownCount.value > 0
        ? formatNumber(activeCountdownCount.value)
        : t('home.workspace.emptySavedDates'),
    label: t('home.workspace.savedDates'),
    featured: false,
  },
  {
    key: 'weather',
    icon: 'weather',
    value: weatherReady.value ? t('shared.status.connected') : t('home.workspace.weatherNotConnected'),
    label: t('home.workspace.weatherContext'),
    featured: false,
  },
  {
    key: 'references',
    icon: 'bookmarks',
    value:
      quickBookmarkCount.value > 0
        ? formatNumber(quickBookmarkCount.value)
        : t('home.workspace.emptyQuickReferences'),
    label: t('home.workspace.quickReferences'),
    featured: false,
  },
])

onMounted(() => {
  dashboard.initializeHomeDashboard()
})
</script>

<template>
  <PageLayout variant="wide" gap="md">
    <div class="workspace-hero">
      <HomeTodayHeader
        :local-today="dashboard.localToday.value"
        :next-countdown="nextCountdown"
        :today-task-count="totalTodayTasks"
      />

      <dl class="workspace-hero__rail" :aria-label="t('home.workspace.railLabel')">
        <div v-for="item in statusRailItems" :key="item.key" class="workspace-metric" :data-featured="item.featured">
          <dt><BaseIcon :name="item.icon" size="sm" /> {{ item.label }}</dt>
          <dd>{{ item.value }}</dd>
        </div>
      </dl>
    </div>

    <div class="home-workspace-grid">
      <div class="home-workspace-grid__main" :aria-label="t('home.accessibility.todayWorkspace')">
        <TodayFocusPanel
          :initialized="dashboard.todosInitialized.value"
          :local-today="dashboard.localToday.value"
          :overflow-count="dashboard.todayTaskOverflowCount.value"
          :persistence-error="dashboard.todosPersistenceError.value"
          :tasks="dashboard.todayFocusTasks.value"
          @toggle-task="dashboard.todosStore.toggleTask"
        />

        <HomeNextUp
          :countdowns="dashboard.countdownRows.value"
          :initialized="dashboard.todosInitialized.value"
          :persistence-error="dashboard.todosPersistenceError.value"
          :upcoming-tasks="dashboard.upcomingTaskRows.value"
        />
      </div>

      <aside
        class="home-workspace-grid__side"
        :aria-label="t('home.accessibility.sideWorkspace')"
      >
        <HomeWeatherSummary />
        <HomeQuickAccess
          :bookmarks="dashboard.bookmarkRows.value"
          :bookmarks-error="dashboard.bookmarksPersistenceError.value"
          :bookmarks-initialized="dashboard.bookmarksInitialized.value"
          :tools="dashboard.toolShortcuts.value"
        />
      </aside>
    </div>
  </PageLayout>
</template>

<style scoped>
.workspace-hero {
  display: grid;
  gap: var(--space-6);
  padding: var(--space-editorial) 0 var(--space-4);
}

.workspace-hero__rail {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  margin: 0;
  border-block: 1px solid var(--color-border-soft);
}

.workspace-metric {
  min-width: 0;
  padding: var(--space-3) var(--space-4);
  border-inline-start: 1px solid var(--color-border-soft);
}

.workspace-metric:first-child { border-inline-start: 0; }
.workspace-metric dt { display: flex; align-items: center; gap: var(--space-2); color: var(--color-text-secondary); font-size: var(--font-size-caption); }
.workspace-metric dt svg { flex: none; }
.workspace-metric dt { overflow-wrap: anywhere; }
.workspace-metric dd { margin: var(--space-1) 0 0; color: var(--color-text-primary); font-weight: var(--font-weight-semibold); font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.workspace-metric[data-featured="true"] dd { color: var(--color-accent-text); }

.home-workspace-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.55fr) minmax(20rem, 1fr);
  gap: var(--space-editorial);
  align-items: start;
}

.home-workspace-grid__main,
.home-workspace-grid__side {
  display: grid;
  min-width: 0;
  gap: var(--section-gap);
}

@media (max-width: 58rem) {
  .home-workspace-grid { grid-template-columns: minmax(0, 1fr); }
}

@media (max-width: 38rem) {
  .workspace-hero { gap: var(--space-3); padding-block: var(--space-4) var(--space-2); }
  .workspace-metric { padding: var(--space-2); }
  .workspace-metric dt { gap: var(--space-1); }
  .workspace-metric dd { margin-block-start: 0; font-size: var(--font-size-body-small); }
  .workspace-hero__rail { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .workspace-metric:nth-child(3) { border-inline-start: 0; }
  .workspace-metric:nth-child(n + 3) { border-top: 1px solid var(--color-border-soft); }
  .workspace-metric:nth-child(odd) { padding-inline-start: 0; }
}
</style>
