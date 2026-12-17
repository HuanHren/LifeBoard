/** Palette/overlay geometry reference: greywen/web-weather, 69ec744f (MIT). All clouds and fog textures here are generated at runtime. */
import type { WeatherConfig, WeatherType } from '../weatherTypes';
import type { createProceduralWeatherAssets } from './proceduralAssets';

type Assets = ReturnType<typeof createProceduralWeatherAssets>;

const PALETTES: Record<WeatherType, readonly [string, string]> = {
  sunny: ['oklch(74.6% .16 232.661)', 'oklch(90.1% .058 230.902)'],
  rainy: ['oklch(20.8% .042 265.755)', 'oklch(37.2% .044 257.287)'],
  snowy: ['oklch(27.8% .033 256.848)', 'oklch(70.7% .022 261.325)'],
  cloudy: ['oklch(70.4% .04 256.788)', 'oklch(92.9% .013 255.508)'],
  foggy: ['oklch(44.6% .043 257.281)', 'oklch(70.4% .04 256.788)'],
  icy: ['oklch(30.2% .056 229.695)', 'oklch(52% .105 223.128)'],
  hail: ['oklch(20.8% .042 265.755)', 'oklch(44.6% .043 257.281)'],
  sandstorm: ['oklch(41.4% .112 45.904)', 'oklch(55.4% .135 66.442)'],
};
const LEGACY_PALETTES: Record<WeatherType, readonly [string, string]> = {
  sunny: ['#38bdf8', '#bae6fd'], rainy: ['#0f172a', '#334155'], snowy: ['#1f2937', '#9ca3af'],
  cloudy: ['#94a3b8', '#e2e8f0'], foggy: ['#475569', '#94a3b8'], icy: ['#083344', '#0e7490'],
  hail: ['#0f172a', '#475569'], sandstorm: ['#78350f', '#a16207'],
};

export function backdropCss(weather: WeatherType) {
  return 'linear-gradient(to bottom,' + PALETTES[weather].join(',') + ')';
}

export function paintBackdrop(ctx: CanvasRenderingContext2D, w: number, h: number, weather: WeatherType) {
  const gradient = ctx.createLinearGradient(0, 0, 0, h);
  const [high, low] = PALETTES[weather];
  try {
    gradient.addColorStop(0, high);
    gradient.addColorStop(1, low);
  } catch {
    const [fallbackHigh, fallbackLow] = LEGACY_PALETTES[weather];
    gradient.addColorStop(0, fallbackHigh);
    gradient.addColorStop(1, fallbackLow);
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, w, h);
}

const CLOUDS = [
  { width: 1000, height: 447, period: 20, start: .04, gain: .18, tone: 'bright' },
  { width: 1000, height: 509, period: 15, start: .05, gain: .20, tone: 'overcast' },
  { width: 1579, height: 341, period: 17, start: .04, gain: .15, tone: 'bright' },
] as const;

/** On compact, wet scenes let an upper dark bank read separately from the falling foreground. */
export function mobileRainCloudStrength(width: number, weather: WeatherType, cloudCover: number) {
  if (width > 767 || (weather !== 'rainy' && weather !== 'hail') || !Number.isFinite(cloudCover)) return 0;
  return Math.min(1, Math.max(0, cloudCover)) * .21;
}

export function paintOverlays(
  ctx: CanvasRenderingContext2D, w: number, h: number, weather: WeatherType,
  config: WeatherConfig, assets: Assets, seconds: number,
) {
  ctx.save();
  try {
    if (weather === 'cloudy' || weather === 'rainy' || weather === 'hail') {
      const cover = config.cloudCover ?? .1;
      const bank = mobileRainCloudStrength(w, weather, cover);
      if (cover > 0) {
        ctx.beginPath();
        ctx.rect(0, 0, w, Math.min(500, h));
        ctx.clip();
        const speed = Math.max(.2, config.speed);
        if (bank > 0) {
          ctx.save();
          ctx.beginPath();
          const upper = Math.min(450, h * .55);
          ctx.rect(0, 0, w, upper);
          ctx.clip();
          const period = 1000;
          const x = -(seconds * speed * 26 % period) - 140;
          for (let left = x; left < w; left += period) {
            assets.drawCloud(ctx, left, -upper * .07, period, upper, { variant: 1, alpha: bank, tone: 'overcast' });
          }
          ctx.restore();
        }
        for (const [variant, band] of CLOUDS.entries()) {
          const x = -(seconds * speed / band.period * band.width % band.width);
          for (let left = x; left < w; left += band.width) {
            assets.drawCloud(ctx, left, 0, band.width, band.height, {
              variant, alpha: band.start + cover * band.gain, tone: band.tone,
            });
          }
        }
      }
    } else if (weather === 'foggy') {
      const density = config.fogDensity ?? .5;
      // The source CSS ellipse lists its two radii (120% × 80%), not diameters.
      const scaleX = w * 1.2;
      const scaleY = h * .8;
      ctx.save();
      ctx.translate(w * .5, h * .6);
      ctx.scale(scaleX, scaleY);
      const tint = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      tint.addColorStop(0, 'rgba(220,225,230,.95)');
      tint.addColorStop(.5, 'rgba(200,208,216,.7)');
      tint.addColorStop(1, 'rgba(180,190,200,.5)');
      ctx.globalAlpha = .55 + density * .4;
      ctx.fillStyle = tint;
      ctx.fillRect(-.5 / 1.2, -.6 / .8, 1 / 1.2, 1 / .8);
      ctx.restore();

      const depth = ctx.createLinearGradient(0, h, 0, 0);
      depth.addColorStop(0, 'rgba(230,235,240,.9)');
      depth.addColorStop(.30, 'rgba(225,230,235,.5)');
      depth.addColorStop(.60, 'rgba(215,222,228,.2)');
      depth.addColorStop(.85, 'rgba(215,222,228,0)');
      ctx.globalAlpha = .3 + density * .5;
      ctx.fillStyle = depth;
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 1;

      const bleed = w <= 640 ? 60 : 140;
      const tx = Math.sin(seconds * Math.PI / 60) * (w <= 640 ? 55 : 100);
      const ty = Math.sin(seconds * Math.PI / 90) * (w <= 640 ? 18 : 35);
      assets.drawFog(ctx, -bleed, -bleed, w + bleed * 2, h + bleed * 2,
        { variant: 0, alpha: .06 + density * .1, tone: 'overcast' });
      assets.drawFog(ctx, -bleed + tx, -bleed + ty, w + bleed * 2, h + bleed * 2,
        { variant: 1, alpha: .04 + density * .08, tone: 'bright' });
      assets.drawFog(ctx, -bleed - tx * .73, -bleed - ty, w + bleed * 2, h + bleed * 2,
        { variant: 2, alpha: .03 + density * .07, tone: 'bright' });
    }
  } finally {
    ctx.restore();
  }
}
