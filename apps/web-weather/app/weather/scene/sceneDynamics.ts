const clamp01 = (value: number) => Math.min(1, Math.max(0, value))
const round = (value: number) => Math.round(value * 1e5) / 1e5

export function sceneStep(previous: number | undefined, now: number) {
  if (previous === undefined || !Number.isFinite(now)) return 1 / 60
  return Math.max(0, Math.min(.05, (now - previous) / 1000))
}

export function sceneBacking(width: number, height: number, deviceRatio: number, lowerQuality: boolean) {
  const scale = Math.min((Number.isFinite(deviceRatio) && deviceRatio > 0) ? deviceRatio : 1, lowerQuality ? 1.5 : 2)
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)), scale }
}

export function createQualityMeter() {
  const recent = new Float32Array(30)
  let next = 0, length = 0, sum = 0, restored = 0, lower = false
  function clearWindow() { recent.fill(0); length = 0; sum = 0; next = 0; restored = 0 }
  return {
    push(ms: number) {
      if (!Number.isFinite(ms) || ms <= 0) return lower
      if (lower) {
        restored = ms < 23 ? restored + 1 : 0
        if (restored >= 90) { lower = false; clearWindow() }
      } else {
        sum += ms - recent[next]!
        recent[next] = ms
        next = (next + 1) % recent.length
        length = Math.min(length + 1, recent.length)
        if (length === recent.length && sum / length > 33) { lower = true; clearWindow() }
      }
      return lower
    },
    reset() { clearWindow() },
  }
}

export function blendProgress(elapsed: number) {
  const t = clamp01(elapsed / 800)
  return t < .5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2
}

export function sceneScroll(scrollY: number) {
  const y = Math.max(0, Number.isFinite(scrollY) ? scrollY : 0)
  const t = clamp01(y / 220)
  const s = t * t * (3 - 2 * t)
  return {
    scrim: round(.04 + .42 * s), heroOpacity: round(1 - clamp01(y / 150)), heroY: y === 0 ? 0 : round(-y * .18),
    barOpacity: round(clamp01((y - 120) / 80)),
  }
}
