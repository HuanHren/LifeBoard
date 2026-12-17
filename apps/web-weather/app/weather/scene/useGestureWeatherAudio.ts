import { useCallback, useEffect, useRef, useState } from 'react';
import type { WeatherVisualKind, WeatherVisualIntensity } from '../visualModel';

type AudioVisual = { kind: WeatherVisualKind; intensity: WeatherVisualIntensity; thunder: boolean };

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
  armed: boolean;
  resumeTimeout?: ReturnType<typeof setTimeout>;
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

export function mayEnableWeatherAudio(paused: boolean, visibility: DocumentVisibilityState, activation: boolean | undefined) {
  return !paused && visibility === 'visible' && activation !== false;
}

export function weatherAudioMix(visual: AudioVisual | null, wind: number) {
  if (!visual) return { precipitation: 0, windLevel: 0, pan: 0 };
  const weight = { light: .18, moderate: .4, heavy: .66, storm: .9 }[visual.intensity];
  const precipitation = visual.kind === 'rain' || visual.kind === 'hail' ? weight : visual.kind === 'snow' ? weight * .28 : 0;
  const safeWind = Number.isFinite(wind) ? wind : 0;
  const windLevel = clamp(Math.abs(safeWind) / 5 + (visual.kind === 'sand' || visual.kind === 'dust' || visual.kind === 'wind' ? .18 : 0), 0, 1);
  return { precipitation, windLevel, pan: clamp(safeWind / 4, -.8, .8) };
}

function mixAmbient(session: AudioSession, visual: AudioVisual | null, wind: number) {
  const { context } = session;
  if (context.state !== 'running') return;
  const { precipitation: rainAmount, windLevel: windAmount, pan } = weatherAudioMix(visual, wind);
  const now = context.currentTime;

  if (!session.rain && rainAmount > 0) {
    session.rain = makeVoice(context, session.white, visual?.kind === 'snow' ? 760 : 1470, true);
    session.rain.source.start();
  }
  if (!session.wind && windAmount > 0) {
    session.wind = makeVoice(context, session.rumble, 250, true);
    session.wind.source.start();
  }
  session.rain?.filter.frequency.setTargetAtTime(visual?.kind === 'snow' ? 760 : 1470, now, .2);
  session.rain?.gain.gain.setTargetAtTime(rainAmount * .038, now, .15);
  session.wind?.gain.gain.setTargetAtTime(windAmount * .086, now, .23);
  session.rain?.pan.pan.setTargetAtTime(pan * .8, now, .2);
  session.wind?.pan.pan.setTargetAtTime(pan, now, .2);
}

/** In-memory, procedural sound. Only the explicit control may create or resume a context. */
export function useGestureWeatherAudio(visual: AudioVisual | null, paused: boolean, wind: number) {
  const [soundEnabled, setEnabled] = useState(false);
  const current = useRef<AudioSession | null>(null);
  const atmosphere = useRef({ visual, paused, wind });

  const dispose = useCallback(() => {
    const session = current.current;
    current.current = null;
    if (!session) return;
    clearTimeout(session.resumeTimeout);
    session.context.onstatechange = null;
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
    // A bridge-ready notification is not a user gesture. Never arm or resume here.
    const onBridgeReady = () => {
      const session = current.current;
      if (session?.armed && session.context.state !== 'running') disable();
    };
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('WeixinJSBridgeReady', onBridgeReady);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('WeixinJSBridgeReady', onBridgeReady);
      dispose();
    };
  }, [disable, dispose]);

  useEffect(() => {
    atmosphere.current = { visual, paused, wind };
    if (paused) {
      disable();
      return;
    }
    const session = current.current;
    if (!session) return;
    try { mixAmbient(session, visual, wind); } catch { disable(); }
  }, [visual, wind, paused, disable]);

  const setSoundEnabled = useCallback((next: boolean) => {
    if (!next) {
      disable();
      return;
    }
    if (!mayEnableWeatherAudio(paused, document.visibilityState, navigator.userActivation?.isActive) || current.current) return;
    const Context = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (typeof Context !== 'function') return;
    let context: AudioContext | null = null;
    try {
      context = new Context();
      const session: AudioSession = {
        context, ...noiseBuffers(context), rain: null, wind: null, thunder: null,
        lastThunderAt: -Infinity, armed: false,
      };
      const ready = context.resume(); // Resume synchronously inside the click/keyboard event.
      current.current = session;
      // Session identity acts as a generation token for asynchronous resume/state events.
      context.onstatechange = () => {
        if (current.current === session && session.armed && session.context.state !== 'running') disable();
      };
      setEnabled(true);
      session.resumeTimeout = setTimeout(() => {
        if (current.current === session && !session.armed) disable();
      }, 2500);
      void ready.then(() => {
        if (current.current !== session) return;
        const latest = atmosphere.current;
        if (latest.paused || document.visibilityState !== 'visible' || session.context.state !== 'running') { disable(); return; }
        clearTimeout(session.resumeTimeout);
        session.armed = true;
        mixAmbient(session, latest.visual, latest.wind);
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
    if (!session || !session.armed || !atmosphere.current.visual?.thunder || paused || document.visibilityState !== 'visible' || session.context.state !== 'running') return;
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
