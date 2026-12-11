// Sound, made live with the Web Audio API: no sound files needed.
// Effects get quieter with distance; wind, rain, fire and night crickets play in the background.

import { settings } from './settings';

type Sound =
  | 'step' | 'swing' | 'hit' | 'gore' | 'shot' | 'shotgun' | 'reload' | 'door' | 'glass' | 'hammer' | 'bang'
  | 'groan' | 'growl' | 'hurt' | 'eat' | 'drink' | 'pickup' | 'click' | 'death' | 'smash';

const VOLUME = { aus: 0, leise: 0.35, normal: 0.7, laut: 1 };

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let ambience: { wind: GainNode; rain: GainNode; fire: GainNode; crickets: GainNode } | null = null;

/** browsers only allow sound after a tap or key press */
export function unlockAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx = new AC();
  } catch { return; }
  master = ctx.createGain();
  master.gain.value = VOLUME[settings.sound];
  const comp = ctx.createDynamicsCompressor();
  master.connect(comp).connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  startAmbience();
}

export function setVolume() {
  if (master && ctx) master.gain.setTargetAtTime(VOLUME[settings.sound], ctx.currentTime, 0.1);
}

function noise(dur: number, loop = false) {
  const s = ctx!.createBufferSource();
  s.buffer = noiseBuf;
  s.loop = loop;
  s.start(ctx!.currentTime, Math.random() * 1.5, loop ? undefined : dur + 0.05);
  return s;
}

function env(g: GainNode, peak: number, attack: number, decay: number, t0 = ctx!.currentTime) {
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
}

function filtered(type: BiquadFilterType, freq: number, q = 1) {
  const f = ctx!.createBiquadFilter();
  f.type = type; f.frequency.value = freq; f.Q.value = q;
  return f;
}

function tone(type: OscillatorType, f0: number, f1: number, dur: number, vol: number, out: AudioNode) {
  const o = ctx!.createOscillator();
  const g = ctx!.createGain();
  o.type = type;
  const t = ctx!.currentTime;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  env(g, vol, 0.005, dur);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + dur + 0.05);
}

function burst(dur: number, vol: number, type: BiquadFilterType, freq: number, out: AudioNode, q = 1, attack = 0.003) {
  const s = noise(dur);
  const f = filtered(type, freq, q);
  const g = ctx!.createGain();
  env(g, vol, attack, dur);
  s.connect(f).connect(g).connect(out);
}

/** play a sound; with a distance it gets quieter and is panned left or right */
export function play(name: Sound, dist = 0, pan = 0) {
  if (!ctx || !master || settings.sound === 'aus') return;
  const vol = Math.max(0, 1 - dist / 22);
  if (vol <= 0.02) return;
  const out = ctx.createGain();
  out.gain.value = vol;
  let node: AudioNode = out;
  if (pan && ctx.createStereoPanner) {
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    out.connect(p);
    node = p;
  }
  node.connect(master);
  const r = Math.random();
  switch (name) {
    case 'step': burst(0.07, 0.12 + r * 0.05, 'lowpass', 500 + r * 300, out); break;
    case 'swing': {
      const s = noise(0.22);
      const f = filtered('bandpass', 600, 2);
      f.frequency.exponentialRampToValueAtTime(2400, ctx.currentTime + 0.2);
      const g = ctx.createGain(); env(g, 0.25, 0.05, 0.17);
      s.connect(f).connect(g).connect(out);
      break;
    }
    case 'hit': tone('sine', 140, 50, 0.18, 0.7, out); burst(0.12, 0.45, 'lowpass', 1400, out); break;
    case 'gore': burst(0.25, 0.4, 'bandpass', 700 + r * 400, out, 3); burst(0.4, 0.2, 'lowpass', 300, out, 1, 0.02); break;
    case 'smash': tone('sine', 110, 35, 0.35, 0.9, out); burst(0.3, 0.6, 'lowpass', 2500, out); burst(0.5, 0.35, 'bandpass', 600, out, 2, 0.02); break;
    case 'shot': burst(0.25, 1.0, 'lowpass', 3500, out); tone('sine', 180, 40, 0.3, 0.8, out); break;
    case 'shotgun': burst(0.45, 1.0, 'lowpass', 2500, out); tone('sine', 120, 30, 0.5, 1.0, out); break;
    case 'reload': burst(0.03, 0.4, 'highpass', 3000, out); setTimeout(() => { if (ctx) burst(0.04, 0.5, 'highpass', 2500, out); }, 180); break;
    case 'door': tone('sawtooth', 220 + r * 60, 120, 0.4, 0.08, out); burst(0.1, 0.25, 'lowpass', 400, out); break;
    case 'glass': for (let k = 0; k < 5; k++) tone('triangle', 2500 + Math.random() * 3000, 1500, 0.2 + Math.random() * 0.3, 0.12, out); burst(0.3, 0.4, 'highpass', 3000, out); break;
    case 'hammer': tone('square', 300, 120, 0.06, 0.25, out); burst(0.05, 0.4, 'bandpass', 1800, out, 4); break;
    case 'bang': tone('sine', 90, 40, 0.25, 0.7, out); burst(0.15, 0.4, 'lowpass', 700, out); break;
    case 'groan': {
      // a hoarse moan with a slow wobble
      const o = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoG = ctx.createGain();
      const f = filtered('lowpass', 500 + r * 300, 4);
      const g = ctx.createGain();
      const t = ctx.currentTime, dur = 0.8 + r * 0.8;
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(85 + r * 40, t);
      o.frequency.linearRampToValueAtTime(60 + r * 30, t + dur);
      lfo.frequency.value = 5 + r * 4; lfoG.gain.value = 8;
      lfo.connect(lfoG).connect(o.frequency);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.22, t + 0.15);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(f).connect(g).connect(out);
      const n = noise(dur); const nf = filtered('bandpass', 900, 1.5); const ng = ctx.createGain(); env(ng, 0.08, 0.1, dur);
      n.connect(nf).connect(ng).connect(out);
      o.start(t); lfo.start(t); o.stop(t + dur + 0.1); lfo.stop(t + dur + 0.1);
      break;
    }
    case 'growl': tone('sawtooth', 160, 70, 0.35, 0.25, out); burst(0.3, 0.3, 'bandpass', 600, out, 2); break;
    case 'hurt': tone('sawtooth', 220, 140, 0.18, 0.18, out); burst(0.15, 0.25, 'bandpass', 900, out, 2); break;
    case 'eat': for (let k = 0; k < 3; k++) setTimeout(() => { if (ctx) burst(0.06, 0.25, 'bandpass', 1200, out, 3); }, k * 140); break;
    case 'drink': for (let k = 0; k < 3; k++) setTimeout(() => { if (ctx) tone('sine', 400, 250, 0.1, 0.2, out); }, k * 220); break;
    case 'pickup': tone('triangle', 600, 900, 0.08, 0.15, out); break;
    case 'click': tone('square', 900, 700, 0.03, 0.06, out); break;
    case 'death': tone('sawtooth', 120, 30, 2, 0.4, out); burst(2, 0.3, 'lowpass', 300, out, 1, 0.3); break;
  }
}

function startAmbience() {
  if (!ctx || !master) return;
  const loop = (type: BiquadFilterType, freq: number, q: number) => {
    const s = noise(0, true);
    const f = filtered(type, freq, q);
    const g = ctx!.createGain();
    g.gain.value = 0;
    s.connect(f).connect(g).connect(master!);
    return { g, f };
  };
  const wind = loop('lowpass', 400, 0.7);
  const rain = loop('highpass', 1500, 0.5);
  const fire = loop('bandpass', 1200, 0.8);
  // crickets: a high chirp switched on and off
  const cr = ctx.createOscillator();
  cr.frequency.value = 4300;
  const crAm = ctx.createGain();
  const crLfo = ctx.createOscillator();
  crLfo.type = 'square';
  crLfo.frequency.value = 3.2;
  const crLfoG = ctx.createGain();
  crLfoG.gain.value = 0.5;
  crAm.gain.value = 0.5;
  crLfo.connect(crLfoG).connect(crAm.gain);
  const crickets = ctx.createGain();
  crickets.gain.value = 0;
  cr.connect(crAm).connect(crickets).connect(master);
  cr.start(); crLfo.start();
  // slow gusts
  const gust = ctx.createOscillator();
  const gustG = ctx.createGain();
  gust.frequency.value = 0.08;
  gustG.gain.value = 180;
  gust.connect(gustG).connect(wind.f.frequency);
  gust.start();
  ambience = { wind: wind.g, rain: rain.g, fire: fire.g, crickets };
}

/** background sounds follow the weather, the time of day and nearby fires */
export function updateAmbience(o: { rain: number; night: number; fire: number; indoors: boolean; menu: boolean }) {
  if (!ctx || !ambience) return;
  const t = ctx.currentTime;
  const dampen = o.indoors ? 0.45 : 1;
  ambience.wind.gain.setTargetAtTime((o.menu ? 0.12 : 0.07) * dampen, t, 0.5);
  ambience.rain.gain.setTargetAtTime(o.rain * 0.12 * dampen, t, 0.5);
  ambience.fire.gain.setTargetAtTime(o.fire * 0.08 * (0.6 + Math.random() * 0.8), t, 0.05);
  ambience.crickets.gain.setTargetAtTime(o.night * (1 - o.rain) * 0.008 * dampen, t, 0.8);
}
