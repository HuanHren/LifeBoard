<script setup lang="ts">
import { ref } from 'vue'
import { useLandingScrollNarrative } from '@/modules/landing/composables/useLandingScrollNarrative'
import LandingHero from './components/LandingHero.vue'
import LandingStory from './components/LandingStory.vue'
import LandingDemo from './components/LandingDemo.vue'
import LandingEntry from './components/LandingEntry.vue'

const landingRoot = ref<HTMLElement | null>(null)
const { isReducedMotion, motionState } = useLandingScrollNarrative(landingRoot)
</script>

<template>
  <div ref="landingRoot" class="commercial-landing" :data-motion-state="motionState" :data-reduced-motion="isReducedMotion">
    <LandingHero />
    <LandingStory />
    <LandingDemo />
    <LandingEntry />
  </div>
</template>

<style src="./landing.css"></style>
