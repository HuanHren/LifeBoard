type Bounds = { left: number; top: number; right: number; bottom: number }

export interface WeatherEffectViewport {
  left: number
  top: number
  width: number
  height: number
  offsetX: number
  offsetY: number
}

/** DOM geometry and simulation share viewport CSS pixels, independent of backing scale. */
export function resolveEffectViewport(
  region: Bounds,
  viewport: Bounds,
  borderLeft = 0,
  borderTop = 0,
): WeatherEffectViewport | null {
  const left = Math.max(region.left, viewport.left)
  const top = Math.max(region.top, viewport.top)
  const width = Math.min(region.right, viewport.right) - left
  const height = Math.min(region.bottom, viewport.bottom) - top
  if (!(width >= 1 && height >= 1)) return null
  return { left, top, width, height, offsetX: left - region.left - borderLeft, offsetY: top - region.top - borderTop }
}

/** Filter by viewport overlap but retain the true signed slab, never a fabricated crop face. */
export function intersectEffectCards(
  viewport: Pick<WeatherEffectViewport, 'left' | 'top' | 'width' | 'height'>,
  cards: readonly Bounds[],
) {
  const right = viewport.left + viewport.width
  const bottom = viewport.top + viewport.height
  return cards.flatMap((card) => {
    if (card.bottom <= viewport.top || card.top >= bottom) return []
    const overlapWidth = Math.min(card.right, right) - Math.max(card.left, viewport.left)
    const overlapHeight = Math.min(card.bottom, bottom) - Math.max(card.top, viewport.top)
    if (!(overlapWidth >= 2 && overlapHeight >= 2)) return []
    return [{ x: card.left - viewport.left, y: card.top - viewport.top,
      width: card.right - card.left, height: card.bottom - card.top }]
  })
}

export function resolveEffectBackingScale(
  width: number,
  height: number,
  devicePixelRatio: number,
  dprCap: number,
  pixelBudget = 3_500_000,
) {
  const area = Math.max(1, width * height)
  const deviceScale = Math.max(1, Number.isFinite(devicePixelRatio) ? devicePixelRatio : 1)
  return Math.min(deviceScale, dprCap, Math.sqrt(pixelBudget / area), 4096 / Math.max(1, width, height))
}
