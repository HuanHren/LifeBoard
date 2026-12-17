import { useCallback, useEffect, useRef, useState } from 'react';
import type { WeatherConfig, WeatherType } from './weatherTypes';

type Voice = {
  source: AudioBufferSourceNode;
  filter: BiquadFilterNode;
  gain: GainNode;
  pan: StereoPannerNode;
};

interface AudioSession {
  context: AudioContext;
  white: AudioBuffer;
  rumble: AudioBuffer;
  rain: Voice | null;
  wind: Voice | null;
  thunder: Voice | null;
  lastThunderAt: number;
}

const clamp = (value: number, min: number, max: number) =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;

function noiseBuffers(context: AudioContext) {
  const count = Math.ceil(context.sampleRate * 2);
  const white = context.createBuffer(1, count, context.sampleRate);
  const rumble = context.createBuffer(1, count, context.sampleRate);
  const whiteSamples = white.getChannelData(0);
  const rumbleSamples = rumble.getChannelData(0);
  let seed = 0x3b75a17;
  let low = 0;
  for (let i = 0; i < count; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const sample = seed / 2147483648 - 1;
    low += .041 * (sample - low);
    const edge = Math.min(1, i / 196, (count - 1 - i) / 196);
    whiteSamples[i] = sample * edge;
    rumbleSamples[i] = low * edge;
  }
  return { white, rumble };
}

function makeVoice(context: AudioContext, buffer: AudioBuffer, frequency: number, loop: boolean): Voice {
  const source = context.createBufferSource();
  const filter = context.createBiquadFilter();
  const gain = context.createGain();
  const pan = context.createStereoPanner();
  source.buffer = buffer;
  source.loop = loop;
  filter.type = loop ? 'bandpass' : 'lowpass';
  filter.frequency.value = frequency;
  filter.Q.value = .5;
  gain.gain.value = 0;
  source.connect(filter).connect(gain).connect(pan).connect(context.destination);
  return { source, filter, gain, pan };
}

function releaseVoice(voice: Voice | null) {
  if (!voice) return;
  voice.source.onended = null;
  try { voice.source.stop(); } catch { /* The oscillator may already have ended. */ }
  voice.source.disconnect();
  voice.filter.disconnect();
  voice.gain.disconnect();
  voice.pan.disconnect();
}

function mixAmbient(session: AudioSession, weather: WeatherType, config: WeatherConfig) {
  const { context } = session;
  if (context.state !== 'running') return;
  const rainAmount = weather === 'rainy' || weather === 'hail' ? clamp(config.particleCount / 320, 0, 1) : 0;
  const wind = Number.isFinite(config.wind) ? config.wind : 0;
  const windAmount = clamp(Math.abs(wind) / 5 + (weather === 'sandstorm' ? .22 : 0), 0, 1);
  const now = context.currentTime;

  if (!session.rain && rainAmount > 0) {
    session.rain = makeVoice(context, session.white, 1470, true);
    session.rain.source.start();
  }
  if (!session.wind && windAmount > 0) {
    session.wind = makeVoice(context, session.rumble, 250, true);
    session.wind.source.start();
  }
  session.rain?.gain.gain.setTargetAtTime(rainAmount * .038, now, .15);
  session.wind?.gain.gain.setTargetAtTime(windAmount * .086, now, .23);
  session.rain?.pan.pan.setTargetAtTime(clamp(wind / 5, -.65, .65), now, .2);
  session.wind?.pan.pan.setTargetAtTime(clamp(wind / 4, -.8, .8), now, .2);
}

/** In-memory, procedural sound. Only the explicit control may create or resume a context. */
export function useSceneAudio(weather: WeatherType, config: WeatherConfig, paused: boolean) {
  const [soundEnabled, setEnabled] = useState(false);
  const current = useRef<AudioSession | null>(null);
  const atmosphere = useRef({ weather, config });

  const dispose = useCallback(() => {
    const session = current.current;
    current.current = null;
    if (!session) return;
    releaseVoice(session.rain);
    releaseVoice(session.wind);
    releaseVoice(session.thunder);
    if (session.context.state !== 'closed') void session.context.close().catch(() => {});
  }, []);

  const disable = useCallback(() => {
    dispose();
    setEnabled(false);
  }, [dispose]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') disable();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      dispose();
    };
  }, [disable, dispose]);

  useEffect(() => {
    atmosphere.current = { weather, config };
    if (paused) {
      disable();
      return;
    }
    const session = current.current;
    if (!session) return;
    try { mixAmbient(session, weather, config); } catch { disable(); }
  }, [weather, config, paused, disable]);

  const setSoundEnabled = useCallback((next: boolean) => {
    if (!next) {
      disable();
      return;
    }
    if (paused || document.visibilityState !== 'visible' || navigator.userActivation?.isActive === false ||
        current.current || typeof window.AudioContext !== 'function') return;
    let context: AudioContext | null = null;
    try {
      context = new window.AudioContext();
      const session: AudioSession = {
        context, ...noiseBuffers(context), rain: null, wind: null, thunder: null,
        lastThunderAt: -Infinity,
      };
      const ready = context.resume(); // Resume synchronously inside the click/keyboard event.
      current.current = session;
      setEnabled(true);
      void ready.then(() => {
        if (current.current !== session) return;
        if (document.visibilityState !== 'visible') disable();
        else mixAmbient(session, atmosphere.current.weather, atmosphere.current.config);
      }).catch(() => {
        if (current.current === session) disable();
      });
    } catch {
      disable();
      if (context && context.state !== 'closed') void context.close().catch(() => {});
    }
  }, [disable, paused]);

  const playThunder = useCallback(() => {
    const session = current.current;
    if (!session || paused || document.visibilityState !== 'visible' || session.context.state !== 'running') return;
    const now = session.context.currentTime;
    if (session.thunder || now - session.lastThunderAt < 6) return;
    try {
      const voice = makeVoice(session.context, session.rumble, 215, false);
      session.thunder = voice;
      session.lastThunderAt = now;
      voice.gain.gain.setValueAtTime(.001, now);
      voice.gain.gain.exponentialRampToValueAtTime(.11, now + .08);
      voice.gain.gain.exponentialRampToValueAtTime(.001, now + 1.32);
      voice.source.onended = () => {
        if (session.thunder === voice) session.thunder = null;
        releaseVoice(voice);
      };
      voice.source.start();
      voice.source.stop(now + 1.35);
    } catch {
      disable();
    }
  }, [paused, disable]);

  return { soundEnabled, setSoundEnabled, playThunder };
}
