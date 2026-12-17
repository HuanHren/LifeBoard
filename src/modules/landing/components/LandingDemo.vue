<script setup lang="ts">
import { computed, ref } from 'vue'
import { RouterLink, type RouteLocationRaw } from 'vue-router'
import BaseIcon, { type BaseIconName } from '@/components/base/BaseIcon.vue'
import type { TranslationKey } from '@/i18n/keys'
import { useI18n } from '@/i18n/useI18n'

type DemoKey = 'weather' | 'todos' | 'tools'
interface DemoItem {
  key: DemoKey
  labelKey: TranslationKey
  titleKey: TranslationKey
  descriptionKey: TranslationKey
  actionKey: TranslationKey
  icon: BaseIconName
  to: RouteLocationRaw
}

interface WeatherHour {
  timeKey: TranslationKey
  temp: string
  conditionKey: TranslationKey
}

const { t } = useI18n()
const activeDemo = ref<DemoKey>('weather')
const sampleTaskDone = ref(false)
const toolSample = ref('Morning meeting notes\nBuy train tickets\nRead weather before leaving')
const demoItems: DemoItem[] = [
  {
    key: 'weather',
    labelKey: 'navigation.weather.label',
    titleKey: 'landing.demo.weather.title',
    descriptionKey: 'landing.demo.weather.description',
    actionKey: 'landing.demo.weather.action',
    icon: 'weather',
    to: { name: 'weather' },
  },
  {
    key: 'todos',
    labelKey: 'navigation.todos.label',
    titleKey: 'landing.demo.todos.title',
    descriptionKey: 'landing.demo.todos.description',
    actionKey: 'landing.demo.todos.action',
    icon: 'todos',
    to: { name: 'todos' },
  },
  {
    key: 'tools',
    labelKey: 'navigation.tools.label',
    titleKey: 'landing.demo.tools.title',
    descriptionKey: 'landing.demo.tools.description',
    actionKey: 'landing.demo.tools.action',
    icon: 'tools',
    to: { name: 'tools' },
  },
]

const activeDemoItem = computed(() =>
  demoItems.find((item) => item.key === activeDemo.value) ?? demoItems[0],
)

const weatherHours: WeatherHour[] = [
  {
    timeKey: 'landing.demo.weather.hourMorning',
    temp: '23°',
    conditionKey: 'landing.demo.weather.trendMorning',
  },
  {
    timeKey: 'landing.demo.weather.hourNoon',
    temp: '26°',
    conditionKey: 'landing.demo.weather.trendNoon',
  },
  {
    timeKey: 'landing.demo.weather.hourAfternoon',
    temp: '25°',
    conditionKey: 'landing.demo.weather.trendAfternoon',
  },
  {
    timeKey: 'landing.demo.weather.hourEvening',
    temp: '21°',
    conditionKey: 'landing.demo.weather.trendEvening',
  },
]

const toolStats = computed(() => {
  const text = toolSample.value
  const trimmed = text.trim()
  const lines = trimmed ? trimmed.split(/\r?\n/).length : 0
  const words = trimmed ? trimmed.split(/\s+/).filter(Boolean).length : 0

  return {
    characters: text.length,
    lines,
    words,
  }
})

function selectDemo(key: DemoKey) {
  activeDemo.value = key
}

function handleDemoTabKeydown(event: KeyboardEvent, currentIndex: number) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return

  event.preventDefault()

  let nextIndex = currentIndex
  if (event.key === 'ArrowLeft') nextIndex = currentIndex === 0 ? demoItems.length - 1 : currentIndex - 1
  if (event.key === 'ArrowRight') nextIndex = currentIndex === demoItems.length - 1 ? 0 : currentIndex + 1
  if (event.key === 'Home') nextIndex = 0
  if (event.key === 'End') nextIndex = demoItems.length - 1

  activeDemo.value = demoItems[nextIndex].key
  requestAnimationFrame(() => {
    document.getElementById(`landing-demo-tab-${demoItems[nextIndex].key}`)?.focus()
  })
}
</script>

<template>
  <section class="landing-demo" aria-labelledby="landing-demo-title">
    <div class="landing-section-heading landing-section-heading--center">
      <p class="landing-section-heading__kicker">{{ t('landing.demo.kicker') }}</p>
      <h2 id="landing-demo-title">{{ t('landing.demo.title') }}</h2>
      <p>{{ t('landing.demo.description') }}</p>
    </div>

    <div class="landing-demo__panel">
      <div class="landing-demo__tabs-wrap">
        <div class="landing-demo__tabs" role="tablist" :aria-label="t('landing.demo.tabLabel')">
          <button
            v-for="(item, index) in demoItems"
            :id="`landing-demo-tab-${item.key}`"
            :key="item.key"
            class="interactive-surface landing-demo__tab"
            :class="{ 'is-active': activeDemo === item.key }"
            type="button"
            role="tab"
            :aria-selected="activeDemo === item.key"
            :aria-controls="`landing-demo-panel-${item.key}`"
            :tabindex="activeDemo === item.key ? 0 : -1"
            @click="selectDemo(item.key)"
            @keydown="handleDemoTabKeydown($event, index)"
          >
            <BaseIcon :name="item.icon" size="sm" />
            <span>{{ t(item.labelKey) }}</span>
          </button>
        </div>
      </div>

      <article
        :id="`landing-demo-panel-${activeDemoItem.key}`"
        class="landing-demo__content"
        role="tabpanel"
        :aria-labelledby="`landing-demo-tab-${activeDemoItem.key}`"
      >
        <div class="landing-demo__copy">
          <p class="landing-demo__eyebrow">{{ t(activeDemoItem.labelKey) }}</p>
          <h3>{{ t(activeDemoItem.titleKey) }}</h3>
          <p>{{ t(activeDemoItem.descriptionKey) }}</p>
          <RouterLink
            :to="activeDemoItem.to"
            class="interactive-surface landing-demo__link"
          >
            {{ t(activeDemoItem.actionKey) }}
          </RouterLink>
        </div>

        <div v-if="activeDemo === 'weather'" class="landing-demo-weather">
          <div class="landing-demo-weather__sky">
            <span aria-hidden="true" />
            <i aria-hidden="true" />
            <div class="landing-demo-weather__current">
              <p>{{ t('landing.demo.weather.now') }}</p>
              <strong>24°C</strong>
              <span>{{ t('landing.demo.weather.condition') }}</span>
            </div>
          </div>
          <div class="landing-demo-weather__body">
            <dl class="landing-demo-weather__facts">
              <div>
                <dt>{{ t('landing.demo.weather.highLow') }}</dt>
                <dd>27° / 18°</dd>
              </div>
              <div>
                <dt>{{ t('landing.demo.weather.humidity') }}</dt>
                <dd>52%</dd>
              </div>
              <div>
                <dt>{{ t('landing.demo.weather.wind') }}</dt>
                <dd>8 km/h</dd>
              </div>
            </dl>
            <div class="landing-demo-weather__trend">
              <p>{{ t('landing.demo.weather.trendTitle') }}</p>
              <ol>
                <li v-for="hour in weatherHours" :key="hour.timeKey">
                  <span>{{ t(hour.timeKey) }}</span>
                  <strong>{{ hour.temp }}</strong>
                  <small>{{ t(hour.conditionKey) }}</small>
                </li>
              </ol>
            </div>
          </div>
        </div>

        <div v-else-if="activeDemo === 'todos'" class="landing-demo-todos">
          <label class="landing-demo-check">
            <input v-model="sampleTaskDone" type="checkbox">
            <span>{{ t('landing.demo.todos.sample') }}</span>
          </label>
          <ul>
            <li>{{ sampleTaskDone ? t('landing.demo.todos.done') : t('landing.demo.todos.open') }}</li>
            <li>{{ t('landing.demo.todos.second') }}</li>
            <li>{{ t('landing.demo.todos.third') }}</li>
          </ul>
        </div>

        <div v-else class="landing-demo-tools">
          <label for="landing-word-sample">{{ t('landing.demo.tools.inputLabel') }}</label>
          <textarea
            id="landing-word-sample"
            v-model="toolSample"
            :placeholder="t('landing.demo.tools.placeholder')"
            rows="5"
          />
          <dl class="landing-demo-tools__stats">
            <div>
              <dt>{{ t('landing.demo.tools.characters') }}</dt>
              <dd>{{ toolStats.characters }}</dd>
            </div>
            <div>
              <dt>{{ t('landing.demo.tools.words') }}</dt>
              <dd>{{ toolStats.words }}</dd>
            </div>
            <div>
              <dt>{{ t('landing.demo.tools.lines') }}</dt>
              <dd>{{ toolStats.lines }}</dd>
            </div>
          </dl>
        </div>
      </article>
    </div>
  </section>
</template>
