import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = () => readFileSync(new URL('./sceneTokens.css', import.meta.url), 'utf8')
const expected = ['night-rain','night-haze','day-clear','twilight-dusk','night-clear','day-cloudy','night-cloudy','day-rain','thunderstorm','day-snow-icy','night-snow-icy','fog','day-haze-dust','light-sheet']
type RGB = number[]
const luminance = (rgb: RGB) => rgb.map((s) => s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4).reduce((n,c,i) => n + c * [.2126,.7152,.0722][i]!, 0)
const mix = (fg: RGB, bg: RGB, alpha: number) => fg.map((c,i) => c * alpha + bg[i]! * (1-alpha))
const contrast = (a: RGB,b:RGB) => (Math.max(luminance(a),luminance(b))+.05)/(Math.min(luminance(a),luminance(b))+.05)
const black = [0,0,0], white = [1,1,1]
const token = (block:string,name:string) => {
  const value = block.match(new RegExp('--wx-' + name + ':\\s*([^;]+);'))?.[1]
  if (!value) throw new Error('Missing --wx-' + name)
  return value
}
const rgb = (block:string,name:string) => {
  const match = token(block,name).match(/^rgb\((\d+) (\d+) (\d+)(?: \/ ([.\d]+))?\)$/)
  if (!match) throw new Error('Invalid RGB ' + name)
  return { channels: match.slice(1,4).map((n) => Number(n) / 255), alpha: Number(match[4] ?? 1) }
}

describe('weather scene CSS tokens and composite contrast', () => {
  it('defines 13 distinct opaque sRGB sky fallbacks and an independent light sheet', () => {
    const source = css()
    const matches = [...source.split('@supports (color: oklch')[0]!.matchAll(/\[data-wx-scene="([^"]+)"\] \{([^}]+)\}/g)]
    expect(matches.map((m) => m[1])).toEqual(expected)
    expect(new Set(matches.slice(0,-1).map((m) => [1,2,3].map(i => token(m[2]!, 'sky-'+i)).join(';'))).size).toBe(13)
    expect(matches.at(-1)![2]).not.toMatch(/--wx-sky-[123]:/)
    expect(source).toContain('@media (prefers-reduced-transparency: reduce)')
    expect(source).toContain('@supports not')
  })
  it('preserves the supplied OKLCH tuples exactly', () => {
    const source = css().split('@supports (color: oklch')[1]!
    const supplied = `night-rain|.24 .042 245;.31 .048 242;.20 .036 248|.26 .038 244/.56|.25 .036 244|.88 .020 240/.16|.97 .008 240;.86 .022 240;.76 .026 240
night-haze|.28 .032 68;.36 .038 64;.22 .028 62|.28 .032 65/.58|.27 .030 65|.90 .020 72/.16|.97 .008 72;.87 .020 72;.78 .024 70
day-clear|.48 .125 248;.58 .105 238;.66 .078 226|.27 .064 246/.56|.28 .062 246|.95 .012 235/.22|.98 .005 240;.91 .014 238;.84 .018 236
twilight-dusk|.32 .075 268;.48 .105 25;.60 .115 52|.26 .055 285/.56|.26 .050 285|.93 .025 55/.20|.98 .006 60;.89 .018 55;.80 .022 50
night-clear|.16 .045 260;.22 .055 255;.27 .052 248|.21 .042 256/.54|.20 .040 256|.88 .022 248/.15|.97 .008 250;.86 .022 248;.76 .025 246
day-cloudy|.46 .042 238;.56 .036 232;.63 .028 226|.29 .036 236/.54|.30 .034 236|.92 .012 235/.20|.98 .005 235;.89 .015 235;.81 .018 235
night-cloudy|.22 .028 250;.28 .032 246;.20 .024 252|.25 .026 248/.56|.24 .025 248|.88 .015 245/.15|.97 .006 245;.86 .018 245;.76 .020 245
day-rain|.38 .045 240;.47 .048 236;.54 .040 232|.27 .042 238/.54|.28 .040 238|.90 .016 236/.18|.98 .006 238;.88 .018 236;.80 .022 236
thunderstorm|.18 .048 265;.26 .056 258;.20 .042 262|.22 .046 262/.58|.21 .044 262|.86 .028 258/.18|.98 .006 255;.87 .022 255;.77 .026 255
day-snow-icy|.52 .038 232;.61 .032 226;.68 .025 220|.28 .040 232/.58|.28 .038 232|.95 .012 228/.24|.98 .005 230;.91 .014 230;.84 .018 230
night-snow-icy|.23 .044 240;.30 .050 236;.22 .038 242|.25 .042 238/.56|.24 .040 238|.90 .020 235/.18|.98 .006 235;.88 .018 235;.78 .022 235
fog|.48 .018 228;.58 .014 224;.65 .012 220|.29 .020 226/.56|.29 .018 226|.93 .008 225/.20|.98 .004 225;.89 .010 225;.81 .012 225
day-haze-dust|.46 .058 72;.55 .068 68;.62 .060 64|.28 .048 66/.56|.28 .045 66|.92 .020 72/.18|.98 .006 75;.89 .018 74;.81 .022 72
light-sheet||.98 .004 240/.94|.98 .004 240|.88 .012 245/.90|.20 .018 248;.42 .020 246;.50 .018 245`
    const names = ['sky-1','sky-2','sky-3','glass','surface','border','text-primary','text-secondary','text-muted']
    for (const row of supplied.split('\n')) {
      const [scene,sky,glass,surface,border,text] = row.split('|') as [string,string,string,string,string,string]
      const block = source.match(new RegExp('\\[data-wx-scene="' + scene + '"\\] \\{([^}]+)\\}'))![1]!
      const tuples = [...(sky ? sky.split(';') : ['', '', '']),glass,surface,border,...text.split(';')]
      for (const [i, value] of tuples.entries()) {
        if (value) expect(token(block,names[i]!)).toBe('oklch(' + value.replace('/', ' / ') + ')')
      }
    }
  })
  it.each(expected)('keeps large UI and normal text readable in %s, including white-cloud/black backdrop extrema', (scene) => {
    const source = css()
    const block = source.match(new RegExp('\\[data-wx-scene="' + scene + '"\\] \\{([^}]+)\\}'))![1]!
    const surface = rgb(block,'surface').channels
    const glass = rgb(block,'glass')
    const backgrounds = [surface]
    if (scene === 'light-sheet') {
      backgrounds.push(mix(glass.channels,black,glass.alpha))
    } else {
      backgrounds.push(mix(glass.channels,mix(black,white,Number(token(block,'glass-shade'))),glass.alpha))
      backgrounds.push(mix(black, white, Number(token(block,'hero-shade'))))
    }
    for (const background of backgrounds) {
      for (const name of ['text-primary','text-secondary','text-muted']) {
        expect(contrast(rgb(block,name).channels,background)).toBeGreaterThanOrEqual(4.5)
      }
      expect(contrast(rgb(block,'ui-line').channels,background)).toBeGreaterThanOrEqual(3)
    }
  })
})
