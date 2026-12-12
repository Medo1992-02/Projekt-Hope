// Building blocks for the 3D view: small PS2-style textures, shared materials and geometry helpers.
// World tile (x, y) is three.js (x, height, y); one tile is one unit.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const tmpColor = new THREE.Color();

export function col(hex: string, jitter = 0, seed = 0) {
  const c = new THREE.Color(hex);
  if (jitter) {
    const j = 1 + (((Math.sin(seed * 12.9898) * 43758.5453) % 1 + 1) % 1 - 0.5) * jitter;
    c.multiplyScalar(j);
  }
  return c;
}

/** give a geometry one flat vertex colour, a uv set and no index, so everything can be merged */
export function paint(g: THREE.BufferGeometry, c: THREE.Color): THREE.BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g;
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  if (!geo.attributes.normal) geo.computeVertexNormals();
  return geo;
}

/** collects coloured pieces and merges them into one mesh: one draw call for many things */
export class Batch {
  parts: THREE.BufferGeometry[] = [];
  /** a box from (x0, y0, z0) to (x1, y1, z1); y is up */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: THREE.Color | string, rotY = 0, cx?: number, cz?: number) {
    const g = new THREE.BoxGeometry(Math.max(0.001, x1 - x0), Math.max(0.001, y1 - y0), Math.max(0.001, z1 - z0));
    if (rotY) {
      g.rotateY(rotY);
      g.translate((cx ?? (x0 + x1) / 2), (y0 + y1) / 2, (cz ?? (z0 + z1) / 2));
    } else g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    this.parts.push(paint(g, typeof c === 'string' ? col(c) : c));
  }
  add(g: THREE.BufferGeometry, c: THREE.Color | string) {
    this.parts.push(paint(g, typeof c === 'string' ? col(c) : c));
  }
  mesh(mat: THREE.Material): THREE.Mesh | null {
    if (!this.parts.length) return null;
    const merged = mergeGeometries(this.parts, false);
    for (const p of this.parts) p.dispose();
    this.parts = [];
    if (!merged) return null;
    const m = new THREE.Mesh(merged, mat);
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    return m;
  }
}

// ------------------------------------------------------------------ textures

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 1;
  return t;
}

function rnd(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

/** grey speckle that gives ground and props a gritty surface */
export function noiseTexture() {
  const r = rnd(7);
  return canvasTex(64, 64, (g) => {
    const img = g.createImageData(64, 64);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = 190 + r() * 65;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    g.globalAlpha = 0.25;
    for (let k = 0; k < 40; k++) { g.fillStyle = r() < 0.5 ? '#000' : '#fff'; g.fillRect(r() * 64, r() * 64, 1 + r() * 3, 1 + r() * 2); }
  });
}

/** a wall face, one tile wide and two tiles high, for each house style */
export function wallTexture(style: string) {
  const r = rnd(style.length * 31);
  return canvasTex(64, 128, (g) => {
    const base = { fachwerk: '#efe6d2', holz: '#8a6038', putz: '#d9d2c5', ziegel: '#a9533c' }[style] ?? '#cccccc';
    g.fillStyle = base;
    g.fillRect(0, 0, 64, 128);
    // plaster grain
    for (let k = 0; k < 400; k++) { g.fillStyle = `rgba(0,0,0,${r() * 0.08})`; g.fillRect(r() * 64, r() * 128, 2, 2); }
    if (style === 'fachwerk') {
      g.fillStyle = '#4a3222';
      g.fillRect(0, 0, 64, 7); g.fillRect(0, 121, 64, 7); g.fillRect(0, 60, 64, 6);
      g.fillRect(0, 0, 6, 128); g.fillRect(58, 0, 6, 128);
      g.save(); g.lineWidth = 6; g.strokeStyle = '#4a3222';
      g.beginPath(); g.moveTo(4, 64); g.lineTo(60, 124); g.moveTo(60, 4); g.lineTo(4, 60); g.stroke(); g.restore();
    } else if (style === 'holz') {
      for (let y = 0; y < 128; y += 11) {
        g.fillStyle = `rgb(${110 + r() * 25},${72 + r() * 15},${40 + r() * 10})`;
        g.fillRect(0, y, 64, 10);
        g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, y + 9, 64, 2);
        g.fillStyle = 'rgba(255,220,170,0.12)'; g.fillRect(0, y + 1, 64, 2);
      }
    } else if (style === 'ziegel') {
      g.fillStyle = '#d8c8b4';
      for (let y = 0; y < 128; y += 8) {
        g.fillRect(0, y, 64, 1.5);
        const off = (y / 8) % 2 ? 8 : 0;
        for (let x = off; x < 64; x += 16) g.fillRect(x, y, 1.5, 8);
      }
      for (let k = 0; k < 60; k++) { g.fillStyle = `rgba(${r() < 0.5 ? '60,20,10' : '200,110,80'},${0.25 * r()})`; g.fillRect(Math.floor(r() * 4) * 16, Math.floor(r() * 16) * 8, 15, 7); }
    } else {
      // plaster with a stone base
      g.fillStyle = 'rgba(80,75,70,0.35)';
      g.fillRect(0, 112, 64, 16);
    }
  });
}

/** roof tiles, grey so the roof colour can tint them */
export function roofTexture() {
  const r = rnd(99);
  return canvasTex(64, 64, (g) => {
    g.fillStyle = '#d0d0d0';
    g.fillRect(0, 0, 64, 64);
    for (let y = 0; y < 64; y += 8) {
      const off = (y / 8) % 2 ? 4 : 0;
      for (let x = -off; x < 64; x += 8) {
        const v = 170 + r() * 70;
        g.fillStyle = `rgb(${v},${v},${v})`;
        g.beginPath(); g.roundRect(x + 0.5, y + 0.5, 7, 7.5, [0, 0, 3, 3]); g.fill();
      }
      g.fillStyle = 'rgba(0,0,0,0.35)';
      g.fillRect(0, y + 7, 64, 1);
    }
  });
}

/** soft round shadow */
export function blobTexture() {
  return canvasTex(64, 64, (g) => {
    const gr = g.createRadialGradient(32, 32, 2, 32, 32, 31);
    gr.addColorStop(0, 'rgba(0,0,0,0.6)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
  }, false);
}

/** a white blood splat; the colour comes from each instance */
export function splatTexture() {
  const r = rnd(5);
  return canvasTex(64, 64, (g) => {
    g.fillStyle = '#fff';
    g.beginPath();
    for (let k = 0; k <= 14; k++) {
      const a = (k / 14) * Math.PI * 2, rr = 14 + r() * 8;
      const x = 32 + Math.cos(a) * rr, y = 32 + Math.sin(a) * rr;
      if (k) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.fill();
    for (let k = 0; k < 14; k++) {
      const a = r() * Math.PI * 2, d = 20 + r() * 10, s = 1 + r() * 3;
      g.beginPath(); g.arc(32 + Math.cos(a) * d, 32 + Math.sin(a) * d, s, 0, Math.PI * 2); g.fill();
    }
  }, false);
}

/** flame sprite */
export function flameTexture() {
  return canvasTex(32, 64, (g) => {
    const gr = g.createRadialGradient(16, 46, 2, 16, 40, 30);
    gr.addColorStop(0, 'rgba(255,240,170,1)');
    gr.addColorStop(0.35, 'rgba(255,150,40,0.95)');
    gr.addColorStop(0.7, 'rgba(220,60,10,0.6)');
    gr.addColorStop(1, 'rgba(120,20,0,0)');
    g.fillStyle = gr;
    g.beginPath(); g.moveTo(16, 0); g.quadraticCurveTo(32, 40, 26, 60); g.lineTo(6, 60); g.quadraticCurveTo(0, 40, 16, 0); g.fill();
  });
}

/** text on a board, for shop signs */
export function labelTexture(text: string) {
  const c = document.createElement('canvas');
  const g = c.getContext('2d')!;
  g.font = 'bold 28px system-ui, sans-serif';
  const w = Math.ceil(g.measureText(text).width) + 24;
  c.width = w; c.height = 44;
  g.font = 'bold 28px system-ui, sans-serif';
  g.fillStyle = 'rgba(25,25,30,0.88)';
  g.beginPath(); g.roundRect(0, 0, w, 44, 8); g.fill();
  g.fillStyle = '#f2e6c4';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, w / 2, 23);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return { tex: t, aspect: w / 44 };
}

export function setColor(arr: Float32Array, i: number, hex: string) {
  tmpColor.set(hex);
  arr[i * 3] = tmpColor.r; arr[i * 3 + 1] = tmpColor.g; arr[i * 3 + 2] = tmpColor.b;
}

// ------------------------------------------------------------------ people and the end of the world

/** a face painted around a sphere: the face looks along +x, which is the middle of the texture */
export function faceTexture(zombie: boolean) {
  return canvasTex(128, 64, (g) => {
    const skin = zombie ? '#e4ecd6' : '#ffffff';
    g.fillStyle = skin;
    g.fillRect(0, 0, 128, 64);
    const r = rnd(zombie ? 3 : 4);
    // soft shading and blotches
    for (let k = 0; k < 120; k++) {
      g.fillStyle = zombie ? `rgba(${60 + r() * 40},${70 + r() * 30},${40},${r() * 0.18})` : `rgba(200,140,120,${r() * 0.08})`;
      g.beginPath(); g.arc(r() * 128, r() * 64, 1 + r() * 4, 0, Math.PI * 2); g.fill();
    }
    const cx = 64;
    if (zombie) {
      // sunken, dark sockets with pale eyes
      g.fillStyle = 'rgba(40,30,25,0.85)';
      g.beginPath(); g.ellipse(cx - 7, 27, 6, 4.5, 0, 0, Math.PI * 2); g.ellipse(cx + 7, 27, 6, 4.5, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#f4f0b0';
      g.beginPath(); g.arc(cx - 7, 27, 2.4, 0, Math.PI * 2); g.arc(cx + 7, 27, 2.4, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#300';
      g.fillRect(cx - 7.5, 26.5, 1.2, 1.2); g.fillRect(cx + 6.5, 26.5, 1.2, 1.2);
      // torn mouth, teeth and blood
      g.fillStyle = '#2a0505';
      g.beginPath(); g.ellipse(cx, 44, 7, 4, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#d8cfa2';
      for (let k = 0; k < 5; k++) if (k !== 2) g.fillRect(cx - 6 + k * 2.6, 41, 1.8, 2.4);
      g.fillStyle = 'rgba(130,10,10,0.9)';
      g.fillRect(cx - 4, 47, 2, 8); g.fillRect(cx + 3, 47, 1.5, 5);
      g.beginPath(); g.ellipse(cx + 18, 20, 5, 3, 0.4, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(50,20,40,0.5)';
      g.fillRect(cx - 2, 33, 4, 4);
    } else {
      g.fillStyle = 'rgba(120,70,50,0.35)';
      g.fillRect(cx - 1.5, 30, 3, 7); // nose
      g.fillStyle = '#ffffff';
      g.beginPath(); g.ellipse(cx - 7, 27, 4, 2.6, 0, 0, Math.PI * 2); g.ellipse(cx + 7, 27, 4, 2.6, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#3a2a1a';
      g.beginPath(); g.arc(cx - 6.5, 27, 1.8, 0, Math.PI * 2); g.arc(cx + 7.5, 27, 1.8, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(70,45,30,0.9)';
      g.fillRect(cx - 11, 21.5, 8, 1.8); g.fillRect(cx + 3, 21.5, 8, 1.8); // brows
      g.fillStyle = 'rgba(150,70,60,0.8)';
      g.fillRect(cx - 4, 41, 8, 1.8); // mouth
      g.fillStyle = 'rgba(90,60,40,0.25)';
      g.fillRect(cx - 9, 44, 18, 8); // stubble
    }
  });
}

/** woven cloth with folds; the zombie version is torn and soaked in blood */
export function clothTexture(zombie: boolean) {
  return canvasTex(64, 64, (g) => {
    const r = rnd(zombie ? 11 : 12);
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, 64, 64);
    for (let y = 0; y < 64; y += 2) { g.fillStyle = `rgba(0,0,0,${0.04 + r() * 0.04})`; g.fillRect(0, y, 64, 1); }
    // folds
    for (let k = 0; k < 6; k++) {
      g.strokeStyle = 'rgba(0,0,0,0.18)';
      g.lineWidth = 2;
      g.beginPath(); const x = r() * 64; g.moveTo(x, 0); g.quadraticCurveTo(x + (r() - 0.5) * 20, 32, x + (r() - 0.5) * 10, 64); g.stroke();
    }
    if (zombie) {
      for (let k = 0; k < 7; k++) {
        g.fillStyle = `rgba(${90 + r() * 50},5,5,${0.6 + r() * 0.3})`;
        g.beginPath(); g.ellipse(r() * 64, r() * 64, 3 + r() * 9, 2 + r() * 6, r() * 3, 0, Math.PI * 2); g.fill();
      }
      for (let k = 0; k < 4; k++) { g.fillStyle = 'rgba(30,25,20,0.7)'; g.fillRect(r() * 60, r() * 60, 2 + r() * 6, 1 + r() * 3); }
      g.fillStyle = 'rgba(80,60,40,0.3)';
      g.fillRect(0, 50, 64, 14);
    }
  });
}

/** blotchy, veined dead skin */
export function deadSkinTexture() {
  return canvasTex(32, 32, (g) => {
    const r = rnd(21);
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, 32, 32);
    for (let k = 0; k < 40; k++) { g.fillStyle = `rgba(${50 + r() * 60},${40 + r() * 40},${50 + r() * 30},${r() * 0.25})`; g.beginPath(); g.arc(r() * 32, r() * 32, 1 + r() * 3, 0, Math.PI * 2); g.fill(); }
    g.strokeStyle = 'rgba(70,40,80,0.35)';
    g.beginPath(); g.moveTo(0, r() * 32); g.lineTo(32, r() * 32); g.stroke();
  });
}

/** a burnt wall: soot over charred planks */
export function burntWallTexture() {
  return canvasTex(64, 128, (g) => {
    const r = rnd(41);
    g.fillStyle = '#3a332e';
    g.fillRect(0, 0, 64, 128);
    for (let y = 0; y < 128; y += 9) { g.fillStyle = `rgba(0,0,0,${0.3 + r() * 0.4})`; g.fillRect(0, y, 64, 2); }
    for (let k = 0; k < 60; k++) { g.fillStyle = `rgba(${r() < 0.2 ? '200,90,30' : '10,8,6'},${r() * 0.5})`; g.fillRect(r() * 64, r() * 128, 1 + r() * 4, 1 + r() * 3); }
    const gr = g.createLinearGradient(0, 0, 0, 128);
    gr.addColorStop(0, 'rgba(0,0,0,0.7)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 128);
  });
}

/** sprayed words, red or black, slightly uneven */
export function graffitiTexture(text: string) {
  const c = document.createElement('canvas');
  const g = c.getContext('2d')!;
  const font = 'bold 54px Impact, "Arial Black", sans-serif';
  g.font = font;
  const w = Math.ceil(g.measureText(text).width) + 30;
  c.width = w; c.height = 80;
  const r = rnd(text.length * 7);
  g.font = font;
  g.textBaseline = 'middle';
  g.fillStyle = r() < 0.6 ? '#b01414' : '#151515';
  g.translate(15, 42);
  g.rotate((r() - 0.5) * 0.08);
  g.fillText(text, 0, 0);
  // drips
  for (let k = 0; k < 6; k++) g.fillRect(r() * (w - 30), 12, 2.5, 8 + r() * 18);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return { tex: t, aspect: w / 80 };
}

// ------------------------------------------------------------------ PS2-style people (painted textures, grey so they can be tinted)
// Lathe and sphere uv: u runs around the body. The front (+x) of a lathe is u = 0.25, of a sphere u = 0.5.

function shadeBands(g: CanvasRenderingContext2D, w: number, h: number, front: number, strength: number) {
  // darker towards the sides and back, like light coming from the front
  for (let x = 0; x < w; x++) {
    const u = x / w;
    const d = Math.min(Math.abs(u - front), 1 - Math.abs(u - front));
    g.fillStyle = `rgba(0,0,0,${Math.min(0.5, d * strength)})`;
    g.fillRect(x, 0, 1, h);
  }
}

/** a T-shirt: crew neck, folds, side seams, hem; torn and bloody for zombies */
export function shirtTexture(zombie: boolean) {
  return canvasTex(128, 128, (g) => {
    const r = rnd(zombie ? 61 : 62);
    g.fillStyle = '#e2e2e2';
    g.fillRect(0, 0, 128, 128);
    // knit
    for (let k = 0; k < 900; k++) { g.fillStyle = `rgba(0,0,0,${r() * 0.07})`; g.fillRect(r() * 128, r() * 128, 1, 1); }
    // folds pulled from the armpits and around the belly
    g.strokeStyle = 'rgba(0,0,0,0.16)';
    g.lineWidth = 3;
    for (const cx of [32, 96]) for (let k = 0; k < 4; k++) {
      g.beginPath(); g.moveTo(cx - 14 + k * 8, 40 + r() * 10); g.quadraticCurveTo(cx - 6 + k * 6, 80, cx - 10 + k * 7 + r() * 6, 120); g.stroke();
    }
    g.strokeStyle = 'rgba(255,255,255,0.18)';
    g.lineWidth = 2;
    for (let k = 0; k < 5; k++) { g.beginPath(); g.moveTo(20 + k * 6, 55 + k * 9); g.quadraticCurveTo(32, 60 + k * 9, 44 - k * 2, 56 + k * 10); g.stroke(); }
    shadeBands(g, 128, 128, 0.25, 0.9);
    // side seams
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.fillRect(0, 0, 2, 128); g.fillRect(63, 0, 2, 128);
    // crew neck: deeper at the front
    g.fillStyle = '#c8c8c8';
    g.fillRect(0, 0, 128, 5);
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.beginPath(); g.ellipse(32, 0, 16, 9, 0, 0, Math.PI); g.fill();
    g.fillStyle = '#d4d4d4';
    g.beginPath(); g.ellipse(32, 0, 13, 6, 0, 0, Math.PI); g.fill();
    // hem
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(0, 122, 128, 2);
    if (zombie) {
      for (let k = 0; k < 9; k++) {
        g.fillStyle = `rgba(${80 + r() * 60},4,4,${0.65 + r() * 0.3})`;
        g.beginPath(); g.ellipse(r() * 128, 20 + r() * 108, 4 + r() * 12, 3 + r() * 9, r() * 3, 0, Math.PI * 2); g.fill();
      }
      // tears with skin showing through
      for (let k = 0; k < 5; k++) {
        const x = r() * 120, y = 30 + r() * 90;
        g.fillStyle = '#7a8a68';
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + 6 + r() * 6, y + 2); g.lineTo(x + 3, y + 8 + r() * 6); g.closePath(); g.fill();
      }
      g.fillStyle = 'rgba(70,55,35,0.35)';
      g.fillRect(0, 100, 128, 28);
    }
  });
}

/** denim: twill lines, faded front, orange seams, worn knees */
export function jeansTexture(zombie: boolean, waist = false) {
  return canvasTex(128, 128, (g) => {
    const r = rnd(zombie ? 71 : 72);
    g.fillStyle = '#c4c4c4';
    g.fillRect(0, 0, 128, 128);
    g.strokeStyle = 'rgba(0,0,0,0.1)';
    g.lineWidth = 1;
    for (let k = -128; k < 128; k += 3) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + 128, 128); g.stroke(); }
    for (let k = 0; k < 700; k++) { g.fillStyle = `rgba(255,255,255,${r() * 0.12})`; g.fillRect(r() * 128, r() * 128, 1, 2); }
    // faded front of the leg
    const fade = g.createRadialGradient(32, waist ? 90 : 50, 4, 32, waist ? 90 : 50, 40);
    fade.addColorStop(0, 'rgba(255,255,255,0.35)');
    fade.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = fade;
    g.fillRect(0, 0, 128, 128);
    shadeBands(g, 128, 128, 0.25, 0.8);
    // side seams with orange stitching
    for (const x of [1, 64]) {
      g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(x - 1, 0, 3, 128);
      g.fillStyle = 'rgba(214,140,60,0.8)';
      for (let y = 0; y < 128; y += 5) g.fillRect(x + 2, y, 1, 3);
    }
    if (waist) {
      // waistband, belt loops, fly and pocket openings
      g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(0, 22, 128, 2);
      g.fillStyle = 'rgba(214,140,60,0.8)'; for (let x = 0; x < 128; x += 5) g.fillRect(x, 19, 3, 1);
      g.fillStyle = 'rgba(0,0,0,0.35)';
      for (const x of [14, 50, 80, 112]) g.fillRect(x, 4, 4, 18);
      g.fillRect(31, 24, 2, 40);
      g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(14, 26); g.quadraticCurveTo(20, 44, 6, 52); g.moveTo(50, 26); g.quadraticCurveTo(44, 44, 58, 52); g.stroke();
      g.fillStyle = '#b08a3a'; g.fillRect(29, 8, 6, 8);
    } else {
      // worn, lighter knees
      g.fillStyle = 'rgba(255,255,255,0.22)';
      g.beginPath(); g.ellipse(32, 64, 14, 10, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 1;
      for (let k = 0; k < 6; k++) { g.beginPath(); g.moveTo(22 + k * 3, 60 + r() * 4); g.lineTo(26 + k * 3, 61 + r() * 4); g.stroke(); }
      g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(0, 124, 128, 4);
    }
    if (zombie) {
      for (let k = 0; k < 6; k++) { g.fillStyle = `rgba(${70 + r() * 50},4,4,${0.5 + r() * 0.3})`; g.beginPath(); g.ellipse(r() * 128, r() * 128, 4 + r() * 10, 3 + r() * 8, 0, 0, Math.PI * 2); g.fill(); }
      g.fillStyle = 'rgba(80,60,35,0.35)'; g.fillRect(0, 90, 128, 38);
    }
  });
}

/** bare skin for arms and neck: soft muscle shading */
export function skinTexture(zombie: boolean) {
  return canvasTex(64, 64, (g) => {
    const r = rnd(zombie ? 81 : 82);
    g.fillStyle = '#f2f2f2';
    g.fillRect(0, 0, 64, 64);
    shadeBands(g, 64, 64, 0.25, 0.55);
    const hi = g.createLinearGradient(0, 0, 0, 64);
    hi.addColorStop(0, 'rgba(255,255,255,0.15)');
    hi.addColorStop(1, 'rgba(0,0,0,0.12)');
    g.fillStyle = hi;
    g.fillRect(0, 0, 64, 64);
    for (let k = 0; k < 80; k++) { g.fillStyle = `rgba(120,70,50,${r() * 0.06})`; g.fillRect(r() * 64, r() * 64, 2, 2); }
    if (zombie) {
      for (let k = 0; k < 30; k++) { g.fillStyle = `rgba(${50 + r() * 40},${40 + r() * 30},${55},${r() * 0.3})`; g.beginPath(); g.arc(r() * 64, r() * 64, 1 + r() * 4, 0, Math.PI * 2); g.fill(); }
      g.strokeStyle = 'rgba(70,40,90,0.4)';
      for (let k = 0; k < 4; k++) { g.beginPath(); g.moveTo(r() * 64, 0); g.bezierCurveTo(r() * 64, 20, r() * 64, 40, r() * 64, 64); g.stroke(); }
      // dried blood smears and fresh drips
      for (let k = 0; k < 7; k++) {
        g.fillStyle = `rgba(${90 + r() * 50},${6 + r() * 10},${6 + r() * 8},${0.45 + r() * 0.4})`;
        g.beginPath(); g.ellipse(r() * 64, r() * 64, 2 + r() * 6, 1 + r() * 3, r() * 3, 0, Math.PI * 2); g.fill();
      }
      g.fillStyle = 'rgba(110,8,8,0.8)';
      for (let k = 0; k < 5; k++) g.fillRect(r() * 64, r() * 40, 1.5, 6 + r() * 14);
    }
  });
}

/** a painted face around the head: shaded eyes, brows, nose, lips, stubble and ears */
export function headTexture(zombie: boolean) {
  return canvasTex(256, 128, (g) => {
    const r = rnd(zombie ? 91 : 92);
    g.fillStyle = zombie ? '#e8eedc' : '#f4ece6';
    g.fillRect(0, 0, 256, 128);
    // light from the front: the face (u = 0.5) brightest, back of the head darker
    shadeBands(g, 256, 128, 0.5, 0.6);
    const cx = 128;
    // cheek and temple shading
    g.fillStyle = 'rgba(120,70,60,0.12)';
    g.beginPath(); g.ellipse(cx - 22, 70, 10, 14, 0, 0, Math.PI * 2); g.ellipse(cx + 22, 70, 10, 14, 0, 0, Math.PI * 2); g.fill();
    // ears on the sides
    for (const ex of [64, 192]) {
      g.fillStyle = 'rgba(160,90,80,0.45)';
      g.beginPath(); g.ellipse(ex, 60, 6, 12, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(90,40,35,0.5)'; g.lineWidth = 1.5;
      g.beginPath(); g.ellipse(ex, 60, 3.5, 8, 0, -1.4, 1.4); g.stroke();
    }
    // brow ridge shadow and eyebrows
    g.fillStyle = 'rgba(60,35,30,0.28)';
    g.fillRect(cx - 24, 50, 48, 9);
    g.fillStyle = zombie ? 'rgba(40,35,30,0.6)' : 'rgba(60,40,28,0.9)';
    g.save(); g.translate(cx - 12, 49); g.rotate(0.08); g.fillRect(-10, -2, 19, 4); g.restore();
    g.save(); g.translate(cx + 12, 49); g.rotate(-0.08); g.fillRect(-9, -2, 19, 4); g.restore();
    // eyes
    for (const s of [-1, 1]) {
      const ex = cx + s * 11, ey = 58;
      if (zombie) {
        g.fillStyle = 'rgba(30,22,20,0.85)'; g.beginPath(); g.ellipse(ex, ey, 7, 5, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#d6d4c4'; g.beginPath(); g.ellipse(ex, ey, 4, 2.6, 0, 0, Math.PI * 2); g.fill(); g.fillStyle = 'rgba(120,120,110,0.6)'; g.beginPath(); g.arc(ex, ey, 1.4, 0, Math.PI * 2); g.fill(); g.fillStyle = 'rgba(140,30,30,0.5)'; g.fillRect(ex - 4, ey + 1, 8, 1);
        g.fillStyle = 'rgba(120,20,20,0.6)'; g.fillRect(ex - 4, ey, 8, 1);
      } else {
        g.fillStyle = 'rgba(80,50,40,0.35)'; g.beginPath(); g.ellipse(ex, ey + 1, 7, 4.5, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#f2efe8'; g.beginPath(); g.ellipse(ex, ey, 5.5, 2.8, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#5a3e26'; g.beginPath(); g.arc(ex + s * 0.5, ey, 2.4, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#111'; g.beginPath(); g.arc(ex + s * 0.5, ey, 1.1, 0, Math.PI * 2); g.fill();
        g.fillStyle = 'rgba(40,25,20,0.8)'; g.fillRect(ex - 6, ey - 3.5, 12, 1.5); // upper lid
      }
    }
    // nose: light bridge, shadowed side, nostrils
    g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(cx - 1.5, 58, 3, 14);
    g.fillStyle = 'rgba(110,60,50,0.35)'; g.fillRect(cx + 2, 60, 3, 13);
    g.fillStyle = 'rgba(70,35,30,0.6)'; g.beginPath(); g.ellipse(cx - 3, 74, 2, 1.2, 0, 0, Math.PI * 2); g.ellipse(cx + 3, 74, 2, 1.2, 0, 0, Math.PI * 2); g.fill();
    // mouth
    if (zombie) {
      g.fillStyle = '#250404'; g.beginPath(); g.ellipse(cx, 85, 9, 5, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#d6cc9c'; for (let k = 0; k < 6; k++) if (k !== 2) g.fillRect(cx - 8 + k * 3, 81, 2, 3);
      g.fillStyle = 'rgba(130,8,8,0.9)'; g.fillRect(cx - 5, 89, 2, 22); g.fillRect(cx + 4, 89, 1.5, 15); g.fillRect(cx - 1, 90, 2, 28); g.fillStyle = 'rgba(100,6,6,0.45)'; g.beginPath(); g.ellipse(cx, 96, 12, 8, 0, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.ellipse(cx + 26, 46, 7, 4, 0.5, 0, Math.PI * 2); g.fill();
    } else {
      g.fillStyle = 'rgba(150,75,65,0.75)'; g.fillRect(cx - 7, 83, 14, 2.5);
      g.fillStyle = 'rgba(110,50,45,0.8)'; g.fillRect(cx - 6, 85.5, 12, 2);
      g.fillStyle = 'rgba(80,40,35,0.4)'; g.fillRect(cx - 8, 85, 16, 1);
    }
    // stubble on jaw, chin and upper lip
    for (let k = 0; k < 700; k++) {
      const a = r() * Math.PI, rr = 20 + r() * 14;
      const x = cx + Math.cos(a) * rr * (r() < 0.5 ? -1 : 1) * 0.9, y = 76 + Math.sin(a) * rr * 0.9;
      if (y > 120) continue;
      g.fillStyle = `rgba(40,30,25,${r() * 0.28})`;
      g.fillRect(x, y, 1, 1);
    }
    for (let k = 0; k < 120; k++) { g.fillStyle = `rgba(40,30,25,${r() * 0.25})`; g.fillRect(cx - 9 + r() * 18, 78 + r() * 4, 1, 1); }
    if (zombie) {
      for (let k = 0; k < 40; k++) { g.fillStyle = `rgba(60,70,40,${r() * 0.2})`; g.beginPath(); g.arc(r() * 256, r() * 128, 2 + r() * 5, 0, Math.PI * 2); g.fill(); }
    }
  });
}

/** soft moving ripples for the sea and lakes */
export function waterTexture() {
  const r = rnd(33);
  return canvasTex(128, 128, (g) => {
    g.fillStyle = '#d8dde2';
    g.fillRect(0, 0, 128, 128);
    // wavy bright and dark bands that tile seamlessly
    for (let k = 0; k < 26; k++) {
      const y0 = r() * 128, amp = 2 + r() * 4, len = 20 + r() * 50, x0 = r() * 128, bright = r() < 0.5;
      g.strokeStyle = bright ? `rgba(255,255,255,${0.35 + r() * 0.35})` : `rgba(90,110,130,${0.18 + r() * 0.2})`;
      g.lineWidth = 1 + r() * 1.5;
      for (const ox of [-128, 0, 128]) for (const oy of [-128, 0, 128]) {
        g.beginPath();
        for (let x = 0; x <= len; x += 3) {
          const px = x0 + x + ox, py = y0 + Math.sin(x * 0.25 + k) * amp + oy;
          if (x) g.lineTo(px, py); else g.moveTo(px, py);
        }
        g.stroke();
      }
    }
  });
}
