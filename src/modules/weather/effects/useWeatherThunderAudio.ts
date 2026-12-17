import { readonly, shallowRef } from 'vue'

type AmbientVoice = { source: AudioBufferSourceNode; filter: BiquadFilterNode; volume: GainNode }

/** Generated sound is quiet, opt-in through a real gesture, and scoped to this region. */
export function useWeatherEffectAudio() {
  const enabled = shallowRef(false)
  const unavailable = shallowRef(false)
  let context: AudioContext | null = null
  let buffers: { white: AudioBuffer; low: AudioBuffer } | null = null
  let strike: AudioBufferSourceNode | null = null
  let rainVoice: AmbientVoice | null = null
  let windVoice: AmbientVoice | null = null
  let rainLevel = 0
  let windLevel = 0
  let allowed = false

  function makeBuffers(ctx: AudioContext) {
    if (buffers) return buffers
    const sampleCount = Math.floor(ctx.sampleRate * 2)
    const white = ctx.createBuffer(1, sampleCount, ctx.sampleRate)
    const low = ctx.createBuffer(1, sampleCount, ctx.sampleRate)
    const whiteSamples = white.getChannelData(0)
    const lowSamples = low.getChannelData(0)
    let seed = 0x3b75a17
    let rumble = 0
    for (let i = 0; i < sampleCount; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      const noise = (seed / 4294967296) * 2 - 1
      rumble += 0.04 * (noise - rumble)
      const edge = Math.min(1, i / 256, (sampleCount - 1 - i) / 256)
      whiteSamples[i] = noise * edge
      lowSamples[i] = rumble * edge
    }
    return (buffers = { white, low })
  }

  function stopNode(source: AudioBufferSourceNode | null) {
    if (!source) return
    try { source.stop() } catch { /* Already ended. */ }
    source.disconnect()
  }

  function stopAmbient(voice: AmbientVoice | null) {
    if (!voice) return
    stopNode(voice.source)
    voice.filter.disconnect()
    voice.volume.disconnect()
  }

  function stopAll() {
    stopNode(strike)
    stopAmbient(rainVoice)
    stopAmbient(windVoice)
    strike = rainVoice = windVoice = null
  }

  function ambientVoice(
    ctx: AudioContext,
    voice: AmbientVoice | null,
    strength: number,
    kind: 'rain' | 'wind',
  ): AmbientVoice | null {
    if (!voice && strength < 0.002) return null
    if (!voice) {
      const source = ctx.createBufferSource()
      const { white, low } = makeBuffers(ctx)
      source.buffer = kind === 'rain' ? white : low
      source.loop = true
      const filter = ctx.createBiquadFilter()
      filter.type = 'bandpass'
      filter.frequency.value = kind === 'rain' ? 1450 : 260
      filter.Q.value = kind === 'rain' ? 0.45 : 0.6
      const volume = ctx.createGain()
      volume.gain.value = 0
      source.connect(filter).connect(volume).connect(ctx.destination)
      source.start()
      voice = { source, filter, volume }
    }
    voice.volume.gain.setTargetAtTime(strength * (kind === 'rain' ? 0.035 : 0.095), ctx.currentTime, 0.16)
    return voice
  }

  function syncAmbient() {
    const ctx = context
    if (!ctx || ctx.state !== 'running' || !enabled.value || !allowed) return
    rainVoice = ambientVoice(ctx, rainVoice, rainLevel, 'rain')
    windVoice = ambientVoice(ctx, windVoice, windLevel, 'wind')
  }

  function sync() {
    const ctx = context
    if (!ctx || ctx.state === 'closed') return
    if (enabled.value && allowed) {
      void ctx.resume().then(() => {
        if (context === ctx) syncAmbient()
      }).catch(() => {})
    } else {
      stopAll()
      void ctx.suspend().catch(() => {})
    }
  }

  function setAllowed(next: boolean) {
    if (allowed === next) return
    allowed = next
    sync()
  }

  function setAtmosphere(rain: number, wind: number) {
    rainLevel = Math.max(0, Math.min(1, rain))
    windLevel = Math.max(0, Math.min(1, wind))
    syncAmbient()
  }

  /** May only be called directly by the sound-control change event. */
  function toggleFromGesture(next: boolean) {
    if (!next) {
      enabled.value = false
      sync()
      return
    }
    if (!allowed) return
    try {
      if (!context) context = new AudioContext()
      enabled.value = true
      sync()
    } catch {
      enabled.value = false
      unavailable.value = true
    }
  }

  function playThunder() {
    const ctx = context
    if (!ctx || ctx.state !== 'running' || !allowed || !enabled.value) return
    stopNode(strike)
    const node = ctx.createBufferSource()
    const filter = ctx.createBiquadFilter()
    const volume = ctx.createGain()
    filter.type = 'lowpass'
    filter.frequency.value = 210
    volume.gain.setValueAtTime(0, ctx.currentTime)
    volume.gain.linearRampToValueAtTime(0.18, ctx.currentTime + 0.09)
    volume.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 1.22)
    node.buffer = makeBuffers(ctx).low
    node.connect(filter).connect(volume).connect(ctx.destination)
    node.onended = () => {
      node.disconnect()
      filter.disconnect()
      volume.disconnect()
      if (strike === node) strike = null
    }
    strike = node
    node.start()
    node.stop(ctx.currentTime + 1.23)
  }

  function dispose() {
    stopAll()
    const ctx = context
    context = null
    buffers = null
    enabled.value = false
    if (ctx && ctx.state !== 'closed') void ctx.close().catch(() => {})
  }

  return { enabled: readonly(enabled), unavailable: readonly(unavailable), setAllowed, setAtmosphere, toggleFromGesture, playThunder, dispose }
}
