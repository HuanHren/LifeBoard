<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import BaseIcon from '@/components/base/BaseIcon.vue'
import BrandMark from '@/components/base/BrandMark.vue'
import { useI18n } from '@/i18n/useI18n'
import {
  appMobileMoreNavigationItems,
  appMobilePrimaryNavigationItems,
  getNavigationKey,
  isMobileMoreNavigationKey,
} from '@/shared/constants/navigation'

const { t } = useI18n()
const route = useRoute()
const moreOpen = ref(false)
const moreButton = ref<HTMLButtonElement | null>(null)
const morePanel = ref<HTMLElement | null>(null)
let previousOverflow: string | undefined
let desktopNavigationQuery: MediaQueryList | null = null
let desktopNavigationChangeHandler: ((event: MediaQueryListEvent) => void) | null = null

const activeNavigationKey = computed(() => getNavigationKey(route.meta.navigationKey))
const isMoreActive = computed(() => isMobileMoreNavigationKey(activeNavigationKey.value))

function closeMore() {
  moreOpen.value = false
}

async function dismissMore() {
  const path = route.fullPath
  closeMore()
  await nextTick()
  if (!moreOpen.value && route.fullPath === path && !desktopNavigationQuery?.matches) {
    moreButton.value?.focus()
  }
}

function toggleMore() {
  if (moreOpen.value) void dismissMore()
  else moreOpen.value = true
}

function dismissForCurrentLink(event: MouseEvent) {
  if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
  const link = event.currentTarget
  if (link instanceof HTMLAnchorElement && link.href === window.location.href) {
    void dismissMore()
  }
}

function restoreBodyOverflow() {
  if (previousOverflow === undefined) return
  document.body.style.overflow = previousOverflow
  previousOverflow = undefined
}

function focusableMoreElements() {
  if (!morePanel.value) return []

  return Array.from(
    morePanel.value.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  )
}

function handleMoreKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    void dismissMore()
    return
  }

  if (event.key !== 'Tab') return

  const focusable = focusableMoreElements()
  if (focusable.length === 0) return

  const first = focusable[0]
  const last = focusable[focusable.length - 1]

  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
}

watch(moreOpen, async (isOpen) => {
  if (isOpen) {
    previousOverflow ??= document.body.style.overflow
    document.body.style.overflow = 'hidden'
    await nextTick()
    if (moreOpen.value) focusableMoreElements()[0]?.focus()
  } else {
    restoreBodyOverflow()
  }
})

watch(
  () => route.fullPath,
  async () => {
    if (!moreOpen.value) return
    const panelHadFocus = morePanel.value?.contains(document.activeElement)
    const path = route.fullPath
    closeMore()
    await nextTick()
    // Route-path changes already focus main in LayoutResolver. For same-path
    // changes, recover only if the closing dialog owned and dropped focus.
    if (panelHadFocus && route.fullPath === path && document.activeElement === document.body) {
      document.getElementById('main-content')?.focus({ preventScroll: true })
    }
  },
)

onMounted(() => {
  if (typeof window === 'undefined') return

  desktopNavigationQuery = window.matchMedia('(min-width: 56.25rem)')
  desktopNavigationChangeHandler = async (event) => {
    if (!event.matches || !moreOpen.value) return
    const panelHadFocus = morePanel.value?.contains(document.activeElement)
    closeMore()
    await nextTick()
    if (panelHadFocus && desktopNavigationQuery?.matches && document.activeElement === document.body) {
      document.getElementById('main-content')?.focus({ preventScroll: true })
    }
  }

  if (desktopNavigationQuery.matches) {
    closeMore()
  }

  desktopNavigationQuery.addEventListener('change', desktopNavigationChangeHandler)
})

onBeforeUnmount(() => {
  if (desktopNavigationQuery && desktopNavigationChangeHandler) {
    desktopNavigationQuery.removeEventListener('change', desktopNavigationChangeHandler)
  }

  desktopNavigationQuery = null
  desktopNavigationChangeHandler = null
  restoreBodyOverflow()
})
</script>

<template>
  <nav class="mobile-bottom-nav safe-bottom" :aria-label="t('shell.mobile.primaryLabel')">
    <div class="mobile-bottom-nav__grid">
      <RouterLink
        v-for="item in appMobilePrimaryNavigationItems"
        :key="item.key"
        :to="item.to"
        class="interactive-surface mobile-bottom-nav__item"
        :class="{ 'is-active': activeNavigationKey === item.key }"
        :aria-current="activeNavigationKey === item.key ? 'page' : undefined"
      >
        <span class="mobile-bottom-nav__indicator" aria-hidden="true" />
        <BaseIcon :name="item.icon" size="sm" />
        <span>{{ t(item.labelKey) }}</span>
      </RouterLink>

      <button
        ref="moreButton"
        class="interactive-surface mobile-bottom-nav__item"
        :class="{ 'is-active': isMoreActive || moreOpen }"
        type="button"
        :aria-current="isMoreActive ? 'page' : undefined"
        :aria-expanded="moreOpen"
        aria-controls="app-mobile-more"
        aria-haspopup="dialog"
        @click="toggleMore"
      >
        <span class="mobile-bottom-nav__indicator" aria-hidden="true" />
        <span class="mobile-bottom-nav__more-icon" aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
        <span>{{ t('navigation.more.label') }}</span>
      </button>
    </div>
  </nav>

  <div
    v-if="moreOpen"
    class="mobile-menu-overlay mobile-menu-overlay--app"
    role="presentation"
    @click="dismissMore"
  />
  <section
    v-if="moreOpen"
    id="app-mobile-more"
    ref="morePanel"
    class="mobile-menu-panel mobile-menu-panel--bottom safe-bottom"
    role="dialog"
    aria-modal="true"
    :aria-label="t('navigation.more.label')"
    @keydown="handleMoreKeydown"
  >
    <div class="mobile-menu-panel__header">
      <p class="text-sm font-semibold text-[var(--color-text-primary)]">
        {{ t('navigation.more.label') }}
      </p>
      <button
        class="interactive-surface mobile-menu-panel__close"
        type="button"
        :aria-label="t('shell.landing.closeMenu')"
        @click="dismissMore"
      >
        <BaseIcon name="close" size="sm" />
      </button>
    </div>
    <nav class="mobile-menu-panel__links" :aria-label="t('navigation.more.label')">
      <RouterLink
        v-for="item in appMobileMoreNavigationItems"
        :key="item.key"
        :to="item.to"
        class="interactive-surface mobile-menu-panel__link"
        :class="{ 'is-active': activeNavigationKey === item.key }"
        :aria-current="activeNavigationKey === item.key ? 'page' : undefined"
        @click="dismissForCurrentLink"
      >
        <BaseIcon :name="item.icon" size="sm" />
        <span>{{ t(item.labelKey) }}</span>
      </RouterLink>
      <RouterLink
        :to="{ name: 'settings' }"
        class="interactive-surface mobile-menu-panel__link"
        @click="dismissForCurrentLink"
      >
        <BaseIcon name="settings" size="sm" />
        <span>{{ t('navigation.more.appearanceLanguage') }}</span>
      </RouterLink>
      <RouterLink
        :to="{ name: 'settings-data-sources' }"
        class="interactive-surface mobile-menu-panel__link"
        @click="dismissForCurrentLink"
      >
        <BaseIcon name="weather" size="sm" />
        <span>{{ t('navigation.more.dataManagement') }}</span>
      </RouterLink>
      <RouterLink
        :to="{ name: 'landing' }"
        class="interactive-surface mobile-menu-panel__link"
        @click="dismissForCurrentLink"
      >
        <BrandMark />
        <span>{{ t('navigation.more.about') }}</span>
      </RouterLink>
    </nav>
  </section>
</template>
