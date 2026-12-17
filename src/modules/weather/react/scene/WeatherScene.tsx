'use client';

import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import type { WeatherConfig, WeatherType } from '../weatherTypes';
import { backdropCss } from './sceneAtmosphere';
import { startWeatherCanvas } from './upstreamCanvas';
import { createMobileWeatherForeground } from './mobileWeatherForeground';

export interface WeatherSceneProps {
  weather: WeatherType;
  sunProgress: number;
  config: WeatherConfig;
  paused: boolean;
  duration: number;
  onLightningStrike?: () => void;
  onFpsUpdate?: (fps: number) => void;
  foregroundCanvas?: RefObject<HTMLCanvasElement | null>;
}

const stageStyle = {
  position: 'fixed', inset: 0, overflow: 'hidden', pointerEvents: 'none', zIndex: 0,
} as const;
const canvasStyle = { position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' } as const;

/** Original scene geometry with one motion owner, plus a frozen outgoing frame during crossfades. */
export default function WeatherScene(props: WeatherSceneProps) {
  const active = useRef<HTMLCanvasElement>(null);
  const outgoing = useRef<HTMLCanvasElement>(null);
  const animation = useRef<Animation | null>(null);
  const previous = useRef<WeatherType | null>(null);
  const engine = useRef<ReturnType<typeof startWeatherCanvas>>(undefined);
  const latest = useRef(props);
  const lastStrike = useRef(-Infinity);

  useLayoutEffect(() => {
    latest.current = props;
    engine.current?.sync();
  }, [props]);

  useLayoutEffect(() => {
    const canvas = active.current;
    const snapshot = outgoing.current;
    if (!canvas || !snapshot) return;
    animation.current?.cancel();
    animation.current = null;
    const isReduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const isBlending = previous.current !== null && previous.current !== props.weather
      && !isReduced && document.visibilityState === 'visible' && typeof snapshot.animate === 'function';
    snapshot.style.opacity = '0';
    if (isBlending && canvas.width > 0 && canvas.height > 0) {
      snapshot.width = canvas.width;
      snapshot.height = canvas.height;
      const ctx = snapshot.getContext('2d');
      if (ctx) {
        ctx.drawImage(canvas, 0, 0);
        const seconds = Math.max(.5, Math.min(8, Number.isFinite(latest.current.duration) ? latest.current.duration : 2));
        const fade = snapshot.animate([{ opacity: 1 }, { opacity: 0 }], {
          duration: seconds * 1000, easing: 'ease-in-out',
        });
        animation.current = fade;
        fade.onfinish = () => {
          if (animation.current === fade) snapshot.width = 1;
        };
      }
    }

    let foreground: ReturnType<typeof createMobileWeatherForeground> | undefined;
    let connectedCanvas: HTMLCanvasElement | null = null;
    let foregroundUnavailable = false;
    const drawsPrecipitation = ['rainy', 'snowy', 'hail', 'icy'].includes(props.weather);
    previous.current = props.weather;
    engine.current = startWeatherCanvas(canvas, {
      weather: props.weather,
      readConfig: () => latest.current.config,
      isPaused: () => latest.current.paused,
      sunProgress: () => latest.current.sunProgress,
      canStrike(now) {
        if (now - lastStrike.current < 6000) return false;
        lastStrike.current = now;
        return true;
      },
      onLightningStrike: () => latest.current.onLightningStrike?.(),
      onFpsUpdate: (fps) => latest.current.onFpsUpdate?.(fps),
      ...(drawsPrecipitation && { onForegroundFrame(now: number, config: WeatherConfig, motion: boolean) {
        const layer = latest.current.foregroundCanvas?.current ?? null;
        if (foregroundUnavailable || !layer || window.innerWidth > 767) {
          foreground?.dispose();
          foreground = undefined;
          connectedCanvas = null;
          return;
        }
        if (motion && connectedCanvas !== layer) {
          foreground?.dispose();
          const root = layer.closest<HTMLElement>('[data-qa="live-weather-root"]');
          if (!root) return;
          connectedCanvas = layer;
          try { foreground = createMobileWeatherForeground(layer, root, props.weather); }
          catch { foregroundUnavailable = true; layer.removeAttribute('data-active'); }
        }
        foreground?.frame(now, config, motion);
      } }),
    });

    return () => {
      foreground?.dispose();
      engine.current?.dispose();
      engine.current = undefined;
    };
  }, [props.weather]);

  useEffect(() => {
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');
    const stopFade = () => {
      if (reduce.matches || document.visibilityState !== 'visible') {
        animation.current?.cancel();
        if (outgoing.current) outgoing.current.width = 1;
      }
    };
    reduce.addEventListener('change', stopFade);
    document.addEventListener('visibilitychange', stopFade);
    return () => {
      animation.current?.cancel();
      reduce.removeEventListener('change', stopFade);
      document.removeEventListener('visibilitychange', stopFade);
    };
  }, []);

  return (
    <div
      data-qa="react-weather-scene"
      data-scene-weather={props.weather}
      aria-hidden="true"
      style={{ ...stageStyle, backgroundImage: backdropCss(props.weather) }}
    >
      <canvas ref={active} data-qa="react-weather-canvas" style={canvasStyle} />
      <canvas ref={outgoing} width={1} height={1} style={{ ...canvasStyle, opacity: 0 }} />
    </div>
  );
}
