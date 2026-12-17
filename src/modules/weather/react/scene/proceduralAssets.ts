export type ProceduralWeatherTone = 'bright' | 'overcast' | 'storm' | 'night' | 'dust'
export type ProceduralWeatherTile = 'cloud' | 'fog'

export interface ProceduralWeatherDrawOptions {
  /** Three cloud strata, or fog base (0) and drifting wisps (1 / 2). */
  variant?: number
  alpha?: number
  tone?: ProceduralWeatherTone
  dpr?: number
}

type TileCanvas = OffscreenCanvas | HTMLCanvasElement
type TileContext = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D
type Color = readonly [red: number, green: number, blue: number]
const MAX_CACHED_TILES = 12
const MAX_CHANNEL = 255
const cloudRatios = [447 / 1000, 509 / 1000, 341 / 1579] as const
const fogRatios = [1000 / 1600, 1038 / 1920] as const

function clamp(value: number, lo = 0, hi = 1) {
  return Math.max(lo, Math.min(hi, value))
}

function smooth(from: number, to: number, value: number) {
  const x = clamp((value - from) / (to - from))
  return x * x * (3 - 2 * x)
}

function mix(a: number, b: number, amount: number) {
  return a + (b - a) * amount
}

function lattice(x: number, y: number, seed: number) {
  let k = Math.imul(x, 104_729) ^ Math.imul(y, 1_299_709) ^ seed
  k = Math.imul(k ^ (k >>> 16), 0x45d9f3b)
  k = Math.imul(k ^ (k >>> 16), 0x45d9f3b)
  return ((k ^ (k >>> 16)) >>> 0) / 4_294_967_296
}

/** Coherent original noise, periodic horizontally for the repeat-x strata. */
function noise(x: number, y: number, nx: number, ny: number, seed: number) {
  const xx = (x - Math.floor(x)) * nx
  const yy = y * ny
  const ix = Math.floor(xx), iy = Math.floor(yy)
  const dx = xx - ix, dy = yy - iy
  const tx = dx * dx * (3 - 2 * dx), ty = dy * dy * (3 - 2 * dy)
  const jx = ix + 1 === nx ? 0 : ix + 1
  return mix(
    mix(lattice(ix, iy, seed), lattice(jx, iy, seed), tx),
    mix(lattice(ix, iy + 1, seed), lattice(jx, iy + 1, seed), tx),
    ty,
  )
}

function chooseVariant(kind: ProceduralWeatherTile, variant: number) {
  if (!Number.isFinite(variant)) return 0
  return kind === 'cloud' ? clamp(Math.trunc(variant), 0, 2) : variant > 0 ? 1 : 0
}

function cloudPaint(variant: number, tone: ProceduralWeatherTone): Color {
  if (variant === 1) {
    if (tone === 'dust') return [58, 33, 21]
    if (tone === 'night') return [13, 20, 34]
    if (tone === 'storm') return [17, 22, 31]
    return [17, 17, 17]
  }
  if (tone === 'dust') return [242, 200, 149]
  if (tone === 'night') return [211, 224, 244]
  if (tone === 'storm') return [239, 244, 253]
  if (tone === 'overcast') return [248, 250, 253]
  return [255, 255, 255]
}

function fogPaint(tone: ProceduralWeatherTone): Color {
  if (tone === 'dust') return [250, 216, 174]
  if (tone === 'night') return [205, 217, 234]
  if (tone === 'storm') return [229, 237, 247]
  return [255, 255, 255]
}

/**
 * Generate alpha fields in code from an independent seeded noise model.
 * The two high banks can repeat horizontally without a seam. No photos,
 * SVG masks, encoded bytes, URLs, or browser globals are needed for this step.
 */
export function rasterizeProceduralWeatherTile(
  kind: ProceduralWeatherTile, variant: number, tone: ProceduralWeatherTone,
  seed: number, requestedWidth: number, requestedHeight: number,
): Uint8ClampedArray {
  const width = Number.isFinite(requestedWidth) ? clamp(Math.trunc(requestedWidth), 1, 512) : 1
  const height = Number.isFinite(requestedHeight) ? clamp(Math.trunc(requestedHeight), 1, 288) : 1
  const layer = chooseVariant(kind, variant)
  const localSeed = (seed | 0) ^ (kind === 'fog' ? 0x4d10207f : 0x19d12f5b) ^ Math.imul(layer, 916_801)
  const color = kind === 'cloud' ? cloudPaint(layer, tone) : fogPaint(tone)
  const pixels = new Uint8ClampedArray(width * height * 4)

  for (let row = 0, p = 0; row < height; row++) {
    const y = row / Math.max(1, height - 1)
    for (let col = 0; col < width; col++, p += 4) {
      const x = col / Math.max(1, width - 1)
      const weathering = noise(x, y, 7, 5, localSeed)
      const dy = (weathering - 0.5) * (kind === 'fog' ? 0.32 : 0.23)
      const detail = noise(x + dy * 0.19, y + dy, 18, 13, localSeed ^ 0x55f741)
      const fine = noise(x, y + dy * 0.46, 41, 29, localSeed ^ 0x132ff9)
      const turbulence = weathering * 0.53 + detail * 0.34 + fine * 0.13
      let alpha: number
      if (kind === 'cloud' && layer < 2) {
        // Long stratocumulus sheets, thick at the top and torn/faint below.
        const rim = (layer === 0 ? 0.58 : 0.53)
          + (noise(x, 0.24, 7, 2, localSeed ^ 0x7c199) - 0.5) * 0.32
          + (detail - 0.5) * 0.11
        const weight = 0.69 + turbulence * 0.37 + 0.12 * Math.sin(Math.PI * Math.min(1, y * 1.7))
        alpha = weight * (1 - smooth(rim - 0.2, rim + 0.24, y))
          + 0.06 * turbulence * (1 - smooth(0.71, 1, y))
      } else if (kind === 'cloud') {
        // Broken thin white strata crossing in from the right, not a third solid slab.
        const gate = smooth(0.47, 0.68, x) * (1 - smooth(0.91, 1, x))
        const band = 0.29 + (x - 0.59) * 1.09 + (weathering - 0.5) * 0.41
        const within = 1 - smooth(0.09, 0.32, Math.abs(y - band))
        const fringe = smooth(0.25, 0.73, turbulence + within * 0.36)
        alpha = gate * within * fringe * (1 - smooth(0.82, 1, y))
      } else if (layer === 0) {
        // A muted, opaque smoke grayscale. The caller paints it at low opacity.
        const plume = noise(x + (detail - 0.5) * 0.16, y + dy, 4, 4, localSeed ^ 0x2ee223)
        const lower = smooth(0.1, 0.66, y) * (1 - 0.25 * smooth(0.7, 1, y))
        const light = clamp(0.05 + plume * 0.35 + turbulence * 0.45 + lower * 0.25)
        const warmth = tone === 'dust' ? 22 : 0
        pixels[p] = Math.round(light * 213 + warmth)
        pixels[p + 1] = Math.round(light * 219 + warmth * 0.37)
        pixels[p + 2] = Math.round(light * 222 - warmth * 0.55)
        pixels[p + 3] = MAX_CHANNEL
        continue
      } else {
        // Soft alpha smoke: broad central body with irregular wispy fade and spindrift.
        const dx = (x - 0.54 + dy * 0.31) / 0.5
        const fy = (y - 0.56 + (detail - 0.5) * 0.16) / 0.45
        const body = 1 - smooth(0.29, 1.17, dx * dx + fy * fy)
        const plume = smooth(0.22, 0.87, turbulence + 0.32 * body)
        alpha = body * plume * smooth(0.045, 0.31, y) * (1 - smooth(0.72, 0.99, y))
      }
      pixels[p] = color[0]
      pixels[p + 1] = color[1]
      pixels[p + 2] = color[2]
      pixels[p + 3] = Math.round(clamp(alpha) * MAX_CHANNEL)
    }
  }
  return pixels
}

function makeCanvas(width: number, height: number, owner: Document | undefined): { canvas: TileCanvas; context: TileContext } | null {
  if (typeof OffscreenCanvas !== 'undefined') {
    try {
      const canvas = new OffscreenCanvas(width, height)
      const context = canvas.getContext('2d')
      if (context) return { canvas, context }
    } catch {
      // Older browsers can still create a detached HTML canvas.
    }
  }
  if (!owner) return null
  const element = owner.createElement('canvas')
  element.width = width
  element.height = height
  const context = element.getContext('2d')
  return context ? { canvas: element, context } : null
}

/** Cached Media-free textures; the existing scene frame owns all movement and resize. */
export function createProceduralWeatherAssets(seed = 0x2195f03c) {
  const cache = new Map<string, TileCanvas>()
  let disposed = false

  function draw(
    kind: ProceduralWeatherTile, ctx: CanvasRenderingContext2D, x: number, y: number,
    width: number, height: number, options: ProceduralWeatherDrawOptions,
  ) {
    const requestedAlpha = options.alpha ?? 1
    if (disposed || ![x, y, width, height, requestedAlpha].every(Number.isFinite) ||
        width <= 0 || height <= 0 || requestedAlpha <= 0) return
    const variant = chooseVariant(kind, options.variant ?? 0)
    const tone = options.tone ?? 'bright'
    const dpr = options.dpr ?? ctx.getTransform().a
    // Texture detail is subpixel-soft by design; never allocate a viewport/DPR-sized bitmap.
    const rasterWidth = Number.isFinite(dpr) && Math.abs(dpr) > 1.4 ? 384 : 288
    const ratios = kind === 'cloud' ? cloudRatios : fogRatios
    const rasterHeight = Math.round(rasterWidth * ratios[variant]!)
    const key = kind + ':' + variant + ':' + tone + ':' + rasterWidth
    let tile = cache.get(key)
    if (tile) {
      cache.delete(key)
      cache.set(key, tile)
    } else {
      const generated = makeCanvas(rasterWidth, rasterHeight, ctx.canvas.ownerDocument)
      if (generated) {
        const image = generated.context.createImageData(rasterWidth, rasterHeight)
        image.data.set(rasterizeProceduralWeatherTile(kind, variant, tone, seed, rasterWidth, rasterHeight))
        generated.context.putImageData(image, 0, 0)
        tile = generated.canvas
        cache.set(key, tile)
        if (cache.size > MAX_CACHED_TILES) {
          const oldest = cache.keys().next().value
          if (oldest !== undefined) {
            const old = cache.get(oldest)!
            old.width = 1
            old.height = 1
            cache.delete(oldest)
          }
        }
      }
    }
    ctx.save()
    ctx.globalAlpha *= clamp(requestedAlpha)
    if (tile) ctx.drawImage(tile, x, y, width, height)
    else {
      const rgb = kind === 'cloud' ? cloudPaint(variant, tone) : fogPaint(tone)
      const grad = ctx.createLinearGradient(0, y, 0, y + height)
      const rgba = (alpha: number) => 'rgba(' + rgb.join(',') + ',' + alpha + ')'
      grad.addColorStop(0, rgba(kind === 'cloud' && variant !== 2 ? 0.75 : 0))
      grad.addColorStop(kind === 'cloud' ? 0.33 : 0.56, rgba(0.62))
      grad.addColorStop(1, rgba(0))
      const left = kind === 'cloud' && variant === 2 ? x + width * 0.52 : x
      ctx.fillStyle = grad
      ctx.fillRect(left, y, x + width - left, height)
    }
    ctx.restore()
  }

  return {
    drawCloud(
      ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number,
      options: ProceduralWeatherDrawOptions = {},
    ) {
      draw('cloud', ctx, x, y, width, height, options)
    },
    drawFog(
      ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number,
      options: ProceduralWeatherDrawOptions = {},
    ) {
      draw('fog', ctx, x, y, width, height, options)
    },
    dispose() {
      disposed = true
      for (const tile of cache.values()) {
        tile.width = 1
        tile.height = 1
      }
      cache.clear()
    },
  }
}
