// Sound, made live with the Web Audio API: no sound files needed.
// Effects get quieter with distance; wind, rain, fire and night crickets play in the background.

import { settings } from './settings';

type Sound =
  | 'step' | 'swing' | 'hit' | 'gore' | 'shot' | 'shotgun' | 'reload' | 'door' | 'glass' | 'hammer' | 'bang'
  | 'groan' | 'growl' | 'hurt' | 'eat' | 'drink' | 'pickup' | 'click' | 'death' | 'smash'
  | 'step_gras' | 'step_holz' | 'step_wasser' | 'whoosh' | 'headpop' | 'thud' | 'boom' | 'scream' | 'gurgle'
  | 'intro' | 'climb' | 'push' | 'levelup' | 'achieve' | 'radio' | 'heli' | 'horn' | 'fire' | 'throw' | 'ring' | 'glassbreak' | 'craft' | 'plane' | 'engine' | 'bow' | 'bark' | 'whine' | 'thunder' | 'crows' | 'cough' | 'spit' | 'ui' | 'open' | 'close' | 'equip' | 'bandage' | 'empty' | 'break' | 'sleep' | 'pills' | 'zombiehit' | 'bite';

const VOLUME = { aus: 0, leise: 0.35, normal: 0.7, laut: 1 };

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let ambience: { wind: GainNode; rain: GainNode; fire: GainNode; crickets: GainNode } | null = null;
let nextBeat = 0;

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
    // footsteps that match the ground
    case 'step_gras': burst(0.09, 0.09 + r * 0.04, 'bandpass', 2200 + r * 800, out, 0.8); burst(0.05, 0.05, 'lowpass', 300, out); break;
    case 'step_holz': tone('triangle', 180 + r * 40, 110, 0.06, 0.12, out); burst(0.05, 0.1, 'bandpass', 900, out, 3); break;
    case 'step_wasser': burst(0.16, 0.14, 'bandpass', 1100 + r * 500, out, 2, 0.01); tone('sine', 500 + r * 200, 900, 0.07, 0.05, out); break;
    // the intro and big hits
    case 'whoosh': {
      const s = noise(0.35); const f = filtered('bandpass', 400, 2); const g = ctx.createGain();
      f.frequency.setValueAtTime(300, ctx.currentTime); f.frequency.exponentialRampToValueAtTime(2600, ctx.currentTime + 0.18); f.frequency.exponentialRampToValueAtTime(500, ctx.currentTime + 0.35);
      env(g, 0.7, 0.12, 0.22); s.connect(f).connect(g).connect(out); break;
    }
    case 'headpop':
      tone('sine', 160, 40, 0.3, 1.0, out); burst(0.08, 0.9, 'highpass', 1800, out); // the crack
      burst(0.45, 0.7, 'bandpass', 500, out, 2.5, 0.02); burst(0.6, 0.4, 'lowpass', 250, out, 1, 0.05); // the wet part
      setTimeout(() => { if (ctx) burst(0.3, 0.3, 'bandpass', 900, out, 4); }, 120);
      break;
    case 'intro': {
      // a low swelling drone, a distant church bell, a heartbeat-like thump
      const t = ctx.currentTime;
      for (const [f, d] of [[55, 0], [82.4, 0.4], [110.5, 0.8]] as const) {
        const o = ctx.createOscillator(); const g = ctx.createGain(); const fl = filtered('lowpass', 400, 0.8);
        o.type = 'sawtooth'; o.frequency.setValueAtTime(f, t); o.frequency.linearRampToValueAtTime(f * 0.985, t + 7);
        g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(0.09, t + d + 2.5); g.gain.exponentialRampToValueAtTime(0.0001, t + 7.5);
        o.connect(fl).connect(g).connect(out); o.start(t + d); o.stop(t + 7.6);
      }
      const bell = (at: number) => {
        for (const [ratio, vol, dec] of [[1, 0.25, 4], [2.76, 0.1, 2.5], [5.4, 0.05, 1.5], [0.5, 0.12, 5]] as const) {
          const o = ctx!.createOscillator(); const g = ctx!.createGain();
          o.type = 'sine'; o.frequency.value = 196 * ratio;
          g.gain.setValueAtTime(0.0001, t + at); g.gain.exponentialRampToValueAtTime(vol, t + at + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + at + dec);
          o.connect(g).connect(out); o.start(t + at); o.stop(t + at + dec + 0.1);
        }
      };
      bell(0.6); bell(3.6);
      // faint sleigh bells somewhere in the dark
      for (let k = 0; k < 14; k++) {
        const at = t + 1.6 + k * 0.13 + (k % 2) * 0.03;
        for (const f of [2637, 3520, 4186]) {
          const o = ctx.createOscillator(); const g = ctx.createGain();
          o.type = 'triangle'; o.frequency.value = f * (1 + (k % 3) * 0.01);
          g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.022 * (1 - k / 16), at + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.22);
          o.connect(g).connect(out); o.start(at); o.stop(at + 0.25);
        }
      }
      const s = noise(6); const f = filtered('bandpass', 500, 0.6); const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12, t + 2); g.gain.exponentialRampToValueAtTime(0.0001, t + 6);
      s.connect(f).connect(g).connect(out);
      break;
    }
    case 'climb': burst(0.25, 0.2, 'bandpass', 1500, out, 1.2, 0.05); setTimeout(() => { if (ctx) burst(0.2, 0.18, 'bandpass', 900, out, 1.5, 0.03); }, 350); break;
    case 'push': {
      const s = noise(0.75); const f = filtered('bandpass', 260, 3); const g = ctx.createGain();
      f.frequency.setValueAtTime(220, ctx.currentTime); f.frequency.linearRampToValueAtTime(320, ctx.currentTime + 0.7);
      env(g, 0.5, 0.08, 0.65); s.connect(f).connect(g).connect(out);
      tone('sawtooth', 70, 60, 0.7, 0.06, out); break;
    }
    case 'levelup': [523, 659, 784, 1046].forEach((f, k) => setTimeout(() => { if (ctx) tone('triangle', f, f, 0.14, 0.14, out); }, k * 70)); break;
    case 'achieve': [392, 523, 659, 784, 1046, 1318].forEach((f, k) => setTimeout(() => { if (ctx) { tone('triangle', f, f, 0.25, 0.12, out); tone('sine', f * 2, f * 2, 0.2, 0.04, out); } }, k * 60)); break;
    case 'radio': {
      // a burst of static, then a carrier tone
      burst(0.5, 0.25, 'bandpass', 2200, out, 0.8, 0.01);
      setTimeout(() => { if (ctx) { burst(0.25, 0.15, 'highpass', 3000, out); tone('sine', 1000, 1000, 0.12, 0.06, out); } }, 450);
      break;
    }
    case 'heli': {
      // rotor thumps passing overhead
      const n = 60;
      for (let k = 0; k < n; k++) setTimeout(() => {
        if (!ctx) return;
        const v = Math.sin((k / n) * Math.PI);
        burst(0.06, 0.12 + v * 0.45, 'lowpass', 300 + v * 200, out, 1, 0.005);
      }, k * 110);
      break;
    }
    case 'plane': { const s = noise(6); const f = filtered('lowpass', 500, 0.7); const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.35, ctx.currentTime + 2.5); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 6); s.connect(f).connect(g).connect(out); break; }
    case 'horn': {
      // a ship's horn: deep and long, twice
      for (const at of [0, 2.6]) {
        const t = ctx.currentTime + at;
        for (const f of [73, 110, 146]) {
          const o = ctx.createOscillator(); const g = ctx.createGain(); const fl = filtered('lowpass', 600, 1);
          o.type = 'sawtooth'; o.frequency.value = f;
          g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18, t + 0.25); g.gain.setValueAtTime(0.18, t + 1.8); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.3);
          o.connect(fl).connect(g).connect(out); o.start(t); o.stop(t + 2.4);
        }
      }
      break;
    }
    case 'fire': burst(0.9, 0.55, 'lowpass', 900, out, 0.7, 0.02); burst(0.3, 0.4, 'bandpass', 2000, out, 1, 0.005); tone('sine', 90, 40, 0.5, 0.5, out); break;
    case 'throw': { const s = noise(0.25); const f = filtered('bandpass', 900, 2); const g = ctx.createGain(); f.frequency.setValueAtTime(600, ctx.currentTime); f.frequency.exponentialRampToValueAtTime(1800, ctx.currentTime + 0.2); env(g, 0.35, 0.05, 0.2); s.connect(f).connect(g).connect(out); break; }
    case 'glassbreak': for (let k = 0; k < 7; k++) tone('triangle', 2000 + Math.random() * 4000, 1200, 0.15 + Math.random() * 0.3, 0.1, out); burst(0.25, 0.5, 'highpass', 2500, out); break;
    case 'ring': for (let k = 0; k < 8; k++) setTimeout(() => { if (ctx) tone('square', k % 2 ? 2400 : 2000, k % 2 ? 2400 : 2000, 0.06, 0.07, out); }, k * 70); break;
    case 'craft': burst(0.08, 0.3, 'bandpass', 1500, out, 3); setTimeout(() => { if (ctx) { burst(0.08, 0.3, 'bandpass', 1100, out, 3); tone('triangle', 880, 1320, 0.12, 0.08, out); } }, 160); break;
    case 'engine': tone('sawtooth', 48 + Math.random() * 6, 44, 0.5, 0.1, out); burst(0.5, 0.12, 'lowpass', 200, out, 1, 0.05); break;
    case 'bow': tone('triangle', 180, 90, 0.12, 0.3, out); { const s2 = noise(0.2); const f = filtered('bandpass', 1800, 2); const g = ctx.createGain(); env(g, 0.25, 0.01, 0.18); s2.connect(f).connect(g).connect(out); } break;
    case 'bark': for (let k = 0; k < 2; k++) setTimeout(() => { if (ctx) { tone('sawtooth', 420, 260, 0.12, 0.22, out); burst(0.1, 0.25, 'bandpass', 900, out, 3); } }, k * 220); break;
    case 'whine': tone('sine', 900, 600, 0.6, 0.08, out); break;
    case 'thunder': { tone('sine', 55, 28, 3, 0.7, out); burst(3.5, 0.55, 'lowpass', 300, out, 0.7, 0.02); setTimeout(() => { if (ctx) burst(2, 0.35, 'lowpass', 180, out, 0.7, 0.2); }, 400); break; }
    case 'crows': for (let k = 0; k < 7; k++) setTimeout(() => { if (ctx) { tone('sawtooth', 700 + Math.random() * 300, 450, 0.18, 0.1, out); burst(0.15, 0.12, 'bandpass', 1500, out, 3); } }, k * 120 + Math.random() * 80); { const s2 = noise(1.2); const f = filtered('bandpass', 600, 0.8); const g = ctx.createGain(); env(g, 0.25, 0.05, 1.1); s2.connect(f).connect(g).connect(out); } break;
    case 'cough': for (let k = 0; k < 3; k++) setTimeout(() => { if (ctx) burst(0.14, 0.4, 'bandpass', 700 + Math.random() * 300, out, 1.5, 0.01); }, k * 260); break;
    case 'spit': burst(0.18, 0.4, 'bandpass', 1200, out, 2, 0.01); tone('sawtooth', 300, 120, 0.2, 0.12, out); break;
    case 'thud': tone('sine', 85, 35, 0.4, 0.8, out); burst(0.25, 0.4, 'lowpass', 400, out); break;
    case 'boom': {
      tone('sine', 70, 28, 2.2, 1.0, out); tone('triangle', 140, 50, 1.2, 0.35, out);
      burst(1.8, 0.45, 'lowpass', 600, out, 0.7, 0.01); burst(0.2, 0.5, 'highpass', 2000, out); break;
    }
    case 'scream': {
      const o = ctx.createOscillator(); const g = ctx.createGain(); const f = filtered('bandpass', 1400, 1.5);
      o.type = 'sawtooth'; const t = ctx.currentTime; const f0 = 380 + r * 160;
      o.frequency.setValueAtTime(f0, t); o.frequency.linearRampToValueAtTime(f0 * 1.9, t + 0.15); o.frequency.exponentialRampToValueAtTime(f0 * 0.7, t + 0.9);
      const lfo = ctx.createOscillator(); const lg = ctx.createGain(); lfo.frequency.value = 23; lg.gain.value = 40; lfo.connect(lg).connect(o.frequency);
      env(g, 0.3, 0.05, 0.85); o.connect(f).connect(g).connect(out); o.start(t); lfo.start(t); o.stop(t + 1); lfo.stop(t + 1);
      burst(0.8, 0.15, 'bandpass', 2500, out, 2, 0.05); break;
    }
    case 'gurgle': for (let k = 0; k < 4; k++) setTimeout(() => { if (ctx) { tone('sine', 120 + Math.random() * 80, 60, 0.12, 0.25, out); burst(0.1, 0.15, 'bandpass', 400, out, 5); } }, k * 90); break;
    case 'zombiehit': tone('sine', 120, 45, 0.15, 0.6, out); burst(0.15, 0.35, 'bandpass', 600 + r * 300, out, 2); break;
    case 'bite': burst(0.08, 0.6, 'highpass', 2500, out); tone('sawtooth', 300, 120, 0.2, 0.25, out); burst(0.3, 0.4, 'bandpass', 700, out, 3, 0.02); break;
    // the interface and items
    case 'ui': tone('triangle', 1200, 1000, 0.04, 0.08, out); break;
    case 'open': { const s = noise(0.22); const f = filtered('bandpass', 2000, 3); const g = ctx.createGain(); f.frequency.setValueAtTime(1500, ctx.currentTime); f.frequency.linearRampToValueAtTime(3500, ctx.currentTime + 0.2); env(g, 0.18, 0.02, 0.2); s.connect(f).connect(g).connect(out); break; }
    case 'close': { const s = noise(0.18); const f = filtered('bandpass', 3000, 3); const g = ctx.createGain(); f.frequency.setValueAtTime(3200, ctx.currentTime); f.frequency.linearRampToValueAtTime(1400, ctx.currentTime + 0.16); env(g, 0.15, 0.02, 0.16); s.connect(f).connect(g).connect(out); break; }
    case 'equip': tone('triangle', 1800, 1500, 0.12, 0.12, out); tone('triangle', 2700, 2300, 0.09, 0.07, out); burst(0.05, 0.15, 'highpass', 3000, out); break;
    case 'bandage': for (let k = 0; k < 2; k++) setTimeout(() => { if (ctx) burst(0.18, 0.25, 'bandpass', 2600, out, 1.5, 0.03); }, k * 240); break;
    case 'pills': for (let k = 0; k < 4; k++) setTimeout(() => { if (ctx) tone('triangle', 3000 + Math.random() * 1500, 2500, 0.03, 0.08, out); }, k * 55); break;
    case 'empty': tone('square', 1500, 1300, 0.02, 0.12, out); burst(0.02, 0.2, 'highpass', 4000, out); break;
    case 'break': tone('square', 400, 90, 0.2, 0.25, out); burst(0.25, 0.6, 'bandpass', 1500, out, 1.5); break;
    case 'sleep': tone('sine', 330, 220, 1.2, 0.08, out); tone('sine', 247, 165, 1.6, 0.06, out); break;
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
export function updateAmbience(o: { rain: number; night: number; fire: number; indoors: boolean; menu: boolean; heart?: number }) {
  if (!ctx || !ambience) return;
  const t = ctx.currentTime;
  const dampen = o.indoors ? 0.45 : 1;
  ambience.wind.gain.setTargetAtTime((o.menu ? 0.12 : 0.07) * dampen, t, 0.5);
  ambience.rain.gain.setTargetAtTime(o.rain * 0.12 * dampen, t, 0.5);
  ambience.fire.gain.setTargetAtTime(o.fire * 0.08 * (0.6 + Math.random() * 0.8), t, 0.05);
  ambience.crickets.gain.setTargetAtTime(o.night * (1 - o.rain) * 0.008 * dampen, t, 0.8);
  // a heartbeat when badly hurt: faster and louder the closer to death
  const h = o.heart ?? 0;
  if (h > 0 && master && settings.sound !== 'aus') {
    if (nextBeat < t) nextBeat = t + 0.05;
    while (nextBeat < t + 0.3) {
      beat(nextBeat, 0.25 + h * 0.45);
      beat(nextBeat + 0.16, (0.25 + h * 0.45) * 0.6);
      nextBeat += 1.05 - h * 0.45;
    }
  }
}

function beat(at: number, vol: number) {
  const o = ctx!.createOscillator();
  const g = ctx!.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(70, at);
  o.frequency.exponentialRampToValueAtTime(38, at + 0.12);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
  o.connect(g).connect(master!);
  o.start(at); o.stop(at + 0.2);
}

// ------------------------------------------------------------------ music

type MusicMode = 'menu' | 'day' | 'night' | 'danger' | 'none';
const MUSIC_VOL = { aus: 0, leise: 0.35, normal: 0.7 };
let music: { bus: GainNode; danger: GainNode; next: number; step: number; dangerNext: number } | null = null;
/** chords as MIDI notes: a slow, sad progression in D minor */
const CHORDS = [[50, 57, 62, 65], [46, 53, 58, 62], [41, 48, 53, 57], [45, 52, 57, 61], [50, 57, 60, 65], [43, 50, 55, 58]];
const SCALE = [62, 65, 67, 69, 72, 74, 77];
const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

function pad(freq: number, at: number, dur: number, vol: number, out: AudioNode) {
  for (const det of [-6, 5]) {
    const o = ctx!.createOscillator(); const g = ctx!.createGain(); const f = filtered('lowpass', 900, 0.4);
    o.type = 'sawtooth'; o.frequency.value = freq; o.detune.value = det;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol, at + dur * 0.35);
    g.gain.setValueAtTime(vol, at + dur * 0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur * 1.15);
    o.connect(f).connect(g).connect(out);
    o.start(at); o.stop(at + dur * 1.2);
  }
}
function pluck(freq: number, at: number, vol: number, out: AudioNode) {
  const o = ctx!.createOscillator(); const g = ctx!.createGain();
  o.type = 'triangle'; o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 2.4);
  o.connect(g).connect(out);
  o.start(at); o.stop(at + 2.5);
}

/** generated background music that follows the mood of the game */
export function updateMusic(mode: MusicMode) {
  if (!ctx || !master) return;
  if (!music) {
    const bus = ctx.createGain(); bus.gain.value = 0; bus.connect(master);
    const danger = ctx.createGain(); danger.gain.value = 0; danger.connect(master);
    music = { bus, danger, next: ctx.currentTime + 0.5, step: 0, dangerNext: ctx.currentTime };
  }
  const t = ctx.currentTime;
  const vol = MUSIC_VOL[settings.music] * (settings.sound === 'aus' ? 0 : 1);
  const want = mode === 'none' ? 0 : mode === 'danger' ? 0.5 : mode === 'day' ? 0.6 : 1;
  music.bus.gain.setTargetAtTime(vol * want * 0.5, t, 1.5);
  music.danger.gain.setTargetAtTime(mode === 'danger' ? vol * 0.55 : 0, t, 0.8);
  if (vol <= 0 || mode === 'none') return;
  // the next chord and a few notes over it
  if (t > music.next - 0.2) {
    const dur = mode === 'menu' ? 7 : mode === 'night' ? 8 : 6;
    const ch = CHORDS[music.step % CHORDS.length];
    const shift = mode === 'night' ? -12 : 0;
    ch.forEach((m, k) => pad(hz(m + shift + (k === 0 ? -12 : 0)), music!.next, dur, k === 0 ? 0.05 : 0.03, music!.bus));
    const notes = mode === 'day' ? 2 : 3;
    for (let k = 0; k < notes; k++) if (Math.random() < 0.75) pluck(hz(SCALE[Math.floor(Math.random() * SCALE.length)] + (mode === 'night' ? -12 : 0)), music.next + 0.8 + k * (dur / notes) + Math.random() * 0.4, 0.05, music.bus);
    music.step++;
    music.next += dur;
    if (music.next < t) music.next = t + 0.5;
  }
  // when you are hunted: a pulsing low drone
  if (mode === 'danger' && t > music.dangerNext - 0.1) {
    for (let k = 0; k < 4; k++) {
      const at = Math.max(t, music.dangerNext) + k * 0.5;
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.type = 'sawtooth'; o.frequency.value = k % 2 ? 43.6 : 41.2;
      const f = filtered('lowpass', 260, 2);
      g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.16, at + 0.04); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.45);
      o.connect(f).connect(g).connect(music.danger); o.start(at); o.stop(at + 0.5);
    }
    music.dangerNext = Math.max(t, music.dangerNext) + 2;
  }
}
