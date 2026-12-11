// Opening scene: a zombie head rises out of the dark and rain, a nail bat smashes it,
// the blood sprays across the screen and the Projekt Hope logo slams in front of it.

import { play } from './audio';

const HIT = 2.6; // seconds until the bat connects
const LOGO = HIT + 0.45;
const END = 7.2;

interface Drop { x: number; y: number; vx: number; vy: number; r: number; kind: 'blood' | 'tooth' }

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

export function playIntro(): Promise<void> {
  return new Promise((resolve) => {
    const root = document.createElement('div');
    root.id = 'intro';
    const cv = document.createElement('canvas');
    const logoBox = document.createElement('div');
    logoBox.className = 'intro-logo';
    const src = document.querySelector('#title .logo-svg');
    if (src) logoBox.append(src.cloneNode(true));
    const tap = document.createElement('div');
    tap.className = 'intro-tap';
    tap.textContent = 'Tippen zum Fortfahren';
    const skip = document.createElement('div');
    skip.className = 'intro-skip';
    skip.textContent = 'Überspringen ›';
    root.append(cv, logoBox, tap, skip);
    document.body.append(root);
    const ctx = cv.getContext('2d')!;

    let W = 0, H = 0, dpr = 1;
    const size = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = window.innerWidth; H = window.innerHeight;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      cv.style.width = W + 'px'; cv.style.height = H + 'px';
    };
    size();
    window.addEventListener('resize', size);

    const r = rng(1312);
    const drops: Drop[] = [];
    // the shape of the big splash behind the logo, fixed once
    const splat = Array.from({ length: 28 }, () => ({ a: r() * Math.PI * 2, len: 0.55 + r() * 0.9, w: 0.04 + r() * 0.09 }));
    const specks = Array.from({ length: 40 }, () => ({ a: r() * Math.PI * 2, d: 0.9 + r() * 1.3, s: 0.01 + r() * 0.035 }));
    const drips = Array.from({ length: 9 }, () => ({ x: (r() - 0.5) * 1.3, speed: 0.08 + r() * 0.2, w: 0.012 + r() * 0.02, start: r() * 0.4 }));

    let start = performance.now();
    let done = false;
    let spawned = false;
    let groaned = false;
    let swung = false;
    let logoShown = false;

    const finish = () => {
      if (done) return;
      done = true;
      root.classList.add('out');
      setTimeout(() => { root.remove(); window.removeEventListener('resize', size); resolve(); }, 600);
    };
    const onInput = (e: Event) => {
      e.preventDefault();
      const t = (performance.now() - start) / 1000;
      // the first tap before the hit jumps to the logo, the next one starts the game menu
      if (t < LOGO && e.target !== skip) start = performance.now() - LOGO * 1000;
      else finish();
    };
    root.addEventListener('pointerdown', onInput);
    const onKey = (e: KeyboardEvent) => { if (!done) { onInput(e); } };
    window.addEventListener('keydown', onKey, { once: false });

    const frame = (now: number) => {
      if (done) { window.removeEventListener('keydown', onKey); return; }
      const frozen = (window as unknown as { __introAt?: number }).__introAt;
      const t = frozen ?? (now - start) / 1000;
      draw(t);
      if (t > END) finish();
      requestAnimationFrame(frame);
    };

    const draw = (t: number) => {
      const S = Math.min(W, H * 1.15) * 0.42; // head size
      const cx = W / 2, cy = H * 0.5;
      // screen shake after the hit
      const shake = t > HIT && t < HIT + 0.5 ? (1 - (t - HIT) / 0.5) * 22 : 0;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.save();
      ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);

      // night, a faint moon glow and rain
      const bg = ctx.createRadialGradient(cx, cy - S * 0.3, S * 0.1, cx, cy, Math.max(W, H) * 0.8);
      bg.addColorStop(0, '#2a2f38');
      bg.addColorStop(0.5, '#12151b');
      bg.addColorStop(1, '#050608');
      ctx.fillStyle = bg;
      ctx.fillRect(-40, -40, W + 80, H + 80);
      rain(t);

      // the big blood splash grows behind where the head was
      if (t > HIT) splash(cx, cy - S * 0.05, S, t - HIT);

      // the head: rising out of the dark, then knocked away
      if (t < HIT + 1.7) {
        const rise0 = 1 - Math.pow(1 - Math.min(1, t / 1.6), 3);
        body(cx, cy + (1 - rise0) * S * 0.9, S, t);
      }
      if (t < HIT + 1.4) {
        const rise = Math.min(1, t / 1.6);
        const ease = 1 - Math.pow(1 - rise, 3);
        let hx = cx, hy = cy + (1 - ease) * S * 0.9, rot = Math.sin(t * 1.3) * 0.04, alpha = Math.min(1, t / 0.9);
        if (t > HIT) {
          const k = t - HIT;
          hx -= k * k * S * 6 + k * S * 2.2;
          hy -= k * S * 0.6 - k * k * S * 2.5;
          rot -= k * 4.5;
          alpha = Math.max(0, 1 - k / 1.1);
        }
        ctx.globalAlpha = alpha;
        head(hx, hy, S, rot, t);
        ctx.globalAlpha = 1;
      }

      // the bat swings in from the right
      const swingStart = HIT - 0.32;
      if (t > swingStart && t < HIT + 0.35) bat(cx, cy, S, t, swingStart);

      // blood and teeth flying
      if (t > 1.0 && !groaned) { groaned = true; play('groan'); }
      if (t > HIT - 0.3 && !swung) { swung = true; play('swing'); }
      if (t > HIT && !spawned) {
        spawned = true;
        play('smash');
        play('gore');
        const ix = cx + S * 0.38, iy = cy - S * 0.12;
        for (let k = 0; k < 160; k++) {
          const a = Math.PI + (r() - 0.5) * 2.2;
          const sp = (0.6 + r() * 2.4) * S;
          drops.push({ x: ix, y: iy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - S * 0.4, r: S * (0.006 + r() * 0.02), kind: 'blood' });
        }
        for (let k = 0; k < 6; k++) {
          const a = Math.PI + (r() - 0.5) * 1.2;
          drops.push({ x: ix - S * 0.2, y: iy + S * 0.25, vx: Math.cos(a) * S * 1.5, vy: -S * (0.6 + r()), r: S * 0.02, kind: 'tooth' });
        }
      }
      const dt = 1 / 60;
      for (const d of drops) {
        d.vy += S * 3.2 * dt;
        d.x += d.vx * dt; d.y += d.vy * dt;
        if (d.kind === 'tooth') {
          ctx.fillStyle = '#e9dfb8';
          ctx.fillRect(d.x - d.r / 2, d.y - d.r, d.r, d.r * 1.6);
        } else {
          ctx.fillStyle = '#8c0d0d';
          ctx.beginPath();
          ctx.ellipse(d.x, d.y, d.r * 1.8, d.r, Math.atan2(d.vy, d.vx), 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // a white flash on impact
      if (t > HIT && t < HIT + 0.12) {
        ctx.fillStyle = `rgba(255,255,255,${1 - (t - HIT) / 0.12})`;
        ctx.fillRect(-40, -40, W + 80, H + 80);
      }
      ctx.restore();

      // dark edges and a fade-in from black
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const v = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.hypot(W, H) * 0.6);
      v.addColorStop(0, 'rgba(0,0,0,0)');
      v.addColorStop(1, 'rgba(0,0,0,0.75)');
      ctx.fillStyle = v;
      ctx.fillRect(0, 0, W, H);
      if (t < 0.6) { ctx.fillStyle = `rgba(0,0,0,${1 - t / 0.6})`; ctx.fillRect(0, 0, W, H); }

      if (t > LOGO && !logoShown) {
        logoShown = true;
        logoBox.classList.add('show');
        setTimeout(() => tap.classList.add('show'), 900);
      }
    };

    const rain = (t: number) => {
      ctx.strokeStyle = 'rgba(160,180,200,0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let k = 0; k < 140; k++) {
        const a = Math.sin(k * 12.9898) * 43758.5453, h1 = a - Math.floor(a);
        const b = Math.sin(k * 78.233) * 12345.678, h2 = b - Math.floor(b);
        const sp = 700 + h2 * 500;
        const y = ((h2 * H + t * sp) % (H + 40)) - 20;
        const x = ((h1 * W * 1.2 + t * sp * 0.15) % (W * 1.2)) - W * 0.1;
        ctx.moveTo(x, y);
        ctx.lineTo(x + 3, y + 16);
      }
      ctx.stroke();
    };

    const head = (x: number, y: number, S: number, rot: number, t: number) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      const jaw = (Math.sin(t * 3.1) * 0.5 + 0.5) * 0.1 + (t > 1.6 && t < HIT ? 0.08 : 0);
      // skull shape with sickly skin, lit by a cold light from the upper left
      ctx.beginPath();
      ctx.moveTo(0, -S * 0.52);
      ctx.bezierCurveTo(S * 0.36, -S * 0.52, S * 0.42, -S * 0.15, S * 0.38, S * 0.08);
      ctx.bezierCurveTo(S * 0.35, S * 0.3, S * 0.22, S * 0.46 + jaw * S, S * 0.02, S * 0.5 + jaw * S);
      ctx.bezierCurveTo(-S * 0.2, S * 0.48 + jaw * S, -S * 0.34, S * 0.3, -S * 0.37, S * 0.06);
      ctx.bezierCurveTo(-S * 0.42, -S * 0.18, -S * 0.34, -S * 0.52, 0, -S * 0.52);
      const skin = ctx.createRadialGradient(-S * 0.12, -S * 0.18, S * 0.05, 0, 0, S * 0.6);
      skin.addColorStop(0, '#b3bb9c');
      skin.addColorStop(0.45, '#7f8a6b');
      skin.addColorStop(0.85, '#3e4734');
      skin.addColorStop(1, '#20261b');
      ctx.fillStyle = skin;
      ctx.fill();
      ctx.save();
      ctx.clip();
      // hollow cheeks and temples
      const dark = (ex: number, ey: number, rx: number, ry: number, a: number) => {
        const g = ctx.createRadialGradient(ex * S, ey * S, 0, ex * S, ey * S, Math.max(rx, ry) * S);
        g.addColorStop(0, `rgba(20,24,16,${a})`);
        g.addColorStop(1, 'rgba(20,24,16,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.ellipse(ex * S, ey * S, rx * S, ry * S, 0, 0, Math.PI * 2); ctx.fill();
      };
      dark(-0.24, 0.12, 0.14, 0.18, 0.55);
      dark(0.24, 0.12, 0.14, 0.18, 0.65);
      dark(0.3, -0.25, 0.12, 0.16, 0.45);
      // veins
      ctx.strokeStyle = 'rgba(70,40,80,0.45)';
      ctx.lineWidth = S * 0.006;
      ctx.beginPath();
      ctx.moveTo(-S * 0.1, -S * 0.45); ctx.quadraticCurveTo(-S * 0.18, -S * 0.32, -S * 0.12, -S * 0.22);
      ctx.moveTo(S * 0.2, -S * 0.4); ctx.quadraticCurveTo(S * 0.26, -S * 0.3, S * 0.18, -S * 0.2);
      ctx.moveTo(-S * 0.3, S * 0.0); ctx.quadraticCurveTo(-S * 0.26, S * 0.1, -S * 0.3, S * 0.2);
      ctx.stroke();
      // a torn wound with bare bone on the temple
      ctx.fillStyle = '#5e0b0b';
      ctx.beginPath(); ctx.ellipse(-S * 0.24, -S * 0.3, S * 0.09, S * 0.06, -0.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ddd3b8';
      ctx.beginPath(); ctx.ellipse(-S * 0.24, -S * 0.3, S * 0.05, S * 0.03, -0.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#7a0d0d';
      ctx.beginPath(); ctx.moveTo(S * 0.08, -S * 0.42); ctx.lineTo(S * 0.24, -S * 0.36); ctx.lineTo(S * 0.1, -S * 0.39); ctx.fill();
      ctx.restore();
      // brow and eye sockets
      ctx.fillStyle = '#100c0a';
      ctx.beginPath(); ctx.ellipse(-S * 0.14, -S * 0.08, S * 0.1, S * 0.075, 0.15, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(S * 0.15, -S * 0.07, S * 0.1, S * 0.08, -0.15, 0, Math.PI * 2); ctx.fill();
      // glowing eyes, one milky
      const eye = (ex: number, ey: number, col: string, glow: string) => {
        ctx.save();
        ctx.shadowColor = glow;
        ctx.shadowBlur = S * 0.08;
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.arc(ex, ey, S * 0.03, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        ctx.fillStyle = 'rgba(0,0,0,0.85)';
        ctx.beginPath(); ctx.arc(ex + S * 0.004, ey, S * 0.011, 0, Math.PI * 2); ctx.fill();
      };
      const blink = t > 1.2 && t < 1.3 ? 0.2 : 1;
      ctx.save();
      ctx.scale(1, blink);
      eye(-S * 0.13, -S * 0.07 / blink, '#f2e27a', 'rgba(255,230,90,0.9)');
      eye(S * 0.15, -S * 0.065 / blink, '#d9dcc8', 'rgba(220,230,200,0.6)');
      ctx.restore();
      // rotten nose
      ctx.fillStyle = '#1a120e';
      ctx.beginPath(); ctx.moveTo(0, S * 0.02); ctx.lineTo(-S * 0.045, S * 0.13); ctx.lineTo(S * 0.05, S * 0.13); ctx.closePath(); ctx.fill();
      // open mouth with broken teeth and blood
      const my = S * 0.25, mh = S * (0.08 + jaw);
      ctx.fillStyle = '#1b0505';
      ctx.beginPath(); ctx.ellipse(0, my + mh * 0.5, S * 0.15, mh * 0.75 + S * 0.02, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#d8cfa2';
      for (let k = 0; k < 7; k++) {
        if (k === 2 || k === 5) continue; // missing teeth
        const tx = -S * 0.12 + k * S * 0.04;
        ctx.fillRect(tx, my - S * 0.01, S * 0.028, S * (0.035 + (k % 2) * 0.012));
        ctx.fillRect(tx + S * 0.008, my + mh + S * 0.01 - S * 0.03, S * 0.024, S * 0.03);
      }
      ctx.fillStyle = 'rgba(120,8,8,0.9)';
      ctx.beginPath();
      ctx.moveTo(-S * 0.08, my + mh + S * 0.04); ctx.lineTo(-S * 0.06, my + mh + S * 0.16); ctx.lineTo(-S * 0.045, my + mh + S * 0.04);
      ctx.moveTo(S * 0.05, my + mh + S * 0.04); ctx.lineTo(S * 0.065, my + mh + S * 0.1); ctx.lineTo(S * 0.08, my + mh + S * 0.04);
      ctx.fill();
      // thin, messy hair
      ctx.strokeStyle = '#1e1a16';
      ctx.lineWidth = S * 0.008;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let k = 0; k < 22; k++) {
        const a = -Math.PI + 0.25 + (k / 21) * (Math.PI - 0.5);
        const bx = Math.cos(a) * S * 0.36, by = Math.sin(a) * S * 0.48 - S * 0.04;
        ctx.moveTo(bx, by);
        ctx.quadraticCurveTo(bx * 1.15, by - S * 0.08, bx * 1.05 + Math.sin(k * 3 + t) * S * 0.03, by + S * 0.12);
      }
      ctx.stroke();
      // cold rim light on the left
      ctx.strokeStyle = 'rgba(150,190,230,0.35)';
      ctx.lineWidth = S * 0.012;
      ctx.beginPath();
      ctx.moveTo(-S * 0.05, -S * 0.52);
      ctx.bezierCurveTo(-S * 0.34, -S * 0.52, -S * 0.42, -S * 0.18, -S * 0.37, S * 0.06);
      ctx.stroke();
      ctx.restore();
    };

    /** neck and shoulders: they stay behind when the head flies off, then sink away */
    const body = (x: number, y: number, S: number, t: number) => {
      const k = Math.max(0, t - HIT);
      ctx.save();
      ctx.translate(x, y + k * k * S * 1.2);
      ctx.globalAlpha = Math.max(0, 1 - k / 1.6) * Math.min(1, t / 0.9);
      const neck = ctx.createLinearGradient(-S * 0.22, 0, S * 0.22, 0);
      neck.addColorStop(0, '#4c5641'); neck.addColorStop(0.5, '#6d785c'); neck.addColorStop(1, '#2f3628');
      ctx.fillStyle = neck;
      ctx.beginPath();
      ctx.moveTo(-S * 0.2, S * 0.38); ctx.lineTo(-S * 0.26, S * 0.95); ctx.lineTo(S * 0.26, S * 0.95); ctx.lineTo(S * 0.2, S * 0.38);
      ctx.fill();
      ctx.fillStyle = '#2a2620';
      ctx.beginPath();
      ctx.moveTo(-S * 0.95, S * 1.3); ctx.lineTo(-S * 0.55, S * 0.72); ctx.lineTo(-S * 0.18, S * 0.68); ctx.lineTo(-S * 0.08, S * 0.85);
      ctx.lineTo(S * 0.05, S * 0.7); ctx.lineTo(S * 0.2, S * 0.66); ctx.lineTo(S * 0.6, S * 0.74); ctx.lineTo(S * 1.0, S * 1.3);
      ctx.fill();
      // torn shirt and dried blood on the collar
      ctx.fillStyle = 'rgba(100,10,10,0.6)';
      ctx.beginPath(); ctx.ellipse(S * 0.3, S * 0.85, S * 0.12, S * 0.06, 0.3, 0, Math.PI * 2); ctx.fill();
      if (k > 0) {
        // the open neck, still spurting
        ctx.fillStyle = '#5e0606';
        ctx.beginPath(); ctx.ellipse(0, S * 0.4, S * 0.2, S * 0.07, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#d9cfb3';
        ctx.beginPath(); ctx.ellipse(0, S * 0.39, S * 0.04, S * 0.02, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#9a1010';
        for (let n = 0; n < 6; n++) {
          const ph = ((t * 2.2 + n / 6) % 1);
          ctx.beginPath(); ctx.arc((n - 2.5) * S * 0.03 + Math.sin(n * 7) * S * 0.04, S * 0.36 - ph * S * 0.7 + ph * ph * S * 0.6, S * 0.025 * (1 - ph * 0.5), 0, Math.PI * 2); ctx.fill();
        }
      }
      ctx.restore();
    };

    const bat = (cx: number, cy: number, S: number, t: number, t0: number) => {
      const k = Math.min(1, (t - t0) / (HIT - t0));
      const ease = k * k;
      const after = Math.max(0, t - HIT);
      // pivot off-screen at the bottom right, sweeping from up-right to the head
      const px = cx + S * 1.9, py = cy + S * 1.25;
      const a0 = -2.25, a1 = -2.95;
      const ang = a0 + (a1 - a0) * ease - after * 1.8;
      const L = S * 1.75;
      const drawBat = (a: number, alpha: number) => {
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(px, py);
        ctx.rotate(a);
        // wooden bat, thicker at the end, with nails
        const g = ctx.createLinearGradient(0, -S * 0.07, 0, S * 0.07);
        g.addColorStop(0, '#c08a55');
        g.addColorStop(0.5, '#8a5a30');
        g.addColorStop(1, '#5a3a1e');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(0, -S * 0.025);
        ctx.lineTo(L * 0.55, -S * 0.035);
        ctx.quadraticCurveTo(L, -S * 0.08, L, 0);
        ctx.quadraticCurveTo(L, S * 0.08, L * 0.55, S * 0.035);
        ctx.lineTo(0, S * 0.025);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#2a2a2a';
        ctx.fillRect(0, -S * 0.03, L * 0.25, S * 0.06); // grip tape
        ctx.strokeStyle = '#b8bcc0';
        ctx.lineWidth = S * 0.008;
        ctx.beginPath();
        for (let n = 0; n < 6; n++) {
          const nx = L * (0.68 + n * 0.05), side = n % 2 ? 1 : -1;
          ctx.moveTo(nx, side * S * 0.05);
          ctx.lineTo(nx + S * 0.01, side * S * 0.1);
        }
        ctx.stroke();
        if (after > 0) {
          ctx.fillStyle = 'rgba(130,8,8,0.85)';
          ctx.beginPath(); ctx.ellipse(L * 0.85, 0, S * 0.12, S * 0.05, 0, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
      };
      // motion blur: fading copies along the swing
      for (let n = 4; n >= 1; n--) drawBat(ang + n * 0.07 * (1 - after * 3), 0.12 * (5 - n) * (after > 0 ? 0.4 : 1));
      drawBat(ang, 1);
      // the arm holding it
      ctx.fillStyle = '#1d2228';
      ctx.beginPath();
      ctx.ellipse(px + Math.cos(ang) * S * 0.05, py + Math.sin(ang) * S * 0.05, S * 0.25, S * 0.11, ang, 0, Math.PI * 2);
      ctx.fill();
    };

    const splash = (cx: number, cy: number, S: number, k: number) => {
      const grow = Math.min(1, k / 0.25);
      const e = 1 - Math.pow(1 - grow, 3);
      const R = S * 0.62 * e;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.fillStyle = '#6e0606';
      ctx.beginPath();
      ctx.arc(0, 0, R, 0, Math.PI * 2);
      ctx.fill();
      // spikes flung outwards
      for (const sp of splat) {
        const len = R * (1 + sp.len);
        const wdt = R * sp.w * 3;
        ctx.beginPath();
        ctx.moveTo(Math.cos(sp.a + sp.w) * R * 0.8, Math.sin(sp.a + sp.w) * R * 0.8);
        ctx.quadraticCurveTo(Math.cos(sp.a) * len * 0.7, Math.sin(sp.a) * len * 0.7, Math.cos(sp.a) * len, Math.sin(sp.a) * len);
        ctx.quadraticCurveTo(Math.cos(sp.a) * len * 0.7 + wdt * 0.2, Math.sin(sp.a) * len * 0.7, Math.cos(sp.a - sp.w) * R * 0.8, Math.sin(sp.a - sp.w) * R * 0.8);
        ctx.fill();
        ctx.beginPath(); ctx.arc(Math.cos(sp.a) * len, Math.sin(sp.a) * len, wdt * 0.45, 0, Math.PI * 2); ctx.fill();
      }
      for (const s of specks) {
        ctx.beginPath(); ctx.arc(Math.cos(s.a) * R * s.d * 1.2, Math.sin(s.a) * R * s.d * 1.2, S * s.s * e, 0, Math.PI * 2); ctx.fill();
      }
      // a wetter, brighter middle
      const g = ctx.createRadialGradient(-R * 0.2, -R * 0.25, 0, 0, 0, R);
      g.addColorStop(0, 'rgba(190,30,30,0.55)');
      g.addColorStop(1, 'rgba(190,30,30,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
      // drips running down
      ctx.fillStyle = '#6e0606';
      for (const d of drips) {
        const run = Math.max(0, k - 0.25 - d.start) * d.speed * S * 2.2;
        if (run <= 0) continue;
        const x = d.x * R, y0 = Math.sqrt(Math.max(0, R * R - x * x)) * 0.9;
        const wdt = d.w * S;
        ctx.beginPath();
        ctx.roundRect(x - wdt / 2, y0, wdt, run, wdt / 2);
        ctx.fill();
        ctx.beginPath(); ctx.arc(x, y0 + run, wdt * 0.8, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    };

    requestAnimationFrame(frame);
  });
}
