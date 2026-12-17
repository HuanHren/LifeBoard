<script setup lang="ts">
import { useI18n } from '@/i18n/useI18n'
const { t } = useI18n()
</script>

<template>
  <div class="min-h-dvh">
    <a class="skip-link" href="#main-content">{{ t('shell.skipToMain') }}</a>
    <main id="main-content" tabindex="-1">
      <slot />
    </main>
    <div id="app-overlay-root" />
  </div>
</template>
