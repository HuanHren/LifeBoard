<script setup lang="ts">
import type { TranslationKey } from '@/i18n/keys'
import { useI18n } from '@/i18n/useI18n'
import BaseIcon, { type BaseIconName } from '@/components/base/BaseIcon.vue'

type StoryKey = 'weather' | 'workspace' | 'todos' | 'countdown' | 'tools' | 'bookmarks'

interface StoryStep {
  key: StoryKey
  eyebrowKey: TranslationKey
  titleKey: TranslationKey
  descriptionKey: TranslationKey
  icon: BaseIconName
}

const { t } = useI18n()
const storySteps: StoryStep[] = [
  {
    key: 'weather',
    eyebrowKey: 'landing.story.weather.eyebrow',
    titleKey: 'landing.story.weather.title',
    descriptionKey: 'landing.story.weather.description',
    icon: 'weather',
  },
  {
    key: 'workspace',
    eyebrowKey: 'landing.story.workspace.eyebrow',
    titleKey: 'landing.story.workspace.title',
    descriptionKey: 'landing.story.workspace.description',
    icon: 'home',
  },
  {
    key: 'todos',
    eyebrowKey: 'landing.story.todos.eyebrow',
    titleKey: 'landing.story.todos.title',
    descriptionKey: 'landing.story.todos.description',
    icon: 'todos',
  },
  {
    key: 'countdown',
    eyebrowKey: 'landing.story.countdown.eyebrow',
    titleKey: 'landing.story.countdown.title',
    descriptionKey: 'landing.story.countdown.description',
    icon: 'todos',
  },
  {
    key: 'tools',
    eyebrowKey: 'landing.story.tools.eyebrow',
    titleKey: 'landing.story.tools.title',
    descriptionKey: 'landing.story.tools.description',
    icon: 'tools',
  },
  {
    key: 'bookmarks',
    eyebrowKey: 'landing.story.bookmarks.eyebrow',
    titleKey: 'landing.story.bookmarks.title',
    descriptionKey: 'landing.story.bookmarks.description',
    icon: 'bookmarks',
  },
]
</script>

<template>
  <section
    id="landing-story"
    class="landing-story"
    aria-labelledby="landing-story-title"
    data-landing-story
  >
    <div class="landing-section-heading">
      <p class="landing-section-heading__kicker">{{ t('landing.story.kicker') }}</p>
      <h2 id="landing-story-title">{{ t('landing.story.title') }}</h2>
      <p>{{ t('landing.story.description') }}</p>
    </div>

    <div class="landing-story__grid">
      <div class="landing-story__scene" data-landing-scene>
        <div class="landing-story__progress" aria-hidden="true">
          <span data-story-progress />
        </div>

        <div class="landing-scene" aria-hidden="true">
          <span class="landing-scene__sun" data-scene-orbit />
          <span class="landing-scene__cloud landing-scene__cloud--one" />
          <span class="landing-scene__cloud landing-scene__cloud--two" />

          <article class="landing-scene-card landing-scene-card--weather" data-scene-weather>
            <span>{{ t('navigation.weather.label') }}</span>
            <strong>24°C</strong>
            <p>{{ t('landing.scene.weather') }}</p>
          </article>

          <article class="landing-scene-card landing-scene-card--workspace" data-scene-workspace>
            <span>{{ t('navigation.workspace.label') }}</span>
            <p>{{ t('landing.scene.workspace') }}</p>
            <dl class="landing-scene-workspace">
              <div>
                <dt>{{ t('landing.scene.workspaceWeatherLabel') }}</dt>
                <dd>{{ t('landing.scene.workspaceWeatherValue') }}</dd>
              </div>
              <div>
                <dt>{{ t('landing.scene.workspaceFocusLabel') }}</dt>
                <dd>{{ t('landing.scene.workspaceFocusValue') }}</dd>
              </div>
              <div>
                <dt>{{ t('landing.scene.workspaceToolLabel') }}</dt>
                <dd>{{ t('landing.scene.workspaceToolValue') }}</dd>
              </div>
            </dl>
          </article>

          <article class="landing-scene-card landing-scene-card--todos" data-scene-todos>
            <span>{{ t('navigation.todos.label') }}</span>
            <p>{{ t('landing.scene.todos') }}</p>
          </article>

          <article class="landing-scene-card landing-scene-card--countdown" data-scene-countdown>
            <span>{{ t('landing.scene.countdownMetric') }}</span>
            <p>{{ t('landing.scene.countdown') }}</p>
          </article>

          <article class="landing-scene-card landing-scene-card--tools" data-scene-tools>
            <span>{{ t('navigation.tools.label') }}</span>
            <p>{{ t('landing.scene.tools') }}</p>
          </article>

          <article class="landing-scene-card landing-scene-card--bookmarks" data-scene-bookmarks>
            <span>{{ t('navigation.bookmarks.label') }}</span>
            <p>{{ t('landing.scene.bookmarks') }}</p>
          </article>
        </div>
      </div>

      <div class="landing-story__steps">
        <article
          v-for="step in storySteps"
          :key="step.key"
          class="landing-story-step"
        >
          <span class="landing-story-step__icon" aria-hidden="true">
            <BaseIcon :name="step.icon" />
          </span>
          <p>{{ t(step.eyebrowKey) }}</p>
          <h3>{{ t(step.titleKey) }}</h3>
          <span>{{ t(step.descriptionKey) }}</span>
        </article>
      </div>
    </div>
  </section>
</template>
