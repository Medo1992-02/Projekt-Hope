import { character } from './character';
// 3D view in the style of early-2000s console games, drawn with WebGL (three.js).
// Low-poly models, small textures, vertex colours, fog, and a dynamic resolution that keeps the game above 30 fps.

import * as THREE from 'three';
import { Game, Zombie, zombieKind, ZombieKind, SwingKind } from './game';
import { World, T, O, B, Building } from './world';
import { hash2 } from './rng';
import { ITEMS } from './items';
import type { Input } from './input';
import { settings, onSettingsChange } from './settings';
import { quality, onQualityChange, currentLevel } from './quality';
import { anyGroundColor, groundColor, waterDepth, buildMinimap } from './colors';
import {
  Batch, col, noiseTexture, waterTexture, wallTexture, roofTexture, blobTexture, splatTexture, flameTexture, labelTexture,
  burntWallTexture, graffitiTexture, shirtTexture, jeansTexture, skinTexture, headTexture,
} from './three-kit';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

type Rig = 'p' | 'z';
const PART_NAMES = ['chest', 'pelvis', 'neck', 'head', 'hair', 'sleeve', 'upper', 'fore', 'hand', 'thigh', 'shin', 'foot', 'eyes', 'wound', 'band', 'beard', 'hairlong', 'pack'] as const;
/** [torso twist, right upper arm, right elbow, left upper arm, left elbow, right arm out, lean] for an attack at progress u (0..1) */
function attackPose(kind: SwingKind, u: number): number[] {
  const idle = [0, 0.75, 0.95, 0.65, 1.05, 0.1, 0];
  const P: Record<SwingKind, number[][]> = {
    // pull the blade back, then a fast thrust forward
    stich: [[0.4, 0.45, 2.0, 0.6, 1.0, 0.25, -0.05], [-0.3, 1.55, 0.05, 0.45, 1.3, 0.05, 0.18]],
    faust: [[0.45, 0.5, 2.2, 1.1, 1.9, 0.3, -0.05], [-0.35, 1.5, 0.08, 0.9, 1.9, 0.0, 0.15]],
    // wound back over the right shoulder, then a wide two-handed swing across
    schwung: [[1.15, 1.4, 0.55, 1.3, 0.7, 0.9, -0.05], [-1.2, 1.45, 0.15, 1.45, 0.25, -0.15, 0.12]],
    // raised high above the head, then brought down hard
    hieb: [[0.15, 2.95, 0.75, 2.75, 0.85, 0.15, -0.2], [0.0, 0.8, 0.12, 0.75, 0.25, 0.05, 0.4]],
  };
  const [wind, hit] = P[kind];
  const mix = (a: number[], b: number[], k: number) => a.map((v, i) => v + (b[i] - v) * k);
  const ease = (k: number) => k * k * (3 - 2 * k);
  if (u < 0.35) return mix(idle, wind, ease(u / 0.35));
  if (u < 0.55) { const k = (u - 0.35) / 0.2; return mix(wind, hit, k * k); }
  return mix(hit, idle, ease((u - 0.55) / 0.45));
}

const PART_COUNT: Partial<Record<string, number>> = { sleeve: 2, upper: 2, fore: 2, hand: 2, thigh: 2, shin: 2, foot: 2, wound: 10, band: 6, pack: 9 };
type PartName = typeof PART_NAMES[number];
interface Fire { x: number; y: number; flame: boolean }

const CH = 16; // tiles per chunk
const WALL = 2.0; // wall height
const CUT = 0.25; // wall height when you are inside
const ZOOM = { nah: 0.75, normal: 1, weit: 1.35 };
const MAX_PEOPLE = 140;

let sharedGL: THREE.WebGLRenderer | null = null;

/** can this browser draw 3D at all? */
export function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch { return false; }
}

interface Chunk { group: THREE.Group; buildings: number[]; fires: Fire[]; corpses: { x: number; y: number; a: number; look: number }[] }
interface BMesh {
  group: THREE.Group; walls: THREE.Mesh[]; roof: THREE.Group; furniture: THREE.Mesh | null;
  open: THREE.Group; box: THREE.Box3; label: THREE.Sprite | null; faded: boolean; cut: boolean;
}

export class Renderer3D {
  readonly canvas: HTMLCanvasElement;
  minimap: HTMLCanvasElement;
  showPlayer = true;
  cssW = 0;
  cssH = 0;
  private gl: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(32, 1, 0.5, 120);
  private sun = new THREE.DirectionalLight(0xffffff, 1.6);
  private hemi = new THREE.HemisphereLight(0xbcd2ff, 0x4a4030, 1.0);
  private nearLight = new THREE.PointLight(0xffd8a0, 0, 7, 1.5);
  private flash = new THREE.SpotLight(0xfff2d0, 0, 16, 0.5, 0.5, 1.2);
  private fireLights: THREE.PointLight[] = [];
  private fx: HTMLCanvasElement;
  private fctx: CanvasRenderingContext2D;
  private depth: Uint8Array;
  private ro: ResizeObserver | null = null;
  private time = 0;
  private camX = 0;
  private camY = 0;
  private pixelRatio = 1;
  private fpsAcc = 0;
  private fpsN = 0;
  private visible = new Set<Zombie>();
  private chunks = new Map<number, Chunk>();
  private bm = new Map<number, BMesh>();
  private disposed = false;
  // materials and textures
  private tex = { noise: noiseTexture(), roof: roofTexture(), blob: blobTexture(), splat: splatTexture(), flame: flameTexture() };
  private mat: Record<string, THREE.Material> = {};
  private wallMat: Record<string, THREE.MeshLambertMaterial> = {};
  private wallFade: Record<string, THREE.MeshLambertMaterial> = {};
  // dynamic, instanced things
  private parts: Record<Rig, Record<PartName, THREE.InstancedMesh>> = { p: {} as Record<PartName, THREE.InstancedMesh>, z: {} as Record<PartName, THREE.InstancedMesh> };
  private ash: THREE.Points;
  private graffiti = new Map<string, { tex: THREE.CanvasTexture; aspect: number }>();
  private shadows!: THREE.InstancedMesh;
  private doors!: THREE.InstancedMesh;
  private things!: THREE.InstancedMesh;
  private cropMesh!: THREE.InstancedMesh;
  private crowMesh!: THREE.InstancedMesh;
  private ship!: THREE.Group;
  private dinghy!: THREE.Group;
  private heli!: THREE.Group;
  /** the blur of a swing */
  private trail!: THREE.Mesh;
  private rotor!: THREE.Mesh;
  private cars = new Map<object, THREE.Group>();
  private fishBoat: THREE.Mesh | null = null;
  private snowPts!: THREE.Points;
  private waterTex!: THREE.Texture;
  private waterTex2!: THREE.Texture;
  private animalGeo: Record<string, THREE.BufferGeometry> = {};
  private animalMeshes: THREE.Mesh[] = [];
  private dogMesh: THREE.Group | null = null;
  private dogTail: THREE.Mesh | null = null;
  private decals!: THREE.InstancedMesh;
  private decalNext = 0;
  private pools!: THREE.InstancedMesh;
  private bits!: THREE.InstancedMesh;
  private smoke!: THREE.InstancedMesh;
  private flames: THREE.Sprite[] = [];
  private weapon: THREE.Mesh;
  private weaponId = '';
  private highlight: THREE.LineSegments;
  private rain: THREE.LineSegments;
  private rainPos: Float32Array;
  private ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private ray = new THREE.Raycaster();

  constructor(canvas: HTMLCanvasElement, private game: Game) {
    this.canvas = canvas;
    if (!sharedGL) {
      sharedGL = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
      sharedGL.outputColorSpace = THREE.SRGBColorSpace;
    }
    this.gl = sharedGL;
    this.depth = waterDepth(game.world);
    this.minimap = buildMinimap(game.world, this.depth);
    this.fx = document.getElementById('fx') as HTMLCanvasElement;
    this.fctx = this.fx.getContext('2d')!;
    this.camX = game.player.x;
    this.camY = game.player.y;

    // materials
    const lam = (o: THREE.MeshLambertMaterialParameters) => new THREE.MeshLambertMaterial(o);
    this.mat.ground = lam({ vertexColors: true, map: this.tex.noise });
    this.mat.prop = lam({ vertexColors: true, map: this.tex.noise });
    this.mat.propFade = lam({ vertexColors: true, map: this.tex.noise, transparent: true, opacity: 0.28, depthWrite: false });
    this.mat.roof = lam({ vertexColors: true, map: this.tex.roof, side: THREE.DoubleSide });
    this.mat.roofFade = lam({ vertexColors: true, map: this.tex.roof, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide });
    this.waterTex = waterTexture();
    this.waterTex2 = this.waterTex.clone();
    this.mat.water = currentLevel() === 'niedrig'
      ? lam({ vertexColors: true, map: this.waterTex, transparent: true, opacity: 0.84, depthWrite: false })
      : new THREE.MeshPhongMaterial({ vertexColors: true, map: this.waterTex, specularMap: this.waterTex2, shininess: 70, specular: new THREE.Color(0x8fa4b8), transparent: true, opacity: 0.85, depthWrite: false });
    this.mat.glass = lam({ color: 0xa9d3e6, transparent: true, opacity: 0.45, depthWrite: false });
    this.mat.shadow = new THREE.MeshBasicMaterial({ map: this.tex.blob, transparent: true, depthWrite: false });
    this.mat.decal = new THREE.MeshLambertMaterial({ alphaMap: this.tex.splat, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    this.mat.people = lam({});
    this.mat.smoke = new THREE.MeshBasicMaterial({ color: 0x444444, transparent: true, opacity: 0.35, depthWrite: false });
    const burnt = burntWallTexture();
    this.wallMat.ruin = lam({ map: burnt });
    this.wallFade.ruin = lam({ map: burnt, transparent: true, opacity: 0.25, depthWrite: false });
    for (const st of ['fachwerk', 'holz', 'putz', 'ziegel']) {
      const t = wallTexture(st);
      this.wallMat[st] = lam({ map: t });
      this.wallFade[st] = lam({ map: t, transparent: true, opacity: 0.25, depthWrite: false });
    }

    // lights
    this.scene.add(this.hemi, this.sun, this.sun.target, this.nearLight, this.flash, this.flash.target);
    // every light costs on every pixel: firelight only where the device can afford it
    for (let k = 0; k < (quality().fireLight && currentLevel() !== 'mittel' ? 2 : 0); k++) {
      const l = new THREE.PointLight(0xff8a30, 0, 10, 1.4);
      this.fireLights.push(l);
      this.scene.add(l);
    }
    this.sun.shadow.mapSize.set(1024, 1024);
    const sc = this.sun.shadow.camera;
    sc.left = -22; sc.right = 22; sc.top = 22; sc.bottom = -22; sc.near = 1; sc.far = 80;
    this.sun.shadow.bias = -0.0015;
    this.scene.fog = new THREE.Fog(0x9fb0c0, 30, 60);

    // people: every body part of everybody is one instanced draw call, for the player's look and the zombies' look
    // body shapes turned on a lathe (radius, height), flattened front to back: a torso with chest and shoulders,
    // arms with a biceps, legs that narrow to the ankle
    const lathe = (pts: number[][], seg = 12, depth = 1) => {
      const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
      if (depth !== 1) g.scale(depth, 1, 1);
      return g;
    };
    // a head with a narrower jaw, a nose and ears, all sharing the painted face texture
    const head = new THREE.SphereGeometry(0.1, 16, 12);
    const hp = head.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < hp.count; i++) {
      let x = hp.getX(i), y = hp.getY(i), z = hp.getZ(i);
      x *= 1.08; z *= 0.84; y *= 1.18;
      if (y < 0) { const t = -y / 0.118; z *= 1 - t * 0.3; x *= 1 - t * 0.12; }
      if (y > 0.04 && x < 0) x *= 1.05; // back of the skull
      hp.setXYZ(i, x, y, z);
    }
    head.computeVertexNormals();
    const bit = (g: THREE.BufferGeometry, u: number, v: number) => {
      const n = g.toNonIndexed();
      const uv = new Float32Array(n.attributes.position.count * 2);
      for (let k = 0; k < uv.length; k += 2) { uv[k] = u; uv[k + 1] = v; }
      n.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      return n;
    };
    const nose = bit(new THREE.ConeGeometry(0.018, 0.05, 4).rotateZ(-Math.PI / 2).scale(0.9, 1, 0.8).translate(0.108, -0.005, 0), 0.5, 0.45);
    const earL = bit(new THREE.SphereGeometry(0.02, 5, 4).scale(0.5, 1.3, 0.7).translate(0, 0.0, 0.085), 0.25, 0.5);
    const earR = bit(new THREE.SphereGeometry(0.02, 5, 4).scale(0.5, 1.3, 0.7).translate(0, 0.0, -0.085), 0.75, 0.5);
    const headGeo = mergeGeometries([head.toNonIndexed(), nose, earL, earR], false)!;
    const geo: Record<PartName, THREE.BufferGeometry> = {
      chest: lathe([[0.02, -0.02], [0.13, 0], [0.152, 0.06], [0.146, 0.16], [0.162, 0.27], [0.184, 0.36], [0.196, 0.42], [0.19, 0.465], [0.165, 0.5], [0.125, 0.53], [0.085, 0.555], [0.06, 0.565]], 16, 0.6),
      pelvis: lathe([[0.04, -0.13], [0.125, -0.12], [0.155, -0.07], [0.158, 0.0], [0.15, 0.06], [0.135, 0.09]], 12, 0.7),
      neck: new THREE.CylinderGeometry(0.056, 0.064, 0.11, 10),
      head: headGeo,
      hair: new THREE.SphereGeometry(0.103, 14, 6, 0, Math.PI * 2, 0, Math.PI * 0.4).scale(1.1, 1.06, 0.87).translate(-0.012, 0.03, 0),
      sleeve: lathe([[0.035, 0.012], [0.062, -0.005], [0.07, -0.05], [0.066, -0.13], [0.064, -0.145]], 12),
      upper: lathe([[0.055, 0.03], [0.062, -0.06], [0.058, -0.15], [0.046, -0.27], [0.044, -0.31]], 10),
      fore: lathe([[0.046, 0.02], [0.052, -0.05], [0.044, -0.16], [0.034, -0.27], [0.032, -0.29]], 10),
      hand: new THREE.SphereGeometry(0.048, 7, 6).scale(0.6, 1.55, 1.05).translate(0, -0.06, 0),
      thigh: lathe([[0.09, 0.02], [0.092, -0.06], [0.082, -0.2], [0.066, -0.36], [0.062, -0.44]], 12),
      shin: lathe([[0.064, 0.03], [0.068, -0.08], [0.062, -0.17], [0.048, -0.34], [0.043, -0.44]], 12),
      foot: new THREE.BoxGeometry(0.25, 0.08, 0.1).translate(0.045, 0, 0),
      // glowing eyes, a lump of blood and a ring of bandage
      eyes: mergeGeometries([new THREE.SphereGeometry(0.016, 6, 4).translate(0.094, 0.026, 0.036), new THREE.SphereGeometry(0.016, 6, 4).translate(0.094, 0.026, -0.036)], false)!,
      wound: new THREE.IcosahedronGeometry(1, 1),
      band: new THREE.CylinderGeometry(1, 1, 1, 12, 1, true),
      beard: new THREE.SphereGeometry(0.1, 12, 6, Math.PI / 2, Math.PI, Math.PI * 0.5, Math.PI * 0.4).scale(1.08, 1.05, 0.9).translate(0.006, -0.012, 0),
      hairlong: new THREE.SphereGeometry(0.106, 12, 8, -Math.PI / 2, Math.PI, Math.PI * 0.25, Math.PI * 0.5).scale(1.12, 1.35, 0.94).translate(-0.012, -0.02, 0),
      pack: new THREE.BoxGeometry(1, 1, 1),
    };
    const tex = { shirtP: shirtTexture(false), shirtZ: shirtTexture(true), legP: jeansTexture(false), legZ: jeansTexture(true), waistP: jeansTexture(false, true), waistZ: jeansTexture(true, true) };
    const mats = {
      shirt: { p: lam({ map: tex.shirtP }), z: lam({ map: tex.shirtZ }) },
      legs: { p: lam({ map: tex.legP }), z: lam({ map: tex.legZ }) },
      waist: { p: lam({ map: tex.waistP }), z: lam({ map: tex.waistZ }) },
      skin: { p: lam({ map: skinTexture(false) }), z: lam({ map: skinTexture(true) }) },
      face: { p: lam({ map: headTexture(false) }), z: lam({ map: headTexture(true) }) },
    };
    const plain = lam({});
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
    const woundMat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x220000 });
    const bandMat = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
    for (const rig of ['p', 'z'] as Rig[]) {
      const matFor: Record<PartName, THREE.Material> = {
        chest: mats.shirt[rig], sleeve: mats.shirt[rig], pelvis: mats.waist[rig], thigh: mats.legs[rig], shin: mats.legs[rig],
        upper: mats.skin[rig], fore: mats.skin[rig], hand: mats.skin[rig], neck: mats.skin[rig], head: mats.face[rig], hair: plain, foot: plain,
        eyes: eyeMat, wound: woundMat, band: bandMat, beard: plain, hairlong: plain, pack: plain,
      };
      for (const name of PART_NAMES) {
        const count = PART_COUNT[name] ?? 1;
        const m = new THREE.InstancedMesh(geo[name], matFor[name], (rig === 'p' ? 10 : MAX_PEOPLE) * count);
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        m.setColorAt(0, new THREE.Color(1, 1, 1));
        m.count = 0;
        m.frustumCulled = false;
        m.castShadow = name !== 'eyes' && name !== 'wound';
        this.parts[rig][name] = m;
        this.scene.add(m);
      }
    }
    const flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.shadows = new THREE.InstancedMesh(flat, this.mat.shadow, MAX_PEOPLE + 10);
    this.shadows.frustumCulled = false;
    this.shadows.count = 0;
    this.decals = new THREE.InstancedMesh(flat, this.mat.decal, 1500);
    this.decals.frustumCulled = false;
    this.decals.count = 0;
    this.decals.setColorAt(0, new THREE.Color(1, 0, 0));
    this.pools = new THREE.InstancedMesh(flat, this.mat.decal, 80);
    this.pools.frustumCulled = false;
    this.pools.count = 0;
    this.pools.setColorAt(0, new THREE.Color(0.3, 0, 0));
    this.bits = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), this.mat.people, 700);
    this.bits.frustumCulled = false;
    this.bits.count = 0;
    this.bits.setColorAt(0, new THREE.Color(1, 1, 1));
    this.smoke = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.5, 0), this.mat.smoke, 120);
    this.smoke.frustumCulled = false;
    this.smoke.count = 0;
    this.doors = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: 0xffffff }), 40);
    this.doors.frustumCulled = false;
    this.doors.count = 0;
    this.doors.castShadow = true;
    this.doors.setColorAt(0, new THREE.Color('#6b4423'));
    this.things = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x111111 }), 30);
    this.things.frustumCulled = false;
    this.things.count = 0;
    this.things.setColorAt(0, new THREE.Color(1, 1, 1));
    this.cropMesh = new THREE.InstancedMesh(new THREE.ConeGeometry(0.22, 0.5, 6).translate(0, 0.25, 0), new THREE.MeshLambertMaterial({ color: 0xffffff }), 240);
    this.cropMesh.frustumCulled = false;
    this.cropMesh.count = 0;
    this.cropMesh.setColorAt(0, new THREE.Color(1, 1, 1));
    const bird = new Batch();
    bird.box(-0.09, 0, -0.04, 0.07, 0.08, 0.04, '#141418');
    bird.box(0.05, 0.05, -0.03, 0.12, 0.11, 0.03, '#141418');
    bird.box(0.12, 0.07, -0.01, 0.16, 0.09, 0.01, '#8a7020');
    bird.box(-0.04, 0.07, -0.16, 0.04, 0.085, 0.16, '#1e1e24');
    this.crowMesh = new THREE.InstancedMesh(bird.mesh(this.mat.prop)!.geometry, this.mat.prop, 260);
    this.crowMesh.frustumCulled = false;
    this.crowMesh.count = 0;
    this.scene.add(this.shadows, this.decals, this.pools, this.bits, this.smoke, this.doors, this.things, this.cropMesh, this.crowMesh);
    this.buildRescueModels();
    for (const d of game.decals) this.addDecal(d);
    game.onDecal = (d) => this.addDecal(d);
    game.onBuildingBurned = (bid) => { const b = game.world.buildings[bid]; this.rebuildChunkAt(b.x, b.y); this.rebuildChunkAt(b.x + b.w - 1, b.y + b.h - 1); };

    this.weapon = new THREE.Mesh(new THREE.BufferGeometry(), this.mat.prop);
    this.weapon.visible = false;
    this.scene.add(this.weapon);
    this.highlight = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 0.06, 1)), new THREE.LineBasicMaterial({ color: 0xfff0aa, transparent: true }));
    this.highlight.visible = false;
    this.scene.add(this.highlight);
    // rain lines around the camera
    const nRain = 700;
    this.rainPos = new Float32Array(nRain * 6);
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3));
    this.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0xaabbcc, transparent: true, opacity: 0.5 }));
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    this.scene.add(this.rain);
    for (let k = 0; k < nRain; k++) this.resetDrop(k, true);
    // ash drifting down from the fires
    const ashPos = new Float32Array(300 * 3);
    for (let k = 0; k < 300; k++) { ashPos[k * 3] = (Math.random() - 0.5) * 40; ashPos[k * 3 + 1] = Math.random() * 12; ashPos[k * 3 + 2] = (Math.random() - 0.5) * 40; }
    const ag = new THREE.BufferGeometry();
    ag.setAttribute('position', new THREE.BufferAttribute(ashPos, 3));
    this.ash = new THREE.Points(ag, new THREE.PointsMaterial({ color: 0xb8b4ae, size: 0.07, transparent: true, opacity: 0.75, depthWrite: false }));
    this.ash.frustumCulled = false;
    this.scene.add(this.ash);
    const sg = new THREE.BufferGeometry();
    const sp = new Float32Array(1200 * 3);
    for (let k = 0; k < 1200; k++) { sp[k * 3] = Math.random() * 40 - 20; sp[k * 3 + 1] = Math.random() * 12; sp[k * 3 + 2] = Math.random() * 40 - 20; }
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    this.snowPts = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xf4f8ff, size: 0.09, transparent: true, opacity: 0.9, depthWrite: false }));
    this.snowPts.frustumCulled = false;
    this.snowPts.visible = false;
    this.scene.add(this.snowPts);

    game.world.onChange = (i) => this.tileChanged(i);
    onSettingsChange(() => this.resize());
    onQualityChange(() => this.resize());
    this.resize();
    this.watchSize();
  }

  // ------------------------------------------------------------------ size and resolution

  resize() {
    if (this.disposed) return;
    const r = this.canvas.getBoundingClientRect();
    const w = Math.round(r.width) || window.innerWidth, h = Math.round(r.height) || window.innerHeight;
    this.cssW = w; this.cssH = h;
    this.pixelRatio = this.maxRatio();
    this.gl.setPixelRatio(this.pixelRatio);
    this.gl.setSize(w, h, false);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.fx.width = Math.round(w * dpr); this.fx.height = Math.round(h * dpr);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const q = quality();
    const shadows = q.castShadows;
    if (this.gl.shadowMap.enabled !== shadows) {
      // shaders must be rebuilt when shadows are switched on or off
      this.scene.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m) m.needsUpdate = true; });
    }
    this.gl.shadowMap.enabled = shadows;
    this.gl.shadowMap.type = currentLevel() === 'ultra' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    this.sun.castShadow = shadows;
    const size = currentLevel() === 'ultra' ? 2048 : 1024;
    if (this.sun.shadow.mapSize.x !== size) { this.sun.shadow.mapSize.set(size, size); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
  }

  /** the sharpest resolution this quality level allows, as lines on screen */
  private maxRatio() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const lines = { niedrig: 360, mittel: 480, hoch: 720, ultra: 2000 }[currentLevel()];
    return Math.max(0.3, Math.min(dpr, lines / Math.max(1, this.cssH)));
  }

  /** keep above 30 frames per second by lowering the resolution when needed */
  private adaptResolution(dt: number) {
    this.fpsAcc += dt;
    this.fpsN++;
    if (this.fpsAcc < 1) return;
    const fps = this.fpsN / this.fpsAcc;
    this.fpsAcc = 0; this.fpsN = 0;
    const max = this.maxRatio(), min = Math.max(0.25, 240 / Math.max(1, this.cssH));
    let pr = this.pixelRatio;
    if (fps < 34) pr = Math.max(min, pr * 0.82);
    else if (fps > 52) pr = Math.min(max, pr * 1.08);
    if (Math.abs(pr - this.pixelRatio) > 0.01) {
      this.pixelRatio = pr;
      this.gl.setPixelRatio(pr);
      this.gl.setSize(this.cssW, this.cssH, false);
    }
  }

  watchSize() {
    this.ro?.disconnect();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(this.canvas);
  }
  stopWatching() {
    this.ro?.disconnect();
    this.ro = null;
    this.dispose();
  }

  private dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
    for (const m of Object.values(this.mat)) m.dispose();
    for (const m of Object.values(this.wallMat)) { m.map?.dispose(); m.dispose(); }
    for (const t of Object.values(this.tex)) t.dispose();
    this.scene.clear();
  }

  playerScreen() {
    const p = this.game.player;
    const v = new THREE.Vector3(p.x, 1.2, p.y).project(this.camera);
    return { x: (v.x + 1) / 2 * this.cssW, y: (1 - v.y) / 2 * this.cssH };
  }

  /** the ground point under a screen position (CSS px), in tiles */
  screenToWorld(sx: number, sy: number) {
    this.ray.setFromCamera(new THREE.Vector2((sx / this.cssW) * 2 - 1, -(sy / this.cssH) * 2 + 1), this.camera);
    const hit = new THREE.Vector3();
    if (!this.ray.ray.intersectPlane(this.ground, hit)) return { x: this.game.player.x, y: this.game.player.y };
    return { x: hit.x, y: hit.z };
  }

  aimAt(sx: number, sy: number) {
    const p = this.game.player;
    const w = this.screenToWorld(sx, sy);
    return Math.atan2(w.y - p.y, w.x - p.x);
  }

  // ------------------------------------------------------------------ frame

  draw(input: Input, dt: number) {
    if (this.disposed) return;
    const game = this.game;
    const p = game.player;
    this.time += dt;
    this.adaptResolution(dt);
    const k = 1 - Math.pow(0.0008, dt);
    this.camX += (p.x - this.camX) * k;
    this.camY += (p.y - this.camY) * k;
    // __camZoom: a closer camera for testing and screenshots
    const z = ZOOM[settings.zoom] * ((window as unknown as { __camZoom?: number }).__camZoom ?? 1) * (game.over ? Math.max(0.55, 1 - game.deathT * 0.13) : 1);
    const shake = settings.shake ? game.shake * 0.25 : 0;
    const sx = (Math.random() - 0.5) * shake, sy = (Math.random() - 0.5) * shake;
    this.camera.position.set(this.camX + 13 * z + sx, 17 * z, this.camY + 13 * z + sy);
    this.camera.lookAt(this.camX + sx, 0.6, this.camY + sy);

    this.loadChunks();
    this.updateLight(dt);
    this.updateBuildings();
    this.updatePeople();
    this.updateGore();
    this.updateFires();
    this.updateRescue();
    this.updateVehicles();
    this.updateAnimals();
    this.updateRain(dt);
    this.updateWater();
    this.updateSnow(dt);
    this.updateAsh(dt);
    this.updateHighlight();
    this.gl.render(this.scene, this.camera);
    this.drawOverlay(input);
  }

  // ------------------------------------------------------------------ world chunks

  /** the navy ship, its rubber boat and the helicopter */
  private buildRescueModels() {
    const mk = (fill: (b: Batch) => void) => { const b = new Batch(); fill(b); const m = b.mesh(this.mat.prop)!; m.castShadow = true; return m; };
    this.ship = new THREE.Group();
    this.ship.add(mk((b) => {
      b.box(-5, -0.4, -1.3, 4, 1.1, 1.3, '#5a646c');
      b.add(new THREE.CylinderGeometry(0.01, 1.3, 2.2, 4, 1).rotateZ(-Math.PI / 2).rotateX(Math.PI / 4).scale(1, 0.75, 1).translate(5.1, 0.35, 0), col('#5a646c'));
      b.box(-5, 1.1, -1.32, 4, 1.18, 1.32, '#3a4248');
      b.box(-2.5, 1.1, -0.9, 0.8, 2.3, 0.9, '#6e7880');
      b.box(-1.8, 2.3, -0.7, 0.3, 3.1, 0.7, '#7a848c');
      b.box(-1.0, 2.5, -0.72, 0.2, 2.8, 0.72, '#1a2a3a');
      b.box(-1.3, 3.1, -0.05, -1.2, 5.2, 0.05, '#2a2a2a');
      b.box(-1.9, 4.6, -0.6, -0.6, 4.65, 0.6, '#2a2a2a');
      b.box(2.6, 1.18, -0.25, 3.4, 1.6, 0.25, '#4a545c');
      b.box(3.0, 1.38, -0.05, 4.0, 1.46, 0.05, '#3a3a3a');
      b.box(-5.02, 0.2, -0.5, -4.98, 0.8, 0.5, '#e8e4d8');
    }));
    this.ship.visible = false;
    this.dinghy = new THREE.Group();
    this.dinghy.add(mk((b) => {
      b.add(new THREE.CapsuleGeometry(0.22, 1.6, 4, 8).rotateZ(Math.PI / 2).translate(0, 0.22, 0.55), col('#2a2a2e'));
      b.add(new THREE.CapsuleGeometry(0.22, 1.6, 4, 8).rotateZ(Math.PI / 2).translate(0, 0.22, -0.55), col('#2a2a2e'));
      b.box(-0.9, 0.05, -0.6, 0.9, 0.15, 0.6, '#3a3a40');
      b.box(-1.1, 0.15, -0.3, -0.9, 0.7, 0.3, '#1a1a1a');
      b.box(0.9, 0.12, -0.55, 1.1, 0.35, 0.55, '#2a2a2e');
    }));
    this.dinghy.visible = false;
    this.heli = new THREE.Group();
    this.heli.add(mk((b) => {
      b.box(-1.1, 0.5, -0.5, 1.0, 1.45, 0.5, '#3e4a32');
      b.box(0.6, 0.65, -0.46, 1.25, 1.35, 0.46, '#6a8aa8');
      b.box(-3.2, 1.0, -0.13, -1.1, 1.25, 0.13, '#3e4a32');
      b.box(-3.3, 1.0, -0.04, -2.9, 1.9, 0.04, '#3e4a32');
      b.box(-1.0, 0.0, -0.62, 1.1, 0.06, -0.54, '#1a1a1a');
      b.box(-1.0, 0.0, 0.54, 1.1, 0.06, 0.62, '#1a1a1a');
      for (const x of [-0.6, 0.6]) for (const z of [-0.58, 0.58]) b.box(x - 0.03, 0.06, z - 0.03, x + 0.03, 0.55, z + 0.03, '#1a1a1a');
      b.box(-0.1, 1.45, -0.1, 0.1, 1.65, 0.1, '#1a1a1a');
      b.box(-0.6, 0.9, -0.51, 0.2, 1.1, -0.5, '#e8e4d8');
    }));
    this.rotor = mk((b) => { b.box(-2.6, 0, -0.1, 2.6, 0.04, 0.1, '#111111'); b.box(-0.1, 0, -2.6, 0.1, 0.04, 2.6, '#111111'); });
    this.rotor.matrixAutoUpdate = true;
    this.rotor.position.y = 1.66;
    this.heli.add(this.rotor);
    this.heli.visible = false;
    this.scene.add(this.ship, this.dinghy, this.heli);
    this.trail = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1.4, 18, 1, -0.85, 1.7).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xfff4e0, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.trail.visible = false;
    this.scene.add(this.trail);
  }

  /** deer and hares: one shared shape each, moved around */
  private updateAnimals() {
    const g = this.game;
    if (!this.animalGeo.hirsch) {
      const d = new Batch();
      d.box(-0.45, 0.62, -0.15, 0.45, 1.02, 0.15, '#8a5a32');
      d.box(0.3, 0.9, -0.08, 0.5, 1.3, 0.08, '#8a5a32');
      d.box(0.42, 1.22, -0.07, 0.7, 1.38, 0.07, '#7a4e2a');
      d.box(0.68, 1.26, -0.04, 0.74, 1.32, 0.04, '#1a1a1a');
      for (const z of [-0.06, 0.06]) { d.box(0.48, 1.38, z - 0.015, 0.52, 1.62, z + 0.015, '#5a3a1a'); d.box(0.42, 1.52, z - 0.015, 0.62, 1.55, z + 0.015, '#5a3a1a'); }
      for (const [x, z] of [[-0.35, -0.1], [-0.35, 0.1], [0.35, -0.1], [0.35, 0.1]]) d.box(x - 0.04, 0, z - 0.04, x + 0.04, 0.66, z + 0.04, '#6a4020');
      d.box(-0.5, 0.88, -0.04, -0.42, 0.98, 0.04, '#e8e0d0');
      this.animalGeo.hirsch = d.mesh(this.mat.prop)!.geometry;
      const h = new Batch();
      h.box(-0.18, 0.06, -0.09, 0.14, 0.26, 0.09, '#8a7a62');
      h.box(0.1, 0.16, -0.06, 0.24, 0.3, 0.06, '#8a7a62');
      for (const z of [-0.03, 0.03]) h.box(0.1, 0.3, z - 0.015, 0.14, 0.48, z + 0.015, '#9a8a72');
      h.box(-0.22, 0.14, -0.04, -0.16, 0.2, 0.04, '#f0ece4');
      this.animalGeo.hase = h.mesh(this.mat.prop)!.geometry;
    }
    let n = 0;
    const p = g.player;
    for (const an of g.animals) {
      if (Math.abs(an.x - p.x) > 26 || Math.abs(an.y - p.y) > 26) continue;
      let m = this.animalMeshes[n];
      if (!m) { m = new THREE.Mesh(this.animalGeo.hirsch, this.mat.prop); m.castShadow = true; this.animalMeshes.push(m); this.scene.add(m); }
      n++;
      m.geometry = this.animalGeo[an.kind];
      m.visible = true;
      const run = an.flee > 0 && !an.dead;
      m.position.set(an.x, run ? Math.abs(Math.sin(an.anim * 1.5)) * (an.kind === 'hirsch' ? 0.18 : 0.12) : 0, an.y);
      if (an.dead) m.rotation.set(Math.PI / 2 * Math.min(1, an.deadT * 3), -an.a, 0, 'YXZ');
      else m.rotation.set(0, -an.a, run ? Math.sin(an.anim * 1.5) * 0.12 : Math.sin(this.time * 0.8 + an.x) * 0.03, 'YXZ');
    }
    for (; n < this.animalMeshes.length; n++) this.animalMeshes[n].visible = false;
    // the dog
    const dg = g.dog;
    if (!this.dogMesh) {
      const b = new Batch();
      b.box(-0.3, 0.32, -0.12, 0.28, 0.56, 0.12, '#8a6a42');
      b.box(0.22, 0.46, -0.1, 0.46, 0.68, 0.1, '#8a6a42');
      b.box(0.44, 0.5, -0.06, 0.6, 0.6, 0.06, '#7a5a36');
      b.box(0.58, 0.55, -0.025, 0.62, 0.6, 0.025, '#1a1a1a');
      for (const z of [-0.07, 0.07]) b.box(0.26, 0.66, z - 0.03, 0.34, 0.78, z + 0.03, '#5a3e22');
      for (const [x, z] of [[-0.22, -0.08], [-0.22, 0.08], [0.2, -0.08], [0.2, 0.08]]) b.box(x - 0.035, 0, z - 0.035, x + 0.035, 0.36, z + 0.035, '#6a4a2a');
      b.box(-0.02, 0.54, -0.125, 0.06, 0.56, 0.125, '#c0392b');
      this.dogMesh = new THREE.Group();
      const body = b.mesh(this.mat.prop)!;
      body.castShadow = true;
      this.dogMesh.add(body);
      const tb = new Batch();
      tb.box(-0.02, 0, -0.025, 0.02, 0.26, 0.025, '#8a6a42');
      this.dogTail = tb.mesh(this.mat.prop)!;
      this.dogTail.matrixAutoUpdate = true;
      this.dogTail.position.set(-0.3, 0.52, 0);
      this.dogMesh.add(this.dogTail);
      this.scene.add(this.dogMesh);
    }
    this.dogMesh.visible = !!dg;
    if (dg) {
      const run = dg.moving && !dg.dead;
      this.dogMesh.position.set(dg.x, run ? Math.abs(Math.sin(dg.anim * 1.6)) * 0.07 : 0, dg.y);
      if (dg.dead) this.dogMesh.rotation.set(Math.PI / 2, -dg.a, 0, 'YXZ');
      else this.dogMesh.rotation.set(0, -dg.a, run ? Math.sin(dg.anim * 1.6) * 0.1 : 0, 'YXZ');
      this.dogTail!.rotation.set(Math.sin(this.time * (dg.tame ? 14 : 4)) * (dg.tame ? 0.6 : 0.2), 0, -0.6);
    }
  }

  /** cars you can drive, drawn where they are */
  private updateVehicles() {
    const g = this.game;
    const seen = new Set<object>();
    for (const v of g.vehicles) {
      seen.add(v);
      let m = this.cars.get(v);
      if (!m) {
        const b = new Batch();
        b.add(new THREE.BoxGeometry(1.7, 0.45, 0.82).translate(0, 0.42, 0), col(v.color, 0.05, 1));
        b.add(new THREE.BoxGeometry(0.95, 0.38, 0.74).translate(-0.05, 0.83, 0), col('#2a3a44'));
        for (const [ox, oz] of [[-0.55, -0.42], [0.55, -0.42], [-0.55, 0.42], [0.55, 0.42]]) b.add(new THREE.CylinderGeometry(0.2, 0.2, 0.14, 10).rotateX(Math.PI / 2).translate(ox, 0.2, oz), col('#1a1a1a'));
        b.add(new THREE.BoxGeometry(0.04, 0.1, 0.18).translate(0.86, 0.48, 0.28), col('#fff2b0'));
        b.add(new THREE.BoxGeometry(0.04, 0.1, 0.18).translate(0.86, 0.48, -0.28), col('#fff2b0'));
        b.add(new THREE.BoxGeometry(0.04, 0.1, 0.16).translate(-0.86, 0.5, 0.3), col('#b01010'));
        b.add(new THREE.BoxGeometry(0.04, 0.1, 0.16).translate(-0.86, 0.5, -0.3), col('#b01010'));
        const mesh = b.mesh(this.mat.prop)!;
        mesh.castShadow = true;
        m = new THREE.Group();
        m.add(mesh);
        this.cars.set(v, m);
        this.scene.add(m);
      }
      const bounce = v === g.driving ? Math.sin(this.time * 30) * 0.008 * Math.min(1, Math.abs(v.speed)) : 0;
      m.position.set(v.x, bounce, v.y);
      m.rotation.set(0, -v.a, v === g.driving ? -v.speed * 0.004 : 0);
    }
    for (const [v, m] of this.cars) if (!seen.has(v)) { this.scene.remove(m); this.cars.delete(v); }
  }

  private updateRescue() {
    const g = this.game, st = g.story, t = this.time;
    // Jurek's old fishing boat, pulled up on the sand
    if (!this.fishBoat) {
      const b = new Batch();
      b.add(new THREE.CylinderGeometry(0.55, 0.3, 2.6, 8, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(Math.PI).scale(1, 0.9, 1).translate(0, 0.45, 0), col('#2a5a8a'));
      b.box(-1.3, 0.42, -0.56, 1.3, 0.5, 0.56, '#e8e4d8');
      b.box(-0.3, 0.45, -0.5, 0.1, 0.55, 0.5, '#7a5a3a');
      b.box(-1.45, 0.3, -0.12, -1.25, 0.75, 0.12, '#3a3a3e');
      b.box(0.4, 0.45, -0.04, 0.48, 1.9, 0.04, '#7a5a3a');
      b.add(new THREE.BoxGeometry(0.02, 1.2, 0.9).translate(0.7, 1.25, 0).rotateY(0.2), col('#c8c0a8'));
      this.fishBoat = b.mesh(this.mat.prop)!;
      this.fishBoat.matrixAutoUpdate = true;
      this.fishBoat.castShadow = true;
      this.scene.add(this.fishBoat);
    }
    const r0 = st.rescue;
    this.fishBoat.position.set(g.boat.x, 0, g.boat.y);
    this.fishBoat.rotation.set(0, -Math.atan2(r0.sea.y, r0.sea.x) + 0.3, 0.12);
    const r = st.rescue;
    const around = g.day === st.rescueDay && g.hour >= 5 && g.hour < 10.3 && !g.won;
    this.ship.visible = around;
    if (around) {
      const a = Math.atan2(r.sea.y, r.sea.x);
      this.ship.position.set(r.x + r.sea.x * 14, Math.sin(t * 0.7) * 0.05, r.y + r.sea.y * 14);
      this.ship.rotation.set(Math.sin(t * 0.5) * 0.015, -a + Math.PI / 2, 0);
    }
    this.dinghy.visible = st.shipActive && g.hour >= 6;
    if (this.dinghy.visible) {
      this.dinghy.position.set(r.x + r.sea.x * 0.9, 0, r.y + r.sea.y * 0.9);
      this.dinghy.rotation.y = -Math.atan2(r.sea.y, r.sea.x);
    }
    const f = st.flyover;
    if (f) {
      const k = f.t / f.dur;
      this.heli.visible = true;
      this.heli.position.set(f.x0 + (f.x1 - f.x0) * k, 9, f.y0 + (f.y1 - f.y0) * k);
      this.heli.rotation.set(0, -Math.atan2(f.y1 - f.y0, f.x1 - f.x0), -0.15);
    } else if (st.heliActive) {
      const land = Math.min(1, Math.max(0, (g.hour - 11.5) / 0.5));
      this.heli.visible = true;
      this.heli.position.set(st.heli.x, (1 - land) * 14, st.heli.y);
      this.heli.rotation.set(0, 0.6, 0);
    } else this.heli.visible = false;
    if (this.heli.visible) this.rotor.rotation.y = t * 30;
  }

  /** something outdoors changed (a tree felled, a crate dropped): build that piece of land again */
  private rebuildChunkAt(x: number, y: number) {
    const cx = Math.floor(x / CH), cy = Math.floor(y / CH), key = cy * 1000 + cx;
    const ch = this.chunks.get(key);
    if (!ch) return;
    this.scene.remove(ch.group);
    ch.group.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); });
    for (const id of ch.buildings) {
      const b = this.bm.get(id);
      if (b) { b.label?.material.dispose(); this.bm.delete(id); }
    }
    this.chunks.delete(key);
    this.buildChunk(cx, cy);
  }

  private loadChunks() {
    const w = this.game.world;
    const R = currentLevel() === 'niedrig' ? 2 : currentLevel() === 'mittel' ? 2 : 3;
    const pcx = Math.floor(this.camX / CH), pcy = Math.floor(this.camY / CH);
    // build the nearest missing chunk (one per frame keeps it smooth)
    let best: [number, number] | null = null, bd = Infinity;
    for (let cy = pcy - R; cy <= pcy + R; cy++)
      for (let cx = pcx - R; cx <= pcx + R; cx++) {
        if (cx < 0 || cy < 0 || cx * CH >= w.W || cy * CH >= w.H) continue;
        if (this.chunks.has(cy * 1000 + cx)) continue;
        const d = Math.hypot(cx - pcx, cy - pcy);
        if (d < bd) { bd = d; best = [cx, cy]; }
      }
    const budget = this.chunks.size < 4 ? 4 : 1;
    if (best) for (let n = 0; n < budget && best; n++) {
      this.buildChunk(best[0], best[1]);
      best = null;
      for (let cy = pcy - 1; cy <= pcy + 1 && !best; cy++)
        for (let cx = pcx - 1; cx <= pcx + 1 && !best; cx++)
          if (cx >= 0 && cy >= 0 && cx * CH < w.W && cy * CH < w.H && !this.chunks.has(cy * 1000 + cx)) best = [cx, cy];
    }
    // drop chunks that are far away
    for (const [key, ch] of this.chunks) {
      const cx = key % 1000, cy = Math.floor(key / 1000);
      if (Math.abs(cx - pcx) > R + 1 || Math.abs(cy - pcy) > R + 1) {
        this.scene.remove(ch.group);
        ch.group.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); });
        for (const id of ch.buildings) {
          const b = this.bm.get(id);
          if (b) { b.label?.material.dispose(); (b.label?.material as THREE.SpriteMaterial | undefined)?.map?.dispose(); this.bm.delete(id); }
        }
        this.chunks.delete(key);
      }
    }
  }

  private buildChunk(cx: number, cy: number) {
    const w = this.game.world;
    const group = new THREE.Group();
    const ground = this.groundMesh(cx, cy);
    if (ground) group.add(ground);
    const water = this.waterMesh(cx, cy);
    if (water) group.add(water);
    const props = new Batch();
    const blobs = new Batch();
    const fires: Fire[] = [];
    const corpses: Chunk['corpses'] = [];
    for (let y = cy * CH; y < Math.min(w.H, cy * CH + CH); y++)
      for (let x = cx * CH; x < Math.min(w.W, cx * CH + CH); x++) {
        const i = w.idx(x, y);
        const o = w.obj[i];
        if (o === O.NONE || w.bid[i] >= 0) continue;
        if (o === O.CORPSE) { corpses.push({ x: x + 0.5, y: y + 0.5, a: hash2(x, y, 9) * 6.28, look: Math.floor(hash2(x, y, 10) * 1e6) }); continue; }
        this.propAt(props, blobs, w, x, y, o, fires);
      }
    const pm = props.mesh(this.mat.prop);
    if (pm) { pm.castShadow = true; pm.receiveShadow = true; group.add(pm); }
    const bl = blobs.mesh(this.mat.shadow);
    if (bl) { bl.renderOrder = 1; group.add(bl); }
    // buildings whose middle lies in this chunk
    const ids: number[] = [];
    for (const b of w.buildings) {
      const mx = Math.floor(b.x + b.w / 2), my = Math.floor(b.y + b.h / 2);
      if (Math.floor(mx / CH) !== cx || Math.floor(my / CH) !== cy) continue;
      const bm = this.buildBuilding(b);
      group.add(bm.group);
      if (b.ruined && hash2(b.x, b.y, 77) < 0.6) fires.push({ x: b.x + b.w / 2, y: b.y + b.h / 2, flame: false });
      this.bm.set(b.id, bm);
      ids.push(b.id);
    }
    this.scene.add(group);
    this.chunks.set(cy * 1000 + cx, { group, buildings: ids, fires, corpses });
  }

  /** flat ground with smooth colour blending, a little lower under the water */
  private groundMesh(cx: number, cy: number) {
    const w = this.game.world;
    const pos: number[] = [], colr: number[] = [], uv: number[] = [], idx: number[] = [];
    const c = new THREE.Color();
    const natural = (x: number, y: number) => groundColor(w, this.depth, x, y) !== null;
    const water = (x: number, y: number) => { const t = w.t(x, y); return t === T.DEEP || t === T.SHALLOW; };
    for (let y = cy * CH; y < Math.min(w.H, cy * CH + CH); y++)
      for (let x = cx * CH; x < Math.min(w.W, cx * CH + CH); x++) {
        const nat = natural(x, y);
        const base = pos.length / 3;
        const jit = 1 + (hash2(x, y, 3) - 0.5) * 0.08;
        for (const [vx, vy] of [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]]) {
          // blend the colours of the tiles around this corner (only between tiles of the same kind)
          let r = 0, g = 0, b = 0, n = 0, wet = 0;
          for (const [tx, ty] of [[vx - 1, vy - 1], [vx, vy - 1], [vx - 1, vy], [vx, vy]]) {
            if (water(tx, ty)) wet++;
            if (natural(tx, ty) !== nat) continue;
            c.set(anyGroundColor(w, this.depth, tx, ty));
            r += c.r; g += c.g; b += c.b; n++;
          }
          if (!n) c.set(anyGroundColor(w, this.depth, x, y)); else c.setRGB(r / n, g / n, b / n);
          c.multiplyScalar(jit);
          // the land looks sick: washed out, with dead brown patches
          const grey = (c.r + c.g + c.b) / 3;
          c.lerp(new THREE.Color(grey, grey, grey), 0.2);
          if (nat && hash2(vx >> 1, vy >> 1, 12) < 0.12) c.lerp(new THREE.Color(0.32, 0.25, 0.14), 0.35);
          const h = wet === 4 ? -0.45 : wet > 0 ? -0.12 : 0;
          if (wet) c.multiplyScalar(0.75);
          pos.push(vx, h, vy);
          colr.push(c.r, c.g, c.b);
          uv.push(vx * 0.5, vy * 0.5);
        }
        idx.push(base, base + 3, base + 1, base + 1, base + 3, base + 2);
      }
    if (!pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, this.mat.ground);
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    return m;
  }

  private waterMesh(cx: number, cy: number) {
    const w = this.game.world;
    const pos: number[] = [], colr: number[] = [], uv: number[] = [], idx: number[] = [];
    const c = new THREE.Color();
    for (let y = cy * CH; y < Math.min(w.H, cy * CH + CH); y++)
      for (let x = cx * CH; x < Math.min(w.W, cx * CH + CH); x++) {
        const isWater = (xx: number, yy: number) => { const t = w.t(xx, yy); return t === T.DEEP || t === T.SHALLOW; };
        // water also reaches over the sloping edge of the shore, so the coastline follows the ground
        let shore: [number, number] | null = null;
        if (!isWater(x, y)) {
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) if (isWater(x + dx, y + dy)) { shore = [x + dx, y + dy]; break; }
          if (!shore) continue;
        }
        const base = pos.length / 3;
        c.set(groundColor(w, this.depth, shore ? shore[0] : x, shore ? shore[1] : y) ?? '#1d5272');
        for (const [vx, vy] of [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]]) {
          pos.push(vx, -0.06, vy);
          colr.push(c.r, c.g, c.b);
          uv.push(vx * 0.25, vy * 0.25);
        }
        idx.push(base, base + 3, base + 1, base + 1, base + 3, base + 2);
      }
    if (!pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, this.mat.water);
    m.renderOrder = 2;
    m.receiveShadow = true;
    return m;
  }

  /** trees, rocks, plants, fences, wrecks and the like, added to the chunk's single mesh */
  private propAt(b: Batch, blobs: Batch, w: World, x: number, y: number, o: number, fires: Fire[]) {
    const i = w.idx(x, y);
    const bio = w.biome[i];
    const h = hash2(x, y, w.seed + 5);
    const cx = x + 0.5, cz = y + 0.5;
    const blob = (r: number, ox = 0, oz = 0) => {
      const g = new THREE.PlaneGeometry(r * 2, r * 2).rotateX(-Math.PI / 2).translate(cx + ox, 0.02, cz + oz);
      blobs.add(g, '#ffffff');
    };
    const cyl = (r0: number, r1: number, hgt: number, y0: number, color: string, ox = 0, oz = 0, seg = 6) =>
      b.add(new THREE.CylinderGeometry(r1, r0, hgt, seg).translate(cx + ox, y0 + hgt / 2, cz + oz), col(color, 0.1, x * 7 + y));
    const cone = (r: number, hgt: number, y0: number, color: string, seg = 7) =>
      b.add(new THREE.ConeGeometry(r, hgt, seg).rotateY(h * 3).translate(cx, y0 + hgt / 2, cz), col(color, 0.12, x + y * 3));
    const ball = (r: number, ox: number, y0: number, oz: number, color: string, sy = 1) =>
      b.add(new THREE.IcosahedronGeometry(r, 0).scale(1, sy, 1).rotateY(h * 5).translate(cx + ox, y0, cz + oz), col(color, 0.15, x * 3 + y + ox));
    switch (o) {
      case O.TREE: {
        const tall = 0.85 + h * 0.35;
        const h3 = hash2(x, y, w.seed + 11);
        let kind: string;
        if (w.terrain[i] === T.SWAMP || (bio === B.MOOR && h3 < 0.6)) kind = 'tot';
        else if (bio === B.TAIGA) kind = h3 < 0.85 ? 'fichte' : 'birke';
        else if (bio === B.BIRKENWALD) kind = h3 < 0.75 ? 'birke' : 'eiche';
        else if (bio === B.FELSEN) kind = 'kiefer';
        else if (bio === B.STEPPE) kind = h3 < 0.5 ? 'pappel' : 'eiche';
        else if (bio === B.HEIDE) kind = h3 < 0.5 ? 'kiefer' : 'birke';
        else kind = h3 < 0.4 ? 'fichte' : 'eiche';
        blob(0.9 * tall);
        if (kind === 'fichte' || kind === 'kiefer') {
          const spruce = kind === 'fichte';
          cyl(0.1, 0.07, (spruce ? 0.9 : 1.6) * tall, 0, spruce ? '#4a3420' : '#7a4a2a');
          const layers = spruce ? 4 : 2;
          for (let k = 0; k < layers; k++) {
            const r = (spruce ? 0.95 : 0.85) * tall * (1 - k / (layers + 1));
            cone(r, 1.1 * tall, (spruce ? 0.6 : 1.4) * tall + k * 0.6 * tall, spruce ? '#2c5530' : '#3a6232');
          }
          if (bio === B.TAIGA) cone(0.3 * tall, 0.5 * tall, (0.6 + layers * 0.6) * tall + 0.2, '#e8eef2');
        } else if (kind === 'birke') {
          cyl(0.07, 0.05, 2.2 * tall, 0, '#e8e4da');
          for (let k = 0; k < 4; k++) b.box(cx - 0.072, 0.3 + k * 0.45, cz - 0.02, cx + 0.072, 0.36 + k * 0.45, cz + 0.02, '#2a2a2a');
          ball(0.6 * tall, 0, 2.3 * tall, 0, '#7fae4a');
          ball(0.45 * tall, 0.3, 2.0 * tall, -0.2, '#6d9a40');
          ball(0.4 * tall, -0.25, 2.7 * tall, 0.15, '#8cbc55');
        } else if (kind === 'pappel') {
          cyl(0.1, 0.07, 0.9 * tall, 0, '#6a5038');
          ball(0.5 * tall, 0, 2.6 * tall, 0, '#4f7a35', 3.2);
        } else if (kind === 'tot') {
          cyl(0.11, 0.06, 2.4 * tall, 0, '#5a5248');
          b.add(new THREE.BoxGeometry(0.06, 0.9, 0.06).rotateZ(0.7).translate(cx - 0.3, 1.8 * tall, cz), col('#5a5248'));
          b.add(new THREE.BoxGeometry(0.05, 0.8, 0.05).rotateX(-0.8).translate(cx, 2.0 * tall, cz + 0.3), col('#5a5248'));
        } else {
          cyl(0.14, 0.1, 1.4 * tall, 0, '#5a3d22');
          ball(0.75 * tall, 0, 1.9 * tall, 0, '#3f7a35');
          ball(0.55 * tall, 0.4, 1.7 * tall, 0.2, '#356b2c');
          ball(0.55 * tall, -0.35, 1.75 * tall, -0.25, '#356b2c');
          ball(0.5 * tall, 0.05, 2.45 * tall, 0.1, '#4f8d40');
        }
        break;
      }
      case O.BUSH:
        blob(0.55);
        ball(0.35, -0.1, 0.25, 0, '#3e7032');
        ball(0.3, 0.15, 0.3, 0.1, '#4a8040');
        if (h < 0.3) b.box(cx, 0.45, cz + 0.2, cx + 0.07, 0.52, cz + 0.27, '#c0353d');
        break;
      case O.ROCK: {
        blob(0.6);
        const g = new THREE.DodecahedronGeometry(0.42 + h * 0.2, 0).scale(1.2, 0.7, 1).rotateY(h * 6).translate(cx, 0.2, cz);
        b.add(g, col(bio === B.TAIGA ? '#8a8a88' : '#8f8a80', 0.15, x + y));
        if (bio === B.TAIGA) b.add(new THREE.DodecahedronGeometry(0.3, 0).scale(1.1, 0.35, 0.9).translate(cx, 0.45, cz), col('#eef2f5'));
        break;
      }
      case O.REEDS:
        for (let k = 0; k < 6; k++) {
          const ox = (hash2(x * 5 + k, y, 1) - 0.5) * 0.8, oz = (hash2(x, y * 5 + k, 2) - 0.5) * 0.8, hgt = 0.7 + hash2(x + k, y, 3) * 0.5;
          b.box(cx + ox - 0.02, 0, cz + oz - 0.02, cx + ox + 0.02, hgt, cz + oz + 0.02, '#6f8040');
          if (k % 2 === 0) b.box(cx + ox - 0.04, hgt, cz + oz - 0.04, cx + ox + 0.04, hgt + 0.16, cz + oz + 0.04, '#5a3a22');
        }
        break;
      case O.FLOWERS:
        for (let k = 0; k < 4; k++) {
          const ox = (hash2(x * 5 + k, y, 1) - 0.5) * 0.8, oz = (hash2(x, y * 5 + k, 2) - 0.5) * 0.8;
          if (bio === B.STEPPE) {
            b.box(cx + ox - 0.025, 0, cz + oz - 0.025, cx + ox + 0.025, 1.0, cz + oz + 0.025, '#4f7a2a');
            b.add(new THREE.CylinderGeometry(0.17, 0.17, 0.04, 8).rotateX(Math.PI / 2).rotateY(Math.PI / 4).translate(cx + ox, 1.05, cz + oz), col('#f2c230'));
            b.add(new THREE.CylinderGeometry(0.08, 0.08, 0.06, 6).rotateX(Math.PI / 2).rotateY(Math.PI / 4).translate(cx + ox + 0.02, 1.05, cz + oz + 0.02), col('#5a3a1a'));
          } else if (bio === B.HEIDE) {
            ball(0.16, ox, 0.1, oz, k % 2 ? '#9a5aa8' : '#b67ac2', 0.6);
          } else {
            b.box(cx + ox - 0.05, 0.12, cz + oz - 0.05, cx + ox + 0.05, 0.2, cz + oz + 0.05, ['#f2e36b', '#e98bb3', '#ffffff', '#8ab4f0'][k]);
          }
        }
        break;
      case O.LOG: {
        const along = h < 0.5;
        const g = new THREE.CylinderGeometry(0.18, 0.18, 0.95, 7).rotateZ(Math.PI / 2);
        if (!along) g.rotateY(Math.PI / 2);
        b.add(g.translate(cx, 0.18, cz), col(w.terrain[i] === T.SAND ? '#a89a80' : '#6a4a2a'));
        break;
      }
      case O.FENCE: {
        const f = (xx: number, yy: number) => w.o(xx, yy) === O.FENCE;
        b.box(cx - 0.05, 0, cz - 0.05, cx + 0.05, 0.75, cz + 0.05, '#6a4e2c');
        if (f(x + 1, y)) { b.box(cx, 0.25, cz - 0.03, cx + 1, 0.33, cz + 0.03, '#8a6a43'); b.box(cx, 0.52, cz - 0.03, cx + 1, 0.6, cz + 0.03, '#8a6a43'); }
        if (f(x, y + 1)) { b.box(cx - 0.03, 0.25, cz, cx + 0.03, 0.33, cz + 1, '#8a6a43'); b.box(cx - 0.03, 0.52, cz, cx + 0.03, 0.6, cz + 1, '#8a6a43'); }
        break;
      }
      case O.CAR: {
        const burning = hash2(x, y, w.seed + 99) < 0.22;
        const colors = ['#8a2d24', '#3d5a80', '#c9c1a8', '#4a6b3a', '#6b6b6b', '#d1a13a'];
        const c = burning ? '#3a3330' : colors[Math.floor(h * colors.length)];
        const along = w.t(x - 1, y) === w.t(x, y) && w.t(x + 1, y) === w.t(x, y);
        const rot = (along ? 0 : Math.PI / 2) + (h - 0.5) * 0.4;
        blob(1.1);
        // some lie on their roof
        const flipped = hash2(x, y, w.seed + 7) < 0.22;
        const body = new THREE.BoxGeometry(1.7, 0.45, 0.82).translate(0, flipped ? 0.6 : 0.42, 0);
        const cabin = new THREE.BoxGeometry(0.95, 0.38, 0.74).translate(-0.05, flipped ? 0.19 : 0.83, 0);
        for (const [g, cc] of [[body, c], [cabin, burning ? '#222' : '#2a3a44']] as const) b.add(g.rotateY(rot).translate(cx, 0, cz), col(cc as string, 0.1, x));
        for (const [ox, oz] of [[-0.55, -0.42], [0.55, -0.42], [-0.55, 0.42], [0.55, 0.42]]) {
          const wg = new THREE.CylinderGeometry(0.2, 0.2, 0.14, 8).rotateX(Math.PI / 2).translate(ox, flipped ? 0.95 : 0.2, oz).rotateY(rot).translate(cx, 0, cz);
          b.add(wg, col('#1a1a1a'));
        }
        // rust and broken glass
        b.add(new THREE.BoxGeometry(0.4, 0.02, 0.3).translate(0.3, flipped ? 0.83 : 0.655, 0.2).rotateY(rot).translate(cx, 0, cz), col('#6a3a1a'));
        if (burning) fires.push({ x: cx, y: cz, flame: true });
        break;
      }
      case O.PUMP: {
        // an old fuel pump with a little roof
        blob(0.6);
        b.box(cx - 0.22, 0, cz - 0.16, cx + 0.22, 1.25, cz + 0.16, col('#c0392b', 0.05, x));
        b.box(cx - 0.16, 0.8, cz + 0.16, cx + 0.16, 1.1, cz + 0.18, '#e8f0e0');
        b.box(cx - 0.24, 1.25, cz - 0.18, cx + 0.24, 1.33, cz + 0.18, '#f0f0ec');
        b.box(cx + 0.22, 0.45, cz - 0.04, cx + 0.28, 0.85, cz + 0.04, '#1a1a1a');
        b.box(cx - 0.3, 0, cz - 0.3, cx + 0.3, 0.06, cz + 0.3, '#9a9a96');
        break;
      }
      case O.TENT: {
        // an olive army tent, or a white one with a red cross at the field hospital
        blob(1.4);
        const med = w.pois.some((q) => q.kind === 'lazarett' && Math.hypot(q.x - cx, q.y - cz) < 7);
        b.add(new THREE.CylinderGeometry(0.95, 0.95, 1.9, 3, 1).rotateZ(Math.PI / 2).rotateX(Math.PI / 2).rotateY(Math.PI / 2).scale(1, 0.85, 1).translate(cx, 0.48, cz), col(med ? '#d8d4c8' : '#5a6440', 0.05, x));
        if (med) {
          // a red cross on the flap
          b.box(cx - 0.12, 0.25, cz + 0.93, cx + 0.12, 0.33, cz + 0.95, '#c0201a');
          b.box(cx - 0.04, 0.17, cz + 0.93, cx + 0.04, 0.41, cz + 0.95, '#c0201a');
        }
        b.box(cx - 0.05, 0, cz - 0.98, cx + 0.05, 1.3, cz - 0.9, '#3a3a2a');
        b.box(cx - 0.3, 0.02, cz + 0.88, cx + 0.3, 0.75, cz + 0.92, '#2a2e1e');
        break;
      }
      case O.HELIWRECK: {
        // an army helicopter on its side, tail broken off, burning
        blob(2.6);
        const rot = h * Math.PI * 2;
        const put = (g: THREE.BufferGeometry, c: string) => b.add(g.rotateX(0.5).rotateY(rot).translate(cx, 0, cz), col(c, 0.05, x));
        put(new THREE.SphereGeometry(0.8, 10, 8).scale(1.6, 0.85, 0.9).translate(0, 0.72, 0), '#4a5236');
        put(new THREE.BoxGeometry(0.9, 0.5, 0.95).translate(0.95, 0.75, 0), '#2a3a4a');
        put(new THREE.BoxGeometry(1.8, 0.22, 0.22).translate(-1.9, 0.85, 0), '#454c32');
        put(new THREE.BoxGeometry(0.1, 0.7, 0.4).translate(-2.7, 1.05, 0), '#454c32');
        put(new THREE.BoxGeometry(3.6, 0.05, 0.18).rotateY(0.7).translate(0, 1.42, 0), '#2a2a2a');
        for (const z of [-0.6, 0.6]) put(new THREE.BoxGeometry(1.8, 0.06, 0.08).translate(0.1, 0.06, z), '#2a2a2a');
        // a rotor blade lying in the grass
        b.add(new THREE.BoxGeometry(2.4, 0.04, 0.2).rotateY(rot + 1.2).translate(cx + Math.cos(rot + 2) * 2.4, 0.03, cz + Math.sin(rot + 2) * 2.4), col('#2a2a2a'));
        b.add(new THREE.CylinderGeometry(1.4, 1.6, 0.04, 12).translate(cx, 0.02, cz), col('#1a1612'));
        fires.push({ x: cx, y: cz, flame: true });
        break;
      }
      case O.HOCHSITZ: {
        // a wooden hunting stand on four legs, a ladder and a box for the hunter
        blob(1.0);
        for (const [dx, dz] of [[-0.4, -0.4], [0.4, -0.4], [-0.4, 0.4], [0.4, 0.4]]) b.box(cx + dx - 0.05, 0, cz + dz - 0.05, cx + dx + 0.05, 2.3, cz + dz + 0.05, col('#6a4a2a', 0.08, x));
        b.box(cx - 0.5, 2.2, cz - 0.5, cx + 0.5, 2.28, cz + 0.5, '#7a5a34');
        b.box(cx - 0.5, 2.28, cz - 0.5, cx + 0.5, 2.75, cz - 0.44, '#6a4a2a');
        b.box(cx - 0.5, 2.28, cz + 0.44, cx + 0.5, 2.75, cz + 0.5, '#6a4a2a');
        b.box(cx - 0.5, 2.28, cz - 0.5, cx - 0.44, 2.75, cz + 0.5, '#6a4a2a');
        b.box(cx - 0.58, 3.1, cz - 0.58, cx + 0.58, 3.18, cz + 0.58, '#4a3a2a');
        for (const dz of [-0.45, 0.45]) b.box(cx - 0.45, 2.75, cz + dz - 0.03, cx - 0.4, 3.1, cz + dz + 0.03, '#6a4a2a');
        for (const dz of [-0.2, 0.2]) b.add(new THREE.BoxGeometry(0.05, 2.6, 0.05).rotateZ(-0.3).translate(cx + 0.82, 1.15, cz + dz), col('#7a5a34'));
        for (let k = 0; k < 6; k++) b.box(cx + 0.5 + k * 0.1, 0.25 + k * 0.38, cz - 0.2, cx + 0.56 + k * 0.1, 0.29 + k * 0.38, cz + 0.2, '#8a6a40');
        break;
      }
      case O.MILCRATE: {
        b.box(cx - 0.42, 0, cz - 0.28, cx + 0.42, 0.46, cz + 0.28, col('#4a5434', 0.05, x));
        b.box(cx - 0.44, 0.38, cz - 0.3, cx + 0.44, 0.46, cz + 0.3, '#3a4228');
        b.box(cx - 0.2, 0.15, cz + 0.28, cx + 0.2, 0.3, cz + 0.3, '#e8e4d8');
        break;
      }
      case O.SANDBAG: {
        blob(0.6);
        for (let row = 0; row < 3; row++) for (let k = 0; k < 3 - (row === 2 ? 1 : 0); k++) {
          const g2 = new THREE.SphereGeometry(0.2, 6, 4).scale(1.5, 0.55, 0.9).translate(cx - 0.33 + k * 0.33 + (row % 2) * 0.16, 0.11 + row * 0.2, cz);
          b.add(g2, col('#7a7450', 0.15, row * 3 + k));
        }
        break;
      }
      case O.CRATE: {
        // a supply crate under a spent parachute, red smoke curling up
        blob(1.2);
        b.box(cx - 0.4, 0, cz - 0.4, cx + 0.4, 0.62, cz + 0.4, col('#5a6a3a', 0.05, x));
        b.box(cx - 0.42, 0.12, cz - 0.42, cx + 0.42, 0.18, cz + 0.42, '#2a2a2a');
        b.box(cx - 0.42, 0.46, cz - 0.42, cx + 0.42, 0.52, cz + 0.42, '#2a2a2a');
        b.box(cx - 0.12, 0.3, cz + 0.41, cx + 0.12, 0.4, cz + 0.43, '#e8e4d8');
        b.add(new THREE.CylinderGeometry(1.3, 1.5, 0.04, 10).translate(cx + 1.1, 0.02, cz + 0.6), col('#e86a20'));
        b.add(new THREE.CylinderGeometry(0.7, 0.9, 0.05, 10).translate(cx + 1.0, 0.03, cz + 0.5), col('#f4f0e8'));
        fires.push({ x: cx, y: cz, flame: false });
        break;
      }
      case O.SLEIGH: {
        // Santa's sleigh, nose-down in the grass, presents everywhere, smoke rising
        blob(2.2);
        const rot = h * Math.PI * 2;
        const put = (g: THREE.BufferGeometry, c: string) => b.add(g.rotateZ(-0.16).rotateX(0.1).rotateY(rot).translate(cx, 0, cz), col(c, 0.05, x));
        put(new THREE.BoxGeometry(1.6, 0.5, 0.92).translate(0, 0.55, 0), '#b01818');
        put(new THREE.BoxGeometry(0.28, 0.75, 0.92).translate(0.86, 0.72, 0), '#b01818');
        put(new THREE.BoxGeometry(0.3, 1.0, 0.92).translate(-0.78, 0.86, 0), '#9a1414');
        put(new THREE.BoxGeometry(1.7, 0.07, 0.96).translate(0, 0.82, 0), '#d8b040');
        put(new THREE.BoxGeometry(0.32, 0.07, 0.96).translate(-0.78, 1.38, 0), '#d8b040');
        put(new THREE.BoxGeometry(0.55, 0.14, 0.8).translate(-0.42, 0.86, 0), '#5a0c0c');
        for (const z of [-0.4, 0.4]) {
          put(new THREE.BoxGeometry(2.1, 0.06, 0.07).translate(0.05, 0.08, z), '#d8b040');
          put(new THREE.TorusGeometry(0.22, 0.035, 5, 8, Math.PI).rotateZ(-Math.PI / 2).translate(1.1, 0.3, z), '#d8b040');
          for (const sx of [-0.6, 0, 0.6]) put(new THREE.BoxGeometry(0.05, 0.3, 0.05).translate(sx, 0.22, z), '#a8882a');
        }
        put(new THREE.SphereGeometry(0.38, 8, 6).scale(1, 0.8, 1).translate(0.15, 1.0, 0), '#6a4a2a');
        const gifts = ['#c0392b', '#2e8a3a', '#2a5aa8', '#e0b020', '#8a2aa0', '#e8e4dc'];
        for (let k = 0; k < 7; k++) {
          const a = hash2(x, k, 70) * Math.PI * 2, d = 0.9 + hash2(k, y, 71) * 1.1, sz = 0.18 + hash2(x + k, y, 72) * 0.16;
          const gx = cx + Math.cos(a) * d, gz = cz + Math.sin(a) * d;
          const c = gifts[k % gifts.length];
          b.add(new THREE.BoxGeometry(sz * 1.2, sz, sz).rotateY(a).translate(gx, sz / 2, gz), col(c));
          b.add(new THREE.BoxGeometry(sz * 1.24, sz * 1.02, sz * 0.2).rotateY(a).translate(gx, sz / 2, gz), col(k % 2 ? '#f0d040' : '#f4f0e8'));
        }
        for (let k = 0; k < 3; k++) put(new THREE.BoxGeometry(0.26, 0.22, 0.26).translate(-0.3 + k * 0.28, 0.92, (k - 1) * 0.22), gifts[k + 2]);
        // a snapped-off runner lying in the grass
        b.add(new THREE.BoxGeometry(0.9, 0.06, 0.07).rotateY(rot + 0.9).translate(cx + Math.cos(rot) * 1.6, 0.04, cz + Math.sin(rot) * 1.6), col('#d8b040'));
        fires.push({ x: cx - Math.cos(rot) * 0.5, y: cz - Math.sin(rot) * 0.5, flame: true });
        break;
      }
      case O.DEBRIS: {
        const kind = Math.floor(hash2(x, y, 31) * 7);
        const ox = (hash2(x, y, 32) - 0.5) * 0.5, oz = (hash2(x, y, 33) - 0.5) * 0.5;
        if (kind === 0) ball(0.28, ox, 0.18, oz, '#1c1c1c', 0.7); // rubbish bag
        else if (kind === 1) { b.box(cx + ox - 0.22, 0, cz + oz - 0.18, cx + ox + 0.22, 0.32, cz + oz + 0.18, col('#a8865a', 0.1, x), h * 3, cx + ox, cz + oz); }
        else if (kind === 2) b.add(new THREE.TorusGeometry(0.24, 0.09, 6, 10).rotateX(Math.PI / 2).translate(cx + ox, 0.09, cz + oz), col('#1a1a1a'));
        else if (kind === 3) for (let k = 0; k < 4; k++) b.box(cx + ox + k * 0.12 - 0.2, 0.005, cz + oz + (k % 2) * 0.15 - 0.1, cx + ox + k * 0.12, 0.012, cz + oz + (k % 2) * 0.15 + 0.08, '#dcd8cc');
        else if (kind === 4) { b.box(cx + ox - 0.28, 0, cz + oz - 0.1, cx + ox + 0.28, 0.4, cz + oz + 0.1, col(['#6a3a2a', '#2a3a5a', '#3a3a3a'][x % 3]), h * 4, cx + ox, cz + oz); }
        else if (kind === 5) {
          // a broken chair
          b.box(cx - 0.2, 0.3, cz - 0.2, cx + 0.2, 0.35, cz + 0.2, '#6a4a2a');
          b.box(cx - 0.2, 0, cz - 0.2, cx - 0.15, 0.3, cz - 0.15, '#6a4a2a');
          b.box(cx + 0.15, 0, cz + 0.15, cx + 0.2, 0.3, cz + 0.2, '#6a4a2a');
        } else for (let k = 0; k < 6; k++) b.box(cx + ox + (hash2(x, k, 1) - 0.5) * 0.6, 0, cz + oz + (hash2(k, y, 2) - 0.5) * 0.6, cx + ox + (hash2(x, k, 1) - 0.5) * 0.6 + 0.2, 0.08 + k * 0.01, cz + oz + (hash2(k, y, 2) - 0.5) * 0.6 + 0.1, k % 2 ? '#8a4a3a' : '#7a7670'); // rubble
        break;
      }
      case O.BARREL: {
        blob(0.45);
        const burningB = hash2(x, y, w.seed + 55) < 0.3;
        b.add(new THREE.CylinderGeometry(0.28, 0.28, 0.9, 10).translate(cx, 0.45, cz), col(burningB ? '#3a2a22' : ['#7a4a2a', '#2f4a6a', '#6a6a2a'][Math.floor(h * 3)], 0.12, x));
        for (const yy of [0.2, 0.7]) b.add(new THREE.CylinderGeometry(0.295, 0.295, 0.04, 10).translate(cx, yy, cz), col('#3a2a1a'));
        if (burningB) fires.push({ x: cx, y: cz, flame: true });
        break;
      }
      case O.BARRIER: {
        blob(0.6);
        if (hash2(x, y, 61) < 0.5) {
          // sandbags
          for (let row = 0; row < 3; row++) for (let k = 0; k < 3 - (row === 2 ? 1 : 0); k++) {
            const g = new THREE.SphereGeometry(0.2, 6, 4).scale(1.5, 0.55, 0.9).translate(cx - 0.33 + k * 0.33 + (row % 2) * 0.16, 0.11 + row * 0.2, cz);
            b.add(g, col('#b5a47a', 0.15, row * 3 + k));
          }
        } else {
          // police barrier, red and white
          b.box(cx - 0.45, 0, cz - 0.04, cx - 0.4, 0.8, cz + 0.04, '#d0d0d0');
          b.box(cx + 0.4, 0, cz - 0.04, cx + 0.45, 0.8, cz + 0.04, '#d0d0d0');
          for (let k = 0; k < 4; k++) b.box(cx - 0.5 + k * 0.25, 0.55, cz - 0.03, cx - 0.25 + k * 0.25, 0.75, cz + 0.03, k % 2 ? '#e8e8e8' : '#c0201a');
        }
        break;
      }
      case O.WELL:
        blob(0.7);
        b.add(new THREE.CylinderGeometry(0.45, 0.48, 0.5, 10, 1, true).translate(cx, 0.25, cz), col('#8c857a'));
        b.add(new THREE.CylinderGeometry(0.38, 0.38, 0.05, 10).translate(cx, 0.35, cz), col('#1e4a63'));
        b.box(cx - 0.42, 0.5, cz - 0.05, cx - 0.32, 1.4, cz + 0.05, '#5e4527');
        b.box(cx + 0.32, 0.5, cz - 0.05, cx + 0.42, 1.4, cz + 0.05, '#5e4527');
        b.add(new THREE.ConeGeometry(0.75, 0.4, 4).rotateY(Math.PI / 4).translate(cx, 1.6, cz), col('#7a3a2c'));
        break;
      case O.CROSS:
        blob(0.3);
        b.box(cx - 0.06, 0, cz - 0.06, cx + 0.06, 1.7, cz + 0.06, '#5e4527');
        b.box(cx - 0.35, 1.1, cz - 0.05, cx + 0.35, 1.22, cz + 0.05, '#5e4527');
        b.add(new THREE.ConeGeometry(0.22, 0.2, 4).rotateY(Math.PI / 4).translate(cx, 1.8, cz), col('#3f3f3f'));
        break;
    }
  }

  // ------------------------------------------------------------------ buildings

  private wallLike(w: World, x: number, y: number) {
    const o = w.o(x, y);
    if (o === O.WALL || o === O.WINDOW || o === O.WINDOW_BROKEN || o === O.WINDOW_OPEN || o === O.DOOR) return true;
    if (o === O.DOOR_OPEN && w.bid[w.idx(x, y)] >= 0) {
      const b = w.buildings[w.bid[w.idx(x, y)]];
      if (x === b.x || y === b.y || x === b.x + b.w - 1 || y === b.y + b.h - 1) return true;
      const ow = (xx: number, yy: number) => w.o(xx, yy) === O.WALL;
      return (ow(x - 1, y) && ow(x + 1, y)) || (ow(x, y - 1) && ow(x, y + 1));
    }
    return false;
  }

  private buildBuilding(b: Building): BMesh {
    const w = this.game.world;
    const group = new THREE.Group();
    const walls = new Batch();
    const furn = new Batch();
    const t0 = 0.36, t1 = 0.64;
    for (let y = b.y; y < b.y + b.h; y++)
      for (let x = b.x; x < b.x + b.w; x++) {
        const i = w.idx(x, y);
        const o = w.obj[i];
        const L = this.wallLike(w, x - 1, y), R = this.wallLike(w, x + 1, y), U = this.wallLike(w, x, y - 1), D = this.wallLike(w, x, y + 1);
        const white = new THREE.Color(1, 1, 1);
        if (o === O.WALL) {
          walls.box(x + t0, 0, y + t0, x + t1, WALL, y + t1, white);
          if (L) walls.box(x, 0, y + t0, x + t0, WALL, y + t1, white);
          if (R) walls.box(x + t1, 0, y + t0, x + 1, WALL, y + t1, white);
          if (U) walls.box(x + t0, 0, y, x + t1, WALL, y + t0, white);
          if (D) walls.box(x + t0, 0, y + t1, x + t1, WALL, y + 1, white);
        } else if (this.wallLike(w, x, y)) {
          // window or door: the solid parts around the opening stay in the walls
          const horiz = L || R || !(U || D);
          const seg = (a0: number, a1: number, z0: number, z1: number) =>
            horiz ? walls.box(x + a0, z0, y + t0, x + a1, z1, y + t1, white) : walls.box(x + t0, z0, y + a0, x + t1, z1, y + a1, white);
          const isDoor = o === O.DOOR || o === O.DOOR_OPEN;
          if (isDoor) { seg(0, 0.1, 0, WALL); seg(0.9, 1, 0, WALL); seg(0.1, 0.9, 1.55, WALL); }
          else { seg(0, 1, 0, 0.75); seg(0, 0.08, 0.75, 1.5); seg(0.92, 1, 0.75, 1.5); seg(0, 1, 1.5, WALL); }
        } else if (o === O.CONTAINER || o === O.BED || o === O.TABLE) {
          this.furnitureAt(furn, w, x, y, o);
        }
      }
    const wm = walls.mesh(this.wallMat[b.ruined ? 'ruin' : b.style]);
    const wallMeshes: THREE.Mesh[] = [];
    if (wm) { wm.castShadow = true; wm.receiveShadow = true; group.add(wm); wallMeshes.push(wm); }
    if (b.ruined) {
      // charred rubble on the floor
      for (let k = 0; k < b.w * b.h * 0.35; k++) {
        const rx = b.x + 1 + hash2(b.id, k, 3) * (b.w - 2), rz = b.y + 1 + hash2(k, b.id, 4) * (b.h - 2);
        if (w.solid(Math.floor(rx), Math.floor(rz))) continue;
        furn.box(rx - 0.25, 0, rz - 0.1, rx + 0.25, 0.08 + hash2(k, k, 5) * 0.15, rz + 0.1, k % 3 ? '#2a2420' : '#4a3a2a', hash2(k, 1, 6) * 3, rx, rz);
      }
    }
    const fm = furn.mesh(this.mat.prop);
    if (fm) { fm.castShadow = true; fm.receiveShadow = true; group.add(fm); }
    const roof = this.roofFor(b);
    group.add(roof);
    const open = new THREE.Group();
    group.add(open);
    let label: THREE.Sprite | null = null;
    if (b.label) {
      const { tex, aspect } = labelTexture(b.label);
      label = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, fog: false }));
      const rise = Math.min(1.4, Math.min(b.w, b.h) * 0.22 + 0.2);
      label.position.set(b.x + b.w / 2, WALL + rise + (b.kind === 'kirche' ? 4 : 0.7), b.y + b.h / 2);
      label.scale.set(0.38 * aspect, 0.38, 1);
      label.renderOrder = 10;
      group.add(label);
    }
    if (b.graffiti && b.h >= 4) {
      let g = this.graffiti.get(b.graffiti);
      if (!g) { g = graffitiTexture(b.graffiti); this.graffiti.set(b.graffiti, g); }
      const width = Math.min(b.h - 1.4, 0.62 * g.aspect);
      const plane = new THREE.Mesh(
        new THREE.PlaneGeometry(width, width / g.aspect).rotateY(Math.PI / 2),
        new THREE.MeshLambertMaterial({ map: g.tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
      );
      plane.position.set(b.x + b.w - 0.35, 1.15, b.y + b.h / 2 + (hash2(b.x, b.y, 8) - 0.5) * 0.6);
      group.add(plane);
      wallMeshes.push(plane);
    }
    const box = new THREE.Box3(new THREE.Vector3(b.x, 0, b.y), new THREE.Vector3(b.x + b.w, WALL + 1.6, b.y + b.h));
    const bm: BMesh = { group, walls: wallMeshes, roof, furniture: fm, open, box, label, faded: false, cut: false };
    this.buildOpenings(b, bm);
    return bm;
  }

  /** doors, glass and barricade boards: rebuilt whenever one of them changes */
  private buildOpenings(b: Building, bm: BMesh) {
    const w = this.game.world;
    for (const c of [...bm.open.children]) { bm.open.remove(c); (c as THREE.Mesh).geometry.dispose(); }
    const solid = new Batch();
    const glass = new Batch();
    const t0 = 0.36, t1 = 0.64;
    for (let y = b.y; y < b.y + b.h; y++)
      for (let x = b.x; x < b.x + b.w; x++) {
        const i = w.idx(x, y);
        const o = w.obj[i];
        if (!this.wallLike(w, x, y) || o === O.WALL) continue;
        const L = this.wallLike(w, x - 1, y), R = this.wallLike(w, x + 1, y), U = this.wallLike(w, x, y - 1), D = this.wallLike(w, x, y + 1);
        const horiz = L || R || !(U || D);
        const thin = (bt: Batch, a0: number, a1: number, z0: number, z1: number, c: string, c0 = 0.46, c1 = 0.54) =>
          horiz ? bt.box(x + a0, z0, y + c0, x + a1, z1, y + c1, c) : bt.box(x + c0, z0, y + a0, x + c1, z1, y + a1, c);
        if (o === O.DOOR) {
          thin(solid, 0.1, 0.9, 0, 1.55, '#6b4423', 0.44, 0.56);
          thin(solid, 0.75, 0.8, 0.8, 0.88, '#d8b35a', 0.4, 0.6);
        } else if (o === O.DOOR_OPEN && !w.doorBroken(i)) {
          if (horiz) solid.box(x + 0.1, 0, y + 0.56, x + 0.18, 1.55, y + 1.3, '#6b4423');
          else solid.box(x + 0.56, 0, y + 0.1, x + 1.3, 1.55, y + 0.18, '#6b4423');
        } else if (o === O.WINDOW || o === O.WINDOW_OPEN || o === O.WINDOW_BROKEN) {
          thin(solid, -0.02, 1.02, 0.72, 0.78, '#e8e2d4', t0 - 0.08, t1 + 0.12); // sill
          if (o === O.WINDOW) {
            thin(glass, 0.08, 0.92, 0.78, 1.5, '#ffffff');
            thin(solid, 0.47, 0.53, 0.78, 1.5, '#f0ece2', 0.43, 0.57);
            thin(solid, 0.08, 0.92, 1.12, 1.16, '#f0ece2', 0.43, 0.57);
          } else if (o === O.WINDOW_OPEN) thin(glass, 0.08, 0.22, 0.78, 1.5, '#ffffff', 0.3, 0.7);
          else { thin(glass, 0.08, 0.3, 0.78, 0.95, '#ffffff'); thin(glass, 0.7, 0.92, 0.78, 1.05, '#ffffff'); }
        }
        const planks = w.planks.get(i) ?? 0;
        for (let k = 0; k < planks; k++) {
          const zc = 0.25 + k * 0.32;
          const ang = (k % 2 ? 1 : -1) * 0.15;
          const g = new THREE.BoxGeometry(1.15, 0.16, 0.05).rotateZ(ang);
          if (!horiz) g.rotateY(Math.PI / 2);
          solid.add(g.translate(x + (horiz ? 0.5 : t1 + 0.04), zc + 0.2, y + (horiz ? t1 + 0.04 : 0.5)), col('#b88c58', 0.1, k));
        }
      }
    const sm = solid.mesh(this.mat.prop);
    if (sm) { sm.castShadow = true; bm.open.add(sm); }
    const gm = glass.mesh(this.mat.glass);
    if (gm) { gm.renderOrder = 3; bm.open.add(gm); }
  }

  private furnitureAt(f: Batch, w: World, x: number, y: number, o: number) {
    const B2 = (x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, c: string) => f.box(x + x0, y0, y + z0, x + x1, y1, y + z1, c);
    const h = hash2(x, y, w.seed + 5);
    if (o === O.BED) {
      B2(0.08, 0.08, 0.92, 0.92, 0, 0.35, '#5a3c22');
      B2(0.1, 0.32, 0.9, 0.9, 0.35, 0.45, ['#7a2f3a', '#2f4f7a', '#3f6b3a', '#8a6a2f'][Math.floor(h * 4)]);
      B2(0.15, 0.1, 0.85, 0.3, 0.35, 0.5, '#eeeeee');
      return;
    }
    if (o === O.TABLE) {
      for (const [a, c] of [[0.12, 0.12], [0.8, 0.12], [0.12, 0.8], [0.8, 0.8]]) B2(a, c, a + 0.08, c + 0.08, 0, 0.7, '#5a3c22');
      B2(0.06, 0.06, 0.94, 0.94, 0.7, 0.78, '#7a5532');
      return;
    }
    const c = w.containers.get(w.idx(x, y));
    switch (c?.type) {
      case 'kuehlschrank': B2(0.18, 0.18, 0.82, 0.82, 0, 1.6, '#e8ecef'); B2(0.8, 0.3, 0.84, 0.36, 0.9, 1.3, '#9aa2a8'); break;
      case 'schrank': B2(0.12, 0.15, 0.88, 0.85, 0, 1.4, '#8a5f37'); B2(0.48, 0.13, 0.52, 0.87, 0.1, 1.3, '#5a3c22'); break;
      case 'kommode': B2(0.12, 0.2, 0.88, 0.8, 0, 0.8, '#6e4a2c'); B2(0.1, 0.45, 0.9, 0.5, 0.4, 0.43, '#4a3020'); break;
      case 'regal_essen':
      case 'regal_medizin': {
        const goods = c.type === 'regal_essen' ? ['#d94c3a', '#e8c547', '#4a8f3a', '#3a6fd9', '#e88a3a'] : ['#ffffff', '#3ac0d9', '#d94c3a'];
        const filled = c.items === null || c.items.length > 0;
        for (let k = 0; k < 4; k++) {
          B2(0.1, 0.25, 0.9, 0.75, k * 0.45, k * 0.45 + 0.05, '#a0a0a0');
          if (filled && k < 3) for (let g = 0; g < 4; g++) B2(0.15 + g * 0.18, 0.35, 0.28 + g * 0.18, 0.65, k * 0.45 + 0.05, k * 0.45 + 0.3, goods[(x + y + g + k) % goods.length]);
        }
        B2(0.08, 0.25, 0.12, 0.75, 0, 1.4, '#888888'); B2(0.88, 0.25, 0.92, 0.75, 0, 1.4, '#888888');
        break;
      }
      case 'waffenschrank': B2(0.15, 0.2, 0.85, 0.8, 0, 1.6, '#3d4246'); break;
      case 'werkbank': B2(0.05, 0.1, 0.95, 0.9, 0.75, 0.85, '#8c6a42'); B2(0.1, 0.15, 0.18, 0.85, 0, 0.75, '#6b4f30'); B2(0.82, 0.15, 0.9, 0.85, 0, 0.75, '#6b4f30'); B2(0.2, 0.3, 0.45, 0.45, 0.85, 0.95, '#555555'); break;
      case 'kiste': B2(0.18, 0.18, 0.82, 0.82, 0, 0.6, '#a57d4d'); break;
      case 'theke': B2(0.05, 0.2, 0.95, 0.8, 0, 0.95, '#6e4a2c'); B2(0.3, 0.35, 0.55, 0.6, 0.95, 1.15, '#8a8f94'); break;
      case 'altar': B2(0.15, 0.25, 0.85, 0.75, 0, 0.85, '#e8e0cc'); B2(0.47, 0.47, 0.53, 0.53, 0.85, 1.6, '#c9a227'); B2(0.35, 0.47, 0.65, 0.53, 1.3, 1.38, '#c9a227'); break;
      default: B2(0.2, 0.2, 0.8, 0.8, 0, 0.7, '#888888');
    }
  }

  /** a gable roof (with chimney, or a church tower) */
  private roofFor(b: Building) {
    const g = new THREE.Group();
    const e = 0.2;
    const x0 = b.x - e, z0 = b.y - e, x1 = b.x + b.w + e, z1 = b.y + b.h + e;
    const rise = Math.min(1.4, Math.min(b.w, b.h) * 0.22 + 0.2);
    const base = WALL;
    const pos: number[] = [], uv: number[] = [], colr: number[] = [];
    const roofC = col(b.roof), wallC = col({ fachwerk: '#efe6d2', holz: '#8a6038', putz: '#d9d2c5', ziegel: '#a9533c' }[b.style] ?? '#cccccc');
    const tri = (a: number[], bb: number[], c: number[], ua: number[], ub: number[], uc: number[], cc: THREE.Color) => {
      pos.push(...a, ...bb, ...c);
      uv.push(...ua, ...ub, ...uc);
      for (let k = 0; k < 3; k++) colr.push(cc.r, cc.g, cc.b);
    };
    const quad = (a: number[], bb: number[], c: number[], d: number[], len: number, slope: number, cc: THREE.Color) => {
      tri(a, bb, c, [0, 0], [len, 0], [len, slope], cc);
      tri(a, c, d, [0, 0], [len, slope], [0, slope], cc);
    };
    if (b.w >= b.h) {
      const zm = (z0 + z1) / 2, yr = base + rise;
      const L = (x1 - x0), S = Math.hypot(zm - z0, rise);
      quad([x0, base, z0], [x0, yr, zm], [x1, yr, zm], [x1, base, z0], S, L, roofC);
      quad([x1, base, z1], [x1, yr, zm], [x0, yr, zm], [x0, base, z1], S, L, roofC);
      tri([b.x, base, b.y], [b.x, base, b.y + b.h], [b.x, yr - 0.05, zm], [0, 0], [1, 0], [0.5, 1], wallC);
      tri([b.x + b.w, base, b.y + b.h], [b.x + b.w, base, b.y], [b.x + b.w, yr - 0.05, zm], [0, 0], [1, 0], [0.5, 1], wallC);
    } else {
      const xm = (x0 + x1) / 2, yr = base + rise;
      const L = (z1 - z0), S = Math.hypot(xm - x0, rise);
      quad([x0, base, z1], [xm, yr, z1], [xm, yr, z0], [x0, base, z0], S, L, roofC);
      quad([x1, base, z0], [xm, yr, z0], [xm, yr, z1], [x1, base, z1], S, L, roofC);
      tri([b.x + b.w, base, b.y], [b.x, base, b.y], [xm, yr - 0.05, b.y], [0, 0], [1, 0], [0.5, 1], wallC);
      tri([b.x, base, b.y + b.h], [b.x + b.w, base, b.y + b.h], [xm, yr - 0.05, b.y + b.h], [0, 0], [1, 0], [0.5, 1], wallC);
    }
    if (b.ruined) {
      // keep only the back slope and a burnt corner of the front one
      const keep = pos.length / 3 / 2;
      pos.length = keep * 3 * 0.75 | 0; pos.length -= pos.length % 9;
      uv.length = (pos.length / 3) * 2;
      colr.length = pos.length;
      for (let k = 0; k < colr.length; k++) colr[k] *= 0.35;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv.map((v) => v * 1.4), 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
    geo.computeVertexNormals();
    const roof = new THREE.Mesh(geo, this.mat.roof);
    roof.castShadow = true;
    roof.receiveShadow = true;
    g.add(roof);
    const extra = new Batch();
    if (b.ruined) {
      // charred rafters where the roof burnt away
      const along = b.w >= b.h;
      const n = Math.floor((along ? b.w : b.h) / 1.2);
      for (let k = 1; k < n; k++) {
        const t = k / n;
        if (along) {
          const xx = x0 + (x1 - x0) * t, zm = (z0 + z1) / 2;
          const g = new THREE.BoxGeometry(0.1, 0.1, Math.hypot(z1 - zm, rise) + 0.1).rotateX(Math.atan2(rise, z1 - zm)).translate(xx, base + rise / 2, (zm + z1) / 2);
          extra.add(g, col('#1e1a16'));
        } else {
          const zz = z0 + (z1 - z0) * t, xm = (x0 + x1) / 2;
          const g = new THREE.BoxGeometry(Math.hypot(x1 - xm, rise) + 0.1, 0.1, 0.1).rotateZ(-Math.atan2(rise, x1 - xm)).translate((xm + x1) / 2, base + rise / 2, zz);
          extra.add(g, col('#1e1a16'));
        }
      }
    }
    if ((b.kind === 'haus' || b.kind === 'gasthaus') && !b.ruined) {
      const hx = b.x + b.w * (0.25 + hash2(b.x, b.y, 3) * 0.5), hz = b.y + b.h * 0.35;
      extra.box(hx - 0.2, base + rise * 0.4, hz - 0.2, hx + 0.2, base + rise + 0.5, hz + 0.2, '#7a3a2c');
    }
    if (b.kind === 'kirche') {
      const cx = b.x + b.w / 2, cz = b.y + 1.5;
      extra.box(cx - 0.9, base, cz - 0.9, cx + 0.9, base + rise + 2.4, cz + 0.9, wallC);
      const top = base + rise + 2.4;
      if (b.dome === 'zwiebel') {
        const pts: THREE.Vector2[] = [];
        for (let k = 0; k <= 12; k++) {
          const t = k / 12;
          const r = Math.sin(Math.min(1, t * 1.15) * Math.PI) * 0.95 * (1 - t * 0.55) + (t > 0.9 ? 0 : 0.02);
          pts.push(new THREE.Vector2(Math.max(0.01, r), t * 2.0));
        }
        extra.add(new THREE.LatheGeometry(pts, 10).translate(cx, top, cz), col('#d9a925'));
        extra.box(cx - 0.04, top + 1.95, cz - 0.04, cx + 0.04, top + 2.7, cz + 0.04, '#f5e6a0');
        extra.box(cx - 0.25, top + 2.4, cz - 0.04, cx + 0.25, top + 2.47, cz + 0.04, '#f5e6a0');
      } else {
        extra.add(new THREE.ConeGeometry(1.25, 3.2, 4).rotateY(Math.PI / 4).translate(cx, top + 1.6, cz), col('#4d5866'));
        extra.box(cx - 0.04, top + 3.1, cz - 0.04, cx + 0.04, top + 3.7, cz + 0.04, '#d9a925');
      }
    }
    const em = extra.mesh(this.mat.prop);
    if (em) { em.castShadow = true; g.add(em); }
    return g;
  }

  private tileChanged(i: number) {
    const w = this.game.world;
    const id = w.bid[i];
    if (id < 0) { this.rebuildChunkAt(i % w.W, Math.floor(i / w.W)); return; }
    const bm = this.bm.get(id);
    if (bm) { this.buildOpenings(w.buildings[id], bm); this.rebuildFurniture(w.buildings[id], bm); }
  }

  /** furniture can be pushed around, so it is rebuilt when a tile in the house changes */
  private rebuildFurniture(b: Building, bm: BMesh) {
    const w = this.game.world;
    if (bm.furniture) { bm.group.remove(bm.furniture); bm.furniture.geometry.dispose(); bm.furniture = null; }
    const furn = new Batch();
    for (let y = b.y; y < b.y + b.h; y++)
      for (let x = b.x; x < b.x + b.w; x++) {
        const o = w.obj[w.idx(x, y)];
        if (o === O.CONTAINER || o === O.BED || o === O.TABLE) this.furnitureAt(furn, w, x, y, o);
      }
    const fm = furn.mesh(bm.faded ? this.mat.propFade : this.mat.prop);
    if (fm) { fm.castShadow = true; fm.receiveShadow = true; bm.group.add(fm); bm.furniture = fm; }
  }

  /** cut open the house you are in, make houses in front of you see-through */
  private updateBuildings() {
    const game = this.game;
    const p = game.player;
    const inside = this.showPlayer ? game.playerBuilding() : -1;
    const eye = this.camera.position;
    const head = new THREE.Vector3(p.x, 1.2, p.y);
    const ray = new THREE.Ray(eye.clone(), head.clone().sub(eye).normalize());
    const dist = eye.distanceTo(head);
    const hit = new THREE.Vector3();
    for (const [id, bm] of this.bm) {
      const cut = id === inside;
      let fade = false;
      if (!cut && this.showPlayer) {
        const near = Math.abs(bm.box.min.x - p.x) < 20 && Math.abs(bm.box.min.z - p.y) < 20;
        if (near && ray.intersectBox(bm.box, hit) && eye.distanceTo(hit) < dist) fade = true;
      }
      if (cut !== bm.cut) {
        bm.cut = cut;
        const sy = cut ? CUT / WALL : 1;
        for (const m of bm.walls) { m.scale.y = sy; m.updateMatrix(); }
        bm.open.scale.y = sy;
        bm.roof.visible = !cut;
        if (bm.label) bm.label.visible = !cut;
      }
      if (fade !== bm.faded) {
        bm.faded = fade;
        const bb = game.world.buildings[id];
        const style = bb.ruined ? 'ruin' : bb.style;
        for (const m of bm.walls) m.material = fade ? this.wallFade[style] : this.wallMat[style];
        bm.roof.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.material = fade ? (m.material === this.mat.prop || m.material === this.mat.propFade ? this.mat.propFade : this.mat.roofFade) : (m.material === this.mat.propFade ? this.mat.prop : this.mat.roof); });
        bm.open.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.material !== this.mat.glass) m.material = fade ? this.mat.propFade : this.mat.prop; });
        if (bm.furniture) bm.furniture.material = fade ? this.mat.propFade : this.mat.prop;
      }
    }
  }

  // ------------------------------------------------------------------ light, weather, fire

  private updateLight(dt: number) {
    const game = this.game;
    const p = game.player;
    const dark = game.darkness();
    const h = game.hour;
    const day = 1 - dark;
    const warm = h > 16.5 && h < 20.5 ? Math.sin(((h - 16.5) / 4) * Math.PI) : h > 4.5 && h < 7.5 ? Math.sin(((h - 4.5) / 3) * Math.PI) * 0.6 : 0;
    const overcast = game.clouds;
    // the sun crosses the sky; at night a weak blue moon
    const u = Math.max(0, Math.min(1, (h - 5.5) / 15));
    const az = Math.PI * 0.25 + (u - 0.5) * 2.2;
    const elev = day > 0.05 ? 0.35 + Math.sin(u * Math.PI) * 0.9 : 1.0;
    this.sun.position.set(p.x + Math.cos(az) * 20, Math.sin(elev) * 30, p.y + Math.sin(az) * 20);
    this.sun.target.position.set(p.x, 0, p.y);
    const sunColor = new THREE.Color(1, 0.97, 0.9).lerp(new THREE.Color(1, 0.6, 0.35), warm);
    const moon = new THREE.Color(0.5, 0.6, 0.9);
    this.sun.color.copy(day > 0.3 ? sunColor : moon);
    this.sun.intensity = day > 0.05 ? (2.1 * day) * (1 - overcast * 0.6) : 0.25;
    const nights = settings.nights === 'dunkel' ? 0.04 : settings.nights === 'hell' ? 0.22 : 0.1;
    this.hemi.intensity = 0.25 + day * 0.9 + (1 - day) * nights * 3;
    this.hemi.color.set(day > 0.3 ? 0xd8dcd8 : 0x445577);
    this.hemi.groundColor.set(day > 0.3 ? 0x5a5040 : 0x101018);
    // sky and fog
    const sky = new THREE.Color(0x98a0a2).lerp(new THREE.Color(0xd08a5a), warm * 0.6).lerp(new THREE.Color(0x060a14), dark * 0.95).lerp(new THREE.Color(0x7a8088), overcast * 0.4 * day);
    if (game.fog > 0.01) sky.lerp(new THREE.Color(0xbcc4cc), game.fog * day * 0.8);
    // the blood moon
    const blood = game.story.bloodMoon ? dark : 0;
    if (blood > 0.05) {
      sky.lerp(new THREE.Color(0x3a0606), blood * 0.85);
      this.sun.color.lerp(new THREE.Color(1, 0.25, 0.2), blood);
      this.sun.intensity = Math.max(this.sun.intensity, 0.45 * blood);
      this.hemi.color.lerp(new THREE.Color(0x882020), blood * 0.8);
    }
    game.lightning = Math.max(0, game.lightning - 0.05);
    if (game.lightning > 0.01) { this.hemi.intensity += game.lightning * 2.5; sky.lerp(new THREE.Color(0xc8d0e8), game.lightning * 0.6); }
    this.scene.background = sky;
    const fog = this.scene.fog as THREE.Fog;
    fog.color.copy(sky);
    // fog starts behind the player (the camera hangs about 25 tiles away) and hides the far edge of the loaded world
    const camDist = this.camera.position.distanceTo(new THREE.Vector3(this.camX, 0.6, this.camY));
    const reach = currentLevel() === 'niedrig' ? 18 : currentLevel() === 'mittel' ? 24 : 34;
    const thick = Math.max(game.fog * 0.75, dark * 0.3);
    fog.near = camDist + 4 - thick * 14;
    fog.far = camDist + reach * (1 - thick * 0.55);
    this.camera.far = fog.far + 5;
    this.camera.updateProjectionMatrix();
    // light around you at night, and the flashlight
    this.nearLight.position.set(p.x, 1.6, p.y);
    this.nearLight.intensity = dark * (settings.nights === 'dunkel' ? 1.5 : 3);
    const lamp = (game.hasLight() || !!game.driving) && dark > 0.3 && this.showPlayer;
    this.flash.intensity = lamp ? 40 * dark : 0;
    this.flash.position.set(p.x, 1.4, p.y);
    this.flash.target.position.set(p.x + Math.cos(p.angle) * 6, 0, p.y + Math.sin(p.angle) * 6);
    void dt;
  }

  private updateFires() {
    const p = this.game.player;
    const all: { x: number; y: number; d: number; flame: boolean }[] = [];
    for (const ch of this.chunks.values()) for (const f of ch.fires) all.push({ ...f, d: Math.hypot(f.x - p.x, f.y - p.y) });
    all.sort((a, b) => a.d - b.d);
    // fires you started and zombies burning: always drawn first
    const live: { x: number; y: number; h: number; s: number }[] = [];
    for (const fz of this.game.fires) {
      const k = Math.min(1, fz.t * 4) * (fz.t > fz.dur - 2 ? Math.max(0, (fz.dur - fz.t) / 2) : 1);
      for (let n = 0; n < 7; n++) {
        const a = n * 0.9 + fz.x, rr = n === 0 ? 0 : fz.r * 0.65 * ((n * 37) % 10) / 10 + 0.3;
        live.push({ x: fz.x + Math.cos(a) * rr, y: fz.y + Math.sin(a) * rr, h: 0.35, s: k * (0.8 + (n % 3) * 0.2) });
      }
      all.unshift({ x: fz.x, y: fz.y, d: 0, flame: true });
    }
    for (const z of this.visible) if (!z.dead && z.burn && z.burn > 0) live.push({ x: z.x, y: z.y, h: 0.9, s: 0.9 });
    // flames licking out of the roof of a burning house
    for (const [bid, bf] of this.game.buildingFires) {
      const b = this.game.world.buildings[bid];
      const k = Math.min(1, bf.t / 20) * (bf.t > bf.dur - 8 ? Math.max(0.3, (bf.dur - bf.t) / 8) : 1);
      const n = 2 + Math.floor(Math.min(1, bf.t / 30) * 5);
      for (let m = 0; m < n; m++) {
        const fx = b.x + 0.8 + ((m * 37 + bid) % 10) / 10 * (b.w - 1.6), fy = b.y + 0.8 + ((m * 53 + bid * 7) % 10) / 10 * (b.h - 1.6);
        live.push({ x: fx, y: fy, h: 2.6 + (m % 3) * 0.3, s: 1.3 * k });
      }
      all.unshift({ x: b.x + b.w / 2, y: b.y + b.h / 2, d: 0, flame: true });
    }
    for (const c of this.game.campfires) {
      const k = Math.min(1, (c.dur - c.t) / 20);
      live.push({ x: c.x, y: c.y, h: 0.3, s: 0.6 * k }, { x: c.x + 0.08, y: c.y - 0.06, h: 0.25, s: 0.45 * k });
      all.unshift({ x: c.x, y: c.y, d: 0, flame: true });
    }
    const st = this.game.story;
    if (st.shipActive) all.unshift({ x: st.rescue.x, y: st.rescue.y, d: 0, flame: false });
    if (st.heliActive) all.unshift({ x: st.heli.x + 3, y: st.heli.y, d: 0, flame: false });
    // sprites for the nearest fires
    while (this.flames.length < Math.min(64, all.length * 3 + live.length)) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.flame, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      this.flames.push(s);
      this.scene.add(s);
    }
    let n = 0;
    const t = this.time;
    for (const f of live) {
      if (n >= this.flames.length) break;
      const s = this.flames[n++];
      const fl = Math.sin(t * 13 + f.x * 3 + f.y) * 0.5 + 0.5;
      s.visible = f.s > 0.05;
      s.position.set(f.x, f.h + fl * 0.12 * f.s, f.y);
      s.scale.set((0.7 + fl * 0.25) * f.s, (1.1 + fl * 0.6) * f.s, 1);
    }
    for (const f of all.filter((q) => q.flame && q.d > 0).slice(0, 8)) {
      for (let k = 0; k < 3 && n < this.flames.length; k++, n++) {
        const s = this.flames[n];
        const fl = Math.sin(t * 11 + k * 2 + f.x) * 0.5 + 0.5;
        s.visible = true;
        s.position.set(f.x + (k - 1) * 0.25, 1.1 + fl * 0.15, f.y + (k - 1) * 0.1);
        s.scale.set(0.6 + fl * 0.2, 1.1 + fl * 0.5, 1);
      }
    }
    for (; n < this.flames.length; n++) this.flames[n].visible = false;
    const dark = this.game.darkness();
    const lit = all.filter((q) => q.flame);
    this.fireLights.forEach((l, k) => {
      const f = lit[k];
      if (!f || f.d > 25 || !quality().fireLight) { l.intensity = 0; return; }
      l.position.set(f.x, 1.5, f.y);
      l.intensity = (3 + dark * 9) * (0.85 + Math.sin(t * 13 + k) * 0.1);
    });
    // smoke columns
    const m = new THREE.Matrix4();
    let sn = 0;
    for (const f of all.slice(0, 6)) {
      for (let k = 0; k < 8 && sn < 120; k++) {
        const ph = (t * 0.3 + k / 8) % 1;
        const s = 0.4 + ph * 1.4;
        m.makeScale(s, s, s).setPosition(f.x + ph * 1.5, 1.6 + ph * 6, f.y - ph * 0.5);
        this.smoke.setMatrixAt(sn++, m);
      }
    }
    this.smoke.count = sn;
    this.smoke.instanceMatrix.needsUpdate = true;
  }

  private resetDrop(k: number, anywhere = false) {
    const p = this.game.player;
    const x = p.x + (Math.random() - 0.5) * 36, z = p.y + (Math.random() - 0.5) * 36;
    const y = anywhere ? Math.random() * 14 : 12 + Math.random() * 4;
    const a = this.rainPos;
    a[k * 6] = x; a[k * 6 + 1] = y; a[k * 6 + 2] = z;
    a[k * 6 + 3] = x + 0.08; a[k * 6 + 4] = y - 0.5; a[k * 6 + 5] = z + 0.08;
  }

  private updateWater() {
    // two layers of ripples drifting in different directions
    this.waterTex.offset.set(this.time * 0.018, this.time * 0.011);
    this.waterTex2.offset.set(-this.time * 0.013, this.time * 0.02);
  }

  private updateRain(dt: number) {
    const amount = this.game.rain;
    const n = Math.round(Math.min(700, quality().rain * 2) * amount);
    this.rain.visible = n > 0;
    if (!n) return;
    this.rain.geometry.setDrawRange(0, n * 2);
    const a = this.rainPos;
    const p = this.game.player;
    for (let k = 0; k < n; k++) {
      const dy = dt * 18;
      a[k * 6 + 1] -= dy; a[k * 6 + 4] -= dy;
      if (a[k * 6 + 4] < 0 || Math.abs(a[k * 6] - p.x) > 20 || Math.abs(a[k * 6 + 2] - p.y) > 20) this.resetDrop(k);
    }
    (this.rain.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  private updateSnow(dt: number) {
    const amount = this.game.snow;
    const n = Math.round((currentLevel() === 'niedrig' ? 400 : 1200) * amount);
    this.snowPts.visible = n > 0;
    // snow settles on the ground: a cold, bright cast
    (this.mat.ground as THREE.MeshLambertMaterial).emissive.setRGB(0.32 * amount, 0.34 * amount, 0.38 * amount);
    if (!n) return;
    this.snowPts.geometry.setDrawRange(0, n);
    const a = (this.snowPts.geometry.attributes.position as THREE.BufferAttribute).array as Float32Array;
    const p = this.game.player;
    for (let k = 0; k < n; k++) {
      a[k * 3 + 1] -= dt * (1.1 + (k % 5) * 0.15);
      a[k * 3] += Math.sin(this.time * 0.8 + k) * dt * 0.5;
      if (a[k * 3 + 1] < 0 || Math.abs(a[k * 3] - p.x) > 20 || Math.abs(a[k * 3 + 2] - p.y) > 20) {
        a[k * 3] = p.x + (Math.random() - 0.5) * 36; a[k * 3 + 1] = 10 + Math.random() * 4; a[k * 3 + 2] = p.y + (Math.random() - 0.5) * 36;
      }
    }
    (this.snowPts.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  private updateAsh(dt: number) {
    const a = (this.ash.geometry.attributes.position as THREE.BufferAttribute).array as Float32Array;
    const p = this.game.player;
    const n = currentLevel() === 'niedrig' ? 80 : 300;
    this.ash.geometry.setDrawRange(0, n);
    for (let k = 0; k < n; k++) {
      a[k * 3 + 1] -= dt * 0.5;
      a[k * 3] += Math.sin(this.time * 0.7 + k) * dt * 0.4;
      if (a[k * 3 + 1] < 0 || Math.abs(a[k * 3] - p.x) > 20 || Math.abs(a[k * 3 + 2] - p.y) > 20) {
        a[k * 3] = p.x + (Math.random() - 0.5) * 36; a[k * 3 + 1] = 8 + Math.random() * 5; a[k * 3 + 2] = p.y + (Math.random() - 0.5) * 36;
      }
    }
    (this.ash.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  private updateHighlight() {
    const t = this.game.over || !this.showPlayer ? null : this.game.findTarget();
    this.highlight.visible = !!t;
    if (t) {
      this.highlight.position.set(t.x + 0.5, 0.05, t.y + 0.5);
      (this.highlight.material as THREE.LineBasicMaterial).opacity = 0.6 + Math.sin(this.time * 6) * 0.3;
    }
  }

  // ------------------------------------------------------------------ people

  private m4 = new THREE.Matrix4();
  private c3 = new THREE.Color();
  private counts: Record<Rig, Record<string, number>> = { p: {}, z: {} };
  private mBase = new THREE.Matrix4();
  private mTorso = new THREE.Matrix4();
  private mA = new THREE.Matrix4();
  private mB = new THREE.Matrix4();
  private mC = new THREE.Matrix4();
  private mHand = new THREE.Matrix4();
  private mT = new THREE.Matrix4();
  private white = new THREE.Color(1, 1, 1);

  private put(rig: Rig, name: PartName, m: THREE.Matrix4, color: string, flash = 0, scale = 1) {
    const mesh = this.parts[rig][name];
    const i = this.counts[rig][name]++;
    if (i >= mesh.instanceMatrix.count) return;
    if (scale !== 1) { this.m4.copy(m).multiply(this.mT.makeScale(scale, scale, scale)); mesh.setMatrixAt(i, this.m4); }
    else mesh.setMatrixAt(i, m);
    this.c3.set(color);
    if (flash) this.c3.lerp(this.white, flash);
    mesh.setColorAt(i, this.c3);
  }

  /** a part at an offset from a joint, stretched by sx, sy, sz */
  private putAt(rig: Rig, name: PartName, parent: THREE.Matrix4, x: number, y: number, z: number, sx: number, sy: number, sz: number, color: string) {
    this.mT.makeScale(sx, sy, sz).setPosition(x, y, z);
    this.m4.multiplyMatrices(parent, this.mT);
    this.put(rig, name, this.m4, color);
  }

  /** blood lumps and bandages on one body part */
  private woundsOn(rig: Rig, wounds: { part: number; bandaged: boolean }[] | undefined, part: number, m: THREE.Matrix4, kind: 'chest' | 'arm' | 'leg' | 'head') {
    if (!wounds) return;
    let k = 0, banded = false;
    for (const w of wounds) {
      if (w.part !== part) continue;
      const j = k++;
      if (kind === 'chest') {
        const a = (j * 2.1) % 3 - 1.2;
        this.putAt(rig, 'wound', m, Math.cos(a) * 0.15, 0.2 + (j % 3) * 0.09, Math.sin(a) * 0.12, 0.022, 0.05, 0.045, w.bandaged ? '#6a1010' : '#9a0e0e');
        if (w.bandaged && !banded) { banded = true; this.putAt(rig, 'band', m, 0, 0.26, 0, 0.168, 0.07, 0.15, '#e8e4d8'); }
      } else if (kind === 'arm') {
        this.putAt(rig, 'wound', m, 0.035, -0.1 - j * 0.07, (j % 2 ? 1 : -1) * 0.012, 0.016, 0.035, 0.03, '#9a0e0e');
        if (w.bandaged && !banded) { banded = true; this.putAt(rig, 'band', m, 0, -0.12, 0, 0.05, 0.08, 0.05, '#ece8dc'); }
      } else if (kind === 'leg') {
        this.putAt(rig, 'wound', m, 0.07, -0.16 - j * 0.08, (j % 2 ? 1 : -1) * 0.02, 0.022, 0.05, 0.04, '#8a0c0c');
        if (w.bandaged && !banded) { banded = true; this.putAt(rig, 'band', m, 0, -0.2, 0, 0.088, 0.09, 0.088, '#ece8dc'); }
      } else {
        this.putAt(rig, 'wound', m, 0.07, 0.06, 0.05 - j * 0.04, 0.025, 0.03, 0.03, '#8a0c0c');
        if (w.bandaged && !banded) { banded = true; this.putAt(rig, 'band', m, 0, 0.045, 0, 0.112, 0.035, 0.095, '#ece8dc'); }
      }
    }
  }

  /** out = parent × translate(x, y, z) × rotateZ(rz) */
  private joint(out: THREE.Matrix4, parent: THREE.Matrix4, x: number, y: number, z: number, rz: number, rx = 0) {
    this.mT.makeRotationZ(rz);
    if (rx) this.mT.premultiply(new THREE.Matrix4().makeRotationX(rx));
    this.mT.setPosition(x, y, z);
    return out.multiplyMatrices(parent, this.mT);
  }

  /** a person with hips, knees, shoulders and elbows, posed for walking, reaching, swinging or lying dead */
  private person(rig: Rig, x: number, y: number, angle: number, o: {
    shirt: string; pants: string; skin: string; hair: string; phase: number; moving: boolean; zombie: boolean;
    headless?: boolean; oneArm?: boolean; hit?: number; lunge?: number; fall?: number; fallDir?: number;
    weapon?: boolean; swing?: number; recoil?: boolean;
    hurt?: number; wounds?: { part: number; bandaged: boolean }[];
    hairStyle?: string; beard?: string; bag?: string | null; vest?: { color: string; plates: number } | null; build?: [number, number, number]; crawl?: boolean;
    attack?: { kind: SwingKind; u: number }; prone?: number; kneel?: number; climb?: number; eat?: boolean;
  }) {
    const flash = o.hit ?? 0;
    this.mBase.makeRotationY(-angle).setPosition(x, 0, y);
    if (o.build) this.mBase.multiply(this.mT.makeScale(o.build[0], o.build[1], o.build[2]));
    // climbing over a sill: up, tucked and leaning forward
    const cl = o.climb !== undefined ? Math.sin(o.climb * Math.PI) : 0;
    const kneel = Math.max(o.kneel ?? 0, cl * 0.55);
    if (kneel || cl) this.mBase.multiply(this.mT.makeTranslation(0, -0.45 * kneel + cl * 0.62, 0));
    // falling flat on the face (or on the back when negative)
    if (o.prone) {
      this.mBase.multiply(this.mT.makeTranslation(0, Math.abs(o.prone) * 0.1, 0));
      this.mBase.multiply(this.mT.makeRotationZ(-o.prone * Math.PI / 2 * 0.95));
    }
    if (o.crawl && !o.fall) {
      // dragging itself along on its belly
      this.mBase.multiply(this.mT.makeTranslation(-0.7, 0.14 + Math.abs(Math.sin(o.phase)) * 0.02, 0));
      this.mBase.multiply(this.mT.makeRotationZ(-Math.PI / 2 * 0.93));
    }
    if (o.fall) this.mBase.multiply(this.mT.makeRotationX((o.fallDir ?? 1) * o.fall * Math.PI / 2));
    const run = o.moving ? 1 : 0;
    const bob = run ? Math.abs(Math.cos(o.phase)) * 0.035 : Math.sin(this.time * 2 + x) * 0.008;
    const hurt = o.hurt ?? 0;
    const lean = (o.zombie ? 0.18 : 0.04 * run) + (o.lunge ?? 0) + hurt * 0.22;
    // legs: hip swing and a bent knee on the leg that moves forward
    for (const side of [-1, 1]) {
      const ph = o.phase + (side < 0 ? 0 : Math.PI);
      const limp = side > 0 ? 1 - hurt * 0.6 : 1;
      const swing = run * Math.sin(ph) * (o.zombie ? 0.38 : 0.55) * limp + kneel * (side < 0 ? 0.25 : 0.1);
      const knee = (run ? 0.1 + Math.max(0, -Math.cos(ph)) * (o.zombie ? 0.45 : 0.8) : 0.04) * limp + hurt * 0.12 + kneel * (side < 0 ? 1.65 : 1.45);
      this.joint(this.mA, this.mBase, 0, 0.92 + bob - hurt * 0.03, side * 0.088, swing);
      this.put(rig, 'thigh', this.mA, o.pants, flash);
      this.woundsOn(rig, o.wounds, side < 0 ? 3 : 4, this.mA, 'leg');
      if (o.crawl) { this.putAt(rig, 'wound', this.mA, 0, -0.43, 0, 0.06, 0.03, 0.06, '#6a0808'); continue; }
      this.joint(this.mB, this.mA, 0, -0.43, 0, -knee);
      this.put(rig, 'shin', this.mB, o.pants, flash);
      this.joint(this.mC, this.mB, 0, -0.44, 0, knee * 0.6 - swing * 0.4);
      this.put(rig, 'foot', this.mC, '#2a2622');
    }
    this.joint(this.mA, this.mBase, 0, 0.97 + bob, 0, 0);
    this.put(rig, 'pelvis', this.mA, o.pants, flash);
    // upper body leans forward from the hips; an attack twists it
    const sw = o.swing ?? 0;
    const pose = o.attack ? attackPose(o.attack.kind, o.attack.u) : null;
    const eatBob = o.eat ? 0.75 + Math.sin(this.time * 6 + x) * 0.18 : 0;
    this.joint(this.mTorso, this.mBase, 0, 0.98 + bob - hurt * 0.03, 0, -(lean + (pose ? pose[6] : 0) + cl * 0.7 + kneel * 0.15 + eatBob));
    if (hurt) this.mTorso.multiply(this.mT.makeRotationX(hurt * 0.12 + (run ? Math.sin(o.phase) * hurt * 0.08 : 0)));
    if (pose) this.mTorso.multiply(this.mT.makeRotationY(pose[0]));
    else if (sw) this.mTorso.multiply(this.mT.makeRotationY((sw - 0.5) * 0.9));
    this.joint(this.mA, this.mTorso, 0, 0, 0, 0);
    this.put(rig, 'chest', this.mA, o.shirt, flash);
    this.woundsOn(rig, o.wounds, 0, this.mA, 'chest');
    // the bag you wear
    if (o.bag === 'rucksack') {
      this.putAt(rig, 'pack', this.mA, -0.2, 0.3, 0, 0.13, 0.3, 0.26, '#4a6a3a');
      this.putAt(rig, 'pack', this.mA, -0.27, 0.24, 0, 0.04, 0.14, 0.2, '#3a5a2a');
    } else if (o.bag === 'wanderrucksack') {
      this.putAt(rig, 'pack', this.mA, -0.21, 0.32, 0, 0.15, 0.42, 0.28, '#b8561e');
      this.putAt(rig, 'pack', this.mA, -0.2, 0.56, 0, 0.1, 0.08, 0.3, '#3a5a8a');
      this.putAt(rig, 'pack', this.mA, -0.29, 0.25, 0, 0.04, 0.16, 0.22, '#9a4414');
    } else if (o.bag === 'sporttasche') {
      this.putAt(rig, 'pack', this.mA, -0.05, 0.05, -0.2, 0.3, 0.15, 0.13, '#2a4a8a');
      this.putAt(rig, 'pack', this.mA, 0.02, 0.32, 0.02, 0.32, 0.03, 0.34, '#1a2a4a');
    } else if (o.bag === 'plastiktuete') {
      this.putAt(rig, 'pack', this.mA, 0.02, 0.02, 0.22, 0.14, 0.18, 0.07, '#e8e8e0');
    }
    // a vest over the shirt, plates front and back
    if (o.vest) {
      this.putAt(rig, 'pack', this.mA, 0.01, 0.28, 0, 0.25, 0.3, 0.36, o.vest.color);
      if (o.vest.plates > 0) this.putAt(rig, 'pack', this.mA, 0.13, 0.3, 0, 0.03, 0.22, 0.26, '#2e3226');
      if (o.vest.plates > 1) this.putAt(rig, 'pack', this.mA, -0.12, 0.3, 0, 0.03, 0.22, 0.26, '#2e3226');
      this.putAt(rig, 'pack', this.mA, 0.14, 0.17, 0.08, 0.04, 0.08, 0.07, '#24281e');
      this.putAt(rig, 'pack', this.mA, 0.14, 0.17, -0.08, 0.04, 0.08, 0.07, '#24281e');
    }
    if (o.headless) {
      this.joint(this.mA, this.mTorso, 0.01, 0.58, 0, 0);
      this.put(rig, 'neck', this.mA, '#5e0606', 0, 1.4);
    } else {
      const tilt = o.zombie ? Math.sin(this.time * 1.3 + x) * 0.25 : 0;
      this.joint(this.mA, this.mTorso, 0.005, 0.585, 0, 0);
      this.put(rig, 'neck', this.mA, o.skin, flash);
      this.joint(this.mA, this.mTorso, 0.015, 0.74, 0, o.crawl && !o.fall ? 1.15 : o.zombie ? -0.15 : 0, tilt);
      this.put(rig, 'head', this.mA, o.skin, flash);
      if (o.hairStyle === 'muetze') this.put(rig, 'hair', this.mA, o.hair, 0, 1.08);
      else if (o.hair !== 'bald') this.put(rig, 'hair', this.mA, o.hair);
      if (o.hairStyle === 'lang') this.put(rig, 'hairlong', this.mA, o.hair);
      if (o.beard) this.put(rig, 'beard', this.mA, o.beard);
      this.woundsOn(rig, o.wounds, 5, this.mA, 'head');
    }
    // arms
    for (const side of [-1, 1]) {
      let upper: number, elbow: number, rx = side * (o.zombie ? 0.05 : 0.1);
      if (pose) {
        upper = side > 0 ? pose[1] : pose[3];
        elbow = side > 0 ? pose[2] : pose[4];
        if (side > 0) rx = pose[5];
      } else if (cl) {
        upper = 1.1; elbow = 0.5; // hands on the sill
      } else if (o.eat) {
        upper = 0.8 + Math.sin(this.time * 7 + side * 2 + x) * 0.45;
        elbow = 1.1 + Math.cos(this.time * 7 + side) * 0.3;
      } else if (o.zombie && o.crawl && !o.fall) {
        upper = 2.75 + Math.sin(o.phase + (side < 0 ? 0 : Math.PI)) * 0.45;
        elbow = 0.35 + Math.max(0, Math.cos(o.phase + (side < 0 ? 0 : Math.PI))) * 0.5;
      } else if (o.zombie) {
        upper = 1.3 + Math.sin(this.time * 2.4 + side + x) * 0.12 + (o.lunge ?? 0) * 1.3;
        elbow = 0.12 + Math.sin(this.time * 1.7 + side) * 0.08;
      } else if (o.weapon) {
        upper = side > 0 ? 0.75 + sw * 1.9 - (o.recoil ? 0.2 : 0) : 0.65 + sw * 0.6;
        elbow = side > 0 ? 0.95 - sw * 0.5 : 1.05;
      } else {
        upper = run ? -Math.sin(o.phase + (side < 0 ? Math.PI : 0)) * 0.45 * (1 - hurt * 0.5) : 0.06;
        elbow = 0.2 + Math.max(0, upper) * 0.6;
        if (side < 0 && hurt > 0.3) { upper = 0.35; elbow = 1.6; } // clutching the side
      }
      this.joint(this.mA, this.mTorso, 0, 0.455, side * 0.2, upper, rx);
      if (side > 0 && o.oneArm) {
        this.put(rig, 'sleeve', this.mA, o.shirt, flash);
        continue;
      }
      // short sleeve over the upper arm, bare skin below
      this.put(rig, 'sleeve', this.mA, o.shirt, flash);
      this.put(rig, 'upper', this.mA, o.skin, flash);
      this.joint(this.mB, this.mA, 0, -0.3, 0, elbow);
      this.put(rig, 'fore', this.mB, o.skin, flash);
      this.woundsOn(rig, o.wounds, side < 0 ? 1 : 2, this.mB, 'arm');
      this.joint(this.mC, this.mB, 0, -0.29, 0, 0);
      this.put(rig, 'hand', this.mC, o.skin, flash);
      if (side > 0) this.mHand.copy(this.mC);
    }
  }

  /** clothes soak up blood as health drops */
  private bloodied(color: string, hp: number) {
    const k = Math.max(0, Math.min(1, (100 - hp) / 100)) * 0.55;
    return k ? '#' + this.c3.set(color).lerp(this.bloodC, k).getHexString() : color;
  }
  private bloodC = new THREE.Color('#7a0a0a');

  private looks(look: number) {
    const shirts = ['#6f7a45', '#4a4c52', '#8a3a32', '#3d5470', '#c8c4b8', '#5a4a3a', '#7a6a4a', '#2e3036', '#6a2e40', '#4a6a5a', '#9a8a5a', '#3a3a6a'];
    const pants = ['#6f8fb5', '#4a4c55', '#5a7aa0', '#7a6a50', '#3e4a5e', '#8aa0be'];
    // pale, grey and yellowish dead skin with a hint of blue
    const skins = ['#c4bca8', '#b2b6ac', '#bcb0a0', '#a8aeac', '#c0b494', '#a6a49a', '#b8a8a0'];
    const hairs = ['bald', '#2a2018', '#4a3a28', '#777777', 'bald', '#6b4a2a', 'bald', '#8a7a5a'];
    const kind = zombieKind(look);
    const o: {
      shirt: string; pants: string; skin: string; hair: string; oneArm: boolean; kind: ZombieKind;
      hairStyle?: string; build?: [number, number, number]; crawl?: boolean;
    } = {
      shirt: shirts[look % shirts.length], pants: pants[(look >> 2) % pants.length],
      skin: skins[(look >> 3) % skins.length], hair: hairs[(look >> 5) % hairs.length], oneArm: (look >> 11) % 7 === 0, kind,
    };
    if (kind === 'fett') { o.build = [1.32, 0.98, 1.38]; o.shirt = ['#c8c4b8', '#8a3a32', '#5a4a3a'][look % 3]; }
    else if (kind === 'duerr') o.build = [0.8, 1.05, 0.8];
    else if (kind === 'riese') { o.build = [1.55, 1.45, 1.6]; o.shirt = '#3a2a22'; o.pants = '#2a2a2e'; o.hair = 'bald'; }
    else if (kind === 'schreier') { o.build = [0.82, 1.04, 0.8]; o.shirt = '#d8d2c4'; o.pants = '#cfc8b8'; o.hair = '#b8b4ac'; o.hairStyle = 'lang'; }
    else if (kind === 'kriecher') o.crawl = true;
    else if (kind === 'sprinter') { o.build = [0.86, 1.03, 0.84]; o.shirt = ['#2a6ab0', '#c03030', '#e0e0e0'][look % 3]; o.pants = '#2a2a30'; }
    else if (kind === 'spucker') { o.skin = '#a8b072'; o.shirt = '#6a6a5a'; o.build = [0.95, 1, 0.95]; }
    else if (kind === 'aufgedunsen') { o.build = [1.55, 0.95, 1.6]; o.skin = '#9e92a0'; o.shirt = '#bcb4a0'; o.hair = 'bald'; }
    else if (kind === 'brennend') { o.skin = '#3a2a20'; o.shirt = '#1c1612'; o.pants = '#1c1612'; o.hair = 'bald'; }
    else if (kind === 'feuerwehr') { o.shirt = '#b89a4a'; o.pants = '#a88a40'; o.hair = '#c02020'; o.hairStyle = 'muetze'; o.build = [1.12, 1.02, 1.12]; }
    else if (kind === 'sturm') { o.shirt = '#1a1c20'; o.pants = '#22252a'; o.hair = '#0e1012'; o.hairStyle = 'muetze'; o.build = [1.16, 1.03, 1.16]; }
    else if (kind === 'braut') { o.shirt = '#ece6da'; o.pants = '#e4ddd0'; o.hair = '#4a3020'; o.hairStyle = 'lang'; o.build = [0.86, 0.98, 0.86]; }
    else if (kind === 'priester') { o.shirt = '#151515'; o.pants = '#151515'; o.hair = '#8a8a8a'; }
    else if (kind === 'polizist') { o.shirt = '#2c3c5c'; o.pants = '#1e2430'; o.hair = '#1a2236'; o.hairStyle = 'muetze'; }
    else if (kind === 'arbeiter') { o.shirt = '#e0761a'; o.pants = '#3a3e44'; if (look % 2) { o.hair = '#e8c020'; o.hairStyle = 'muetze'; } }
    else if (kind === 'arzt') { o.shirt = '#e6e6e0'; o.pants = '#8aa6ae'; }
    else if (kind === 'soldat') { o.shirt = '#5a6040'; o.pants = '#4a5038'; o.hair = '#4a5034'; o.hairStyle = 'muetze'; o.build = [1.05, 1.02, 1.08]; }
    return o;
  }

  /** bites, gashes and bullet holes on a zombie: some from before, more for every hit */
  private zombieWounds(look: number, hits: number) {
    const n = Math.min(7, ((look >> 7) % 3) + hits);
    const out: { part: number; bandaged: boolean }[] = [];
    for (let k = 0; k < n; k++) out.push({ part: (look >> (k * 3)) % 6, bandaged: false });
    return out;
  }


  private updatePeople() {
    const game = this.game;
    const p = game.player;
    for (const rig of ['p', 'z'] as Rig[]) for (const k of PART_NAMES) this.counts[rig][k] = 0;
    // who can be seen: in the light and not behind walls
    const dark = game.darkness();
    const viewR = dark > 0.6 ? (game.hasLight() ? 11 : 6) : 30 * (1 - game.fog * 0.5);
    this.visible.clear();
    for (const z of game.zombies) {
      const d = Math.hypot(z.x - p.x, z.y - p.y);
      if (d > viewR) continue;
      if (d < 1.2 || game.los(p.x, p.y, z.x, z.y)) this.visible.add(z);
    }
    let sh = 0;
    const blobAt = (x: number, y: number, r: number) => {
      if (sh >= this.shadows.instanceMatrix.count) return;
      this.m4.makeScale(r, 1, r).setPosition(x, 0.025, y);
      this.shadows.setMatrixAt(sh++, this.m4);
    };
    let pools = 0;
    const pool = (x: number, y: number, r: number, rot: number) => {
      if (settings.gore === 'aus' || pools >= this.pools.instanceMatrix.count) return;
      this.m4.makeRotationY(rot).scale(new THREE.Vector3(r, 1, r * 0.8)).setPosition(x, 0.018, y);
      this.pools.setMatrixAt(pools, this.m4);
      this.pools.setColorAt(pools, this.c3.set('#4a0303'));
      pools++;
    };
    for (const z of this.visible) {
      const lk = this.looks(z.look);
      if (z.burnt) { lk.shirt = '#1e1a18'; lk.pants = '#1a1816'; lk.skin = '#3a2e28'; lk.hair = 'bald'; }
      if (z.dead) {
        // four ways to go down: sideways, flat on the face, thrown on the back, or to the knees first
        const variant = ((z.look >> 4) + (z.hits ?? 0)) % 4;
        const wounds = this.zombieWounds(z.look, z.hits ?? 0);
        const base = { ...lk, phase: 0, moving: false, zombie: true, headless: z.headless, wounds };
        if (variant === 0 || lk.crawl) {
          const fall = Math.min(1, z.deadT / 0.45);
          this.person('z', z.x, z.y, z.angle, { ...base, fall: fall * fall, fallDir: z.fallDir });
        } else if (variant === 1) {
          const k = Math.min(1, z.deadT / 0.5);
          this.person('z', z.x, z.y, z.angle, { ...base, prone: k * k, hit: z.deadT < 0.15 ? 0.6 : 0 });
        } else if (variant === 2) {
          // knocked backwards a step, then down
          const k = Math.min(1, z.deadT / 0.4);
          const back = Math.min(1, z.deadT / 0.3) * 0.35;
          this.person('z', z.x - Math.cos(z.angle) * back, z.y - Math.sin(z.angle) * back, z.angle, { ...base, prone: -k * k, lunge: -0.4 * (1 - k) });
        } else {
          const kn = Math.min(1, z.deadT / 0.5);
          const k = Math.max(0, Math.min(1, (z.deadT - 0.55) / 0.45));
          this.person('z', z.x, z.y, z.angle, { ...base, kneel: kn, prone: k * k });
        }
        pool(z.x + Math.cos(z.angle) * 0.2, z.y + Math.sin(z.angle) * 0.2, Math.min(1.6, 0.4 + z.deadT * 0.35) * (settings.gore === 'extrem' ? 1.3 : 1), z.look);
        continue;
      }
      const down = z.down && z.down > 0 ? Math.min(1, z.down / 0.55) : 0;
      if (z.armOff) lk.oneArm = true;
      this.person('z', z.x, z.y, z.angle, {
        ...lk, phase: z.anim * (lk.crawl ? 2 : 3.2), moving: z.state !== 'idle' && !down && !z.eat, zombie: true, headless: z.headless, wounds: this.zombieWounds(z.look, z.hits ?? 0),
        hit: z.hitT > 0 ? 0.6 : 0, lunge: z.lunge > 0 ? Math.sin((z.lunge / 0.3) * Math.PI) * 0.35 : z.hitT > 0 ? -0.45 * (z.hitT / 0.15) : 0,
        prone: down ? down * down * (3 - 2 * down) : 0, kneel: z.eat ? 1 : 0, eat: !!z.eat, crawl: lk.crawl && !down,
      });
      blobAt(z.x, z.y, 0.75);
    }
    // the dead lying in the streets
    for (const ch of this.chunks.values())
      for (const c of ch.corpses) {
        if (Math.abs(c.x - p.x) > 26 || Math.abs(c.y - p.y) > 26) continue;
        const lk = this.looks(c.look);
        this.person('z', c.x, c.y, c.a, { ...lk, skin: '#d0c4b4', phase: 0, moving: false, zombie: false, fall: 1, fallDir: c.look % 2 ? 1 : -1 });
      }
    this.pools.count = pools;
    this.pools.instanceMatrix.needsUpdate = true;
    // crows pecking on the ground, or scattering into the sky
    let bn = 0;
    for (const c of game.crows) {
      if (Math.abs(c.x - p.x) > 28 || Math.abs(c.y - p.y) > 28) continue;
      for (const bd of c.birds) {
        if (bn >= 260) break;
        let x = c.x + bd.ox, y = c.y + bd.oy, h = 0, rot = bd.ph, flap = 1;
        if (c.up > 0) {
          const k = c.up;
          x += Math.cos(bd.ph) * k * 2.5; y += Math.sin(bd.ph) * k * 2.5;
          h = Math.min(12, k * 3 + Math.sin(k * 4 + bd.ph) * 0.3);
          rot = bd.ph;
          flap = 0.4 + Math.abs(Math.sin(this.time * 18 + bd.ph)) * 1.2;
        } else {
          h = Math.max(0, Math.sin(this.time * 3 + bd.ph * 5)) * 0.06;
          rot = bd.ph + Math.sin(this.time * 0.7 + bd.ph) * 0.8;
        }
        this.m4.makeRotationY(-rot).multiply(this.mT.makeScale(2.2, 2.2, 2.2 * flap)).setPosition(x, h, y);
        this.crowMesh.setMatrixAt(bn++, this.m4);
      }
    }
    this.crowMesh.count = bn;
    this.crowMesh.instanceMatrix.needsUpdate = true;
    // potato plants: little mounds that grow green, then flower when ripe
    let cn = 0;
    for (const c of game.crops) {
      if (cn >= 240 || Math.abs(c.x - p.x) > 26 || Math.abs(c.y - p.y) > 26) continue;
      const grow = Math.min(1, (game.time - c.at) / 60 / 48);
      const sz = 0.25 + grow * 0.85;
      for (const [ox, oz] of [[0.3, 0.3], [0.7, 0.35], [0.5, 0.72]]) {
        if (cn >= 240) break;
        this.m4.makeScale(sz, sz * (0.6 + grow * 0.6), sz).setPosition(c.x + ox, 0, c.y + oz);
        this.cropMesh.setMatrixAt(cn, this.m4);
        this.cropMesh.setColorAt(cn++, this.c3.set(grow >= 1 ? '#8ac03a' : grow > 0.4 ? '#4a8a2a' : '#6a5a3a'));
      }
    }
    this.cropMesh.count = cn;
    this.cropMesh.instanceMatrix.needsUpdate = true;
    if (this.cropMesh.instanceColor) this.cropMesh.instanceColor.needsUpdate = true;
    // bottles and clocks flying, clocks ringing on the ground
    let tn = 0;
    for (const q of game.projectiles) {
      if (tn >= 30) break;
      const f = Math.min(1, q.t / q.dur);
      const h = 1.3 + Math.sin(f * Math.PI) * 2.2 - f * 1.2;
      this.m4.makeRotationY(this.time * 12).multiply(this.mT.makeRotationZ(this.time * 9)).scale(new THREE.Vector3(0.12, 0.26, 0.12)).setPosition(q.x, h, q.y);
      this.things.setMatrixAt(tn, this.m4);
      this.things.setColorAt(tn++, this.c3.set(q.id === 'molotow' ? '#6a8a4a' : q.id === 'granate' ? '#3a4820' : '#c0392b'));
    }
    for (const c of game.campfires) {
      for (const rot of [0.4, -0.5, 1.6]) {
        if (tn >= 30) break;
        this.m4.makeRotationY(rot).scale(new THREE.Vector3(0.7, 0.1, 0.12)).setPosition(c.x, 0.06, c.y);
        this.things.setMatrixAt(tn, this.m4);
        this.things.setColorAt(tn++, this.c3.set('#4a2e18'));
      }
    }
    for (const sp of game.spits) {
      if (tn >= 30) break;
      const f = Math.min(1, sp.t / sp.dur);
      this.m4.makeScale(0.14, 0.14, 0.14).setPosition(sp.x, 1.3 + Math.sin(f * Math.PI) * 0.7 - f * 1.2, sp.y);
      this.things.setMatrixAt(tn, this.m4);
      this.things.setColorAt(tn++, this.c3.set('#9ac21a'));
    }
    for (const f of game.fuses) {
      if (tn >= 30) break;
      this.m4.makeScale(0.16, 0.16, 0.16).setPosition(f.x, 0.08, f.y);
      this.things.setMatrixAt(tn, this.m4);
      this.things.setColorAt(tn++, this.c3.set(Math.floor(this.time * 8) % 2 ? '#ff3020' : '#3a4820'));
    }
    for (const a of game.alarms) {
      if (tn >= 30) break;
      const shake = Math.sin(this.time * 60) * 0.04;
      this.m4.makeRotationY(shake * 3).scale(new THREE.Vector3(0.2, 0.18, 0.1)).setPosition(a.x + shake, 0.1, a.y);
      this.things.setMatrixAt(tn, this.m4);
      this.things.setColorAt(tn++, this.c3.set(Math.floor(this.time * 4) % 2 ? '#ff3a2a' : '#c0392b'));
    }
    this.things.count = tn;
    this.things.instanceMatrix.needsUpdate = true;
    if (this.things.instanceColor) this.things.instanceColor.needsUpdate = true;
    // doors knocked flat into the room
    const fd = game.fallenDoors;
    this.doors.count = Math.min(fd.length, 40);
    for (let k = 0; k < this.doors.count; k++) {
      const d = fd[fd.length - 1 - k];
      this.m4.makeRotationY(-d.a).scale(new THREE.Vector3(1.45, 0.07, 0.8)).setPosition(d.x + Math.cos(d.a) * 0.25, 0.04, d.y + Math.sin(d.a) * 0.25);
      this.doors.setMatrixAt(k, this.m4);
      this.doors.setColorAt(k, this.c3.set('#6b4423'));
    }
    this.doors.instanceMatrix.needsUpdate = true;
    if (this.doors.instanceColor) this.doors.instanceColor.needsUpdate = true;
    if (this.pools.instanceColor) this.pools.instanceColor.needsUpdate = true;
    // the player, and the weapon in hand
    const wid = p.weapon ? p.weapon.id : '';
    // Mirek the trader
    const tr = game.trader;
    if (tr && Math.abs(tr.x - p.x) < 30 && Math.abs(tr.y - p.y) < 30) {
      this.person('p', tr.x, tr.y, tr.a, {
        shirt: '#5a4a3a', pants: '#3a3a40', skin: '#d8b090', hair: '#3a4a2a', hairStyle: 'muetze', beard: '#b8b4ac',
        phase: 0, moving: false, zombie: false, weapon: true, swing: 0,
      });
      blobAt(tr.x, tr.y, 0.8);
    }
    // other survivors, alive or dead
    for (const sv of game.survivors.list) {
      if (Math.abs(sv.x - p.x) > 30 || Math.abs(sv.y - p.y) > 30) continue;
      this.person('p', sv.x, sv.y, sv.a, {
        shirt: sv.look.shirt, pants: sv.look.pants, skin: sv.look.skin, hair: sv.look.hair, hairStyle: sv.look.hairStyle, beard: sv.look.beard,
        vest: sv.look.vest ? { color: sv.look.vest, plates: 1 } : null,
        phase: sv.anim, moving: sv.moving && !sv.dead, zombie: false, weapon: true, hit: sv.hitT > 0 ? 0.5 : 0,
        attack: sv.swing > 0 ? { kind: 'schwung', u: 1 - sv.swing / 0.4 } : undefined,
        prone: sv.dead ? -Math.min(1, sv.deadT / 0.6) : 0,
        hurt: sv.hp < 35 && !sv.dead ? 0.6 : 0,
      });
      blobAt(sv.x, sv.y, 0.8);
    }
    if (this.showPlayer && !game.driving) {
      const melee = !(wid && ITEMS[wid].kind === 'gun');
      const swing = 0;
      const attack = p.swing > 0 && melee && p.swingKind ? { kind: p.swingKind, u: 1 - p.swing / (p.swingMax ?? 0.25) } : undefined;
      let prone = 0, kneel = 0, fall = 0;
      if (game.over) {
        const t = game.deathT;
        if (game.deathKind === 'zusammenbruch') { kneel = Math.min(1, t / 0.7); const k = Math.max(0, Math.min(1, (t - 0.7) / 0.6)); prone = k * k; }
        else if (game.deathKind === 'umgerissen') { const k = Math.min(1, t / 0.45); fall = k * k; }
        else { const k = Math.min(1, t / 0.6); prone = -k * k; }
      }
      this.person('p', p.x, p.y, p.angle, {
        attack, prone, kneel, fall, fallDir: game.deathDir, climb: game.climb ? Math.min(1, game.climb.t / game.climb.dur) : undefined,
        shirt: this.bloodied(p.worn?.jacke ? ITEMS[p.worn.jacke.id].color ?? character.shirt : character.shirt, p.hp), pants: this.bloodied(p.worn?.hose ? ITEMS[p.worn.hose.id].color ?? character.pants : character.pants, p.hp + 25), skin: character.skin,
        hair: character.hair === 'glatze' ? 'bald' : character.hairColor, hairStyle: character.hair,
        beard: character.beard === 'vollbart' ? character.hairColor : undefined, bag: p.bag ? p.bag.id : null,
        vest: p.worn?.weste ? { color: ITEMS[p.worn.weste.id].color ?? '#333', plates: p.worn.weste.plates?.length ?? 0 } : null,
        ...(p.worn?.kopf ? { hair: ITEMS[p.worn.kopf.id].color ?? '#222', hairStyle: 'muetze' } : {}),
        phase: p.anim * 2.2, moving: p.moving, zombie: false,
        hit: p.hurtT > 0.2 ? 0.5 : 0, weapon: !!wid, swing, recoil: p.muzzle > 0,
        lunge: p.hurtT > 0 && !game.over ? -0.32 * (p.hurtT / 0.35) : 0,
        hurt: p.hp < 40 ? (40 - p.hp) / 40 : 0, wounds: p.wounds,
      });
      blobAt(p.x, p.y, 0.8);
      // a pale arc follows the blade through the air
      if (attack && attack.kind !== 'stich' && settings.shake !== false) {
        const u = attack.u;
        const mat = this.trail.material as THREE.MeshBasicMaterial;
        mat.opacity = Math.max(0, Math.sin(Math.min(1, u * 1.4) * Math.PI)) * 0.22;
        this.trail.visible = mat.opacity > 0.01;
        this.trail.position.set(p.x, attack.kind === 'hieb' ? 1.25 : 0.95, p.y);
        this.trail.rotation.set(attack.kind === 'hieb' ? 0.5 : 0, -p.angle + (0.5 - u) * 1.4, 0);
      } else this.trail.visible = false;
      this.updateWeapon(wid, this.mHand, swing, p.muzzle > 0);
    } else { this.weapon.visible = false; this.trail.visible = false; }
    for (const rig of ['p', 'z'] as Rig[])
      for (const k of PART_NAMES) {
        const m = this.parts[rig][k];
        m.count = this.counts[rig][k];
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
    this.shadows.count = sh;
    this.shadows.instanceMatrix.needsUpdate = true;
  }

  private updateWeapon(id: string, torso: THREE.Matrix4, swing: number, muzzle: boolean) {
    if (!id) { this.weapon.visible = false; return; }
    if (id !== this.weaponId) {
      this.weaponId = id;
      const d = ITEMS[id];
      const b = new Batch();
      const len = d.kind === 'gun' ? (id === 'flinte' ? 0.9 : 0.35) : Math.min(1.2, (d.reach ?? 1) * 0.85);
      const wood = ['axt', 'schaufel', 'schlaeger', 'hammer', 'nagelschlaeger', 'speer'].includes(id);
      if (id !== 'bogen') b.box(-0.08, -0.03, -0.03, len, 0.03, 0.03, d.kind === 'gun' ? '#222222' : wood ? '#8a6038' : '#a8aeb4');
      if (id === 'axt') b.box(len - 0.12, -0.02, -0.18, len, 0.02, 0.05, '#c0c6cb');
      if (id === 'schaufel') b.box(len - 0.05, -0.12, -0.1, len + 0.25, 0.02, 0.1, '#8a9096');
      if (id === 'hammer') b.box(len - 0.06, -0.06, -0.1, len + 0.04, 0.06, 0.1, '#555555');
      if (id === 'schlaeger' || id === 'nagelschlaeger') b.box(len * 0.55, -0.055, -0.055, len, 0.055, 0.055, '#9a6a40');
      if (id === 'nagelschlaeger') for (let k = 0; k < 6; k++) { const x0 = len * (0.62 + k * 0.06); const up = k % 2 ? 1 : -1; b.box(x0, up > 0 ? 0.05 : -0.1, -0.01, x0 + 0.015, up > 0 ? 0.1 : -0.05, 0.01, '#c8ccd0'); }
      if (id === 'speer') b.box(len, -0.03, -0.012, len + 0.22, 0.03, 0.012, '#d0d4d8');
      if (id === 'bogen') { b.add(new THREE.TorusGeometry(0.45, 0.02, 4, 12, Math.PI * 0.9).rotateZ(Math.PI * 0.55).translate(0.1, 0, 0), col('#8a5a2a')); b.box(0.12, -0.42, -0.005, 0.13, 0.42, 0.005, '#e8e4d8'); }
      if (id === 'machete') b.box(0.1, -0.06, -0.01, len, 0.04, 0.01, '#c8ccd0');
      if (id === 'pfanne') b.add(new THREE.CylinderGeometry(0.17, 0.15, 0.05, 12).rotateX(Math.PI / 2).translate(len + 0.12, 0, 0), col('#2a2a2e'));
      if (d.kind === 'gun' && id !== 'bogen') b.box(0.02, -0.15, -0.03, 0.1, 0, 0.03, '#222222');
      const mesh = b.mesh(this.mat.prop);
      this.weapon.geometry.dispose();
      this.weapon.geometry = mesh ? mesh.geometry : new THREE.BufferGeometry();
    }
    this.weapon.visible = true;
    this.weapon.matrixAutoUpdate = false;
    // the weapon continues the line of the forearm, out of the right hand
    const local = new THREE.Matrix4().makeRotationZ(-Math.PI / 2).setPosition(0, -0.02, 0);
    this.weapon.matrix.multiplyMatrices(torso, local);
    void swing;
    this.weapon.matrixWorldNeedsUpdate = true;
    void muzzle;
  }

  // ------------------------------------------------------------------ blood

  private addDecal(d: { x: number; y: number; r: number; a: number; kind: string; seed: number }) {
    if (d.kind !== 'shell' && d.kind !== 'scorch' && d.kind !== 'fuel' && d.kind !== 'acid' && settings.gore === 'aus') return;
    const i = this.decalNext;
    this.decalNext = (this.decalNext + 1) % this.decals.instanceMatrix.count;
    const s = d.kind === 'shell' ? 0.08 : d.kind === 'drip' ? Math.max(0.12, d.r * 2.5) : d.r * 3.2;
    this.m4.makeRotationY(d.a + d.seed).scale(new THREE.Vector3(s, 1, s)).setPosition(d.x, 0.015 + (i % 7) * 0.0006, d.y);
    this.decals.setMatrixAt(i, this.m4);
    this.decals.setColorAt(i, this.c3.set(d.kind === 'shell' ? '#c9a227' : d.kind === 'scorch' ? '#14110e' : d.kind === 'fuel' ? '#3a3630' : d.kind === 'acid' ? '#6a8a1a' : d.seed % 2 ? '#5a0505' : '#760a0a'));
    this.decals.count = Math.max(this.decals.count, i + 1);
    this.decals.instanceMatrix.needsUpdate = true;
    if (this.decals.instanceColor) this.decals.instanceColor.needsUpdate = true;
  }

  /** flying blood drops, gibs, heads, splinters and the body parts lying around */
  private updateGore() {
    const game = this.game;
    let n = 0;
    const cap = this.bits.instanceMatrix.count;
    const put = (x: number, y: number, h: number, sx: number, sy: number, sz: number, rot: number, color: string) => {
      if (n >= cap) return;
      this.m4.makeRotationY(rot).scale(new THREE.Vector3(sx, sy, sz)).setPosition(x, h, y);
      this.bits.setMatrixAt(n, this.m4);
      this.bits.setColorAt(n, this.c3.set(color));
      n++;
    };
    for (const q of game.particles) {
      const h = q.z / 32;
      const s = q.size / 32;
      switch (q.kind) {
        case 'blood': put(q.x, q.y, h + 0.1, s * 1.4, s * 1.4, s * 1.4, 0, q.color); break;
        case 'head': {
          const lk = this.looks(q.look ?? 0);
          put(q.x, q.y, h + 0.15, 0.3, 0.3, 0.3, q.rot, lk.skin);
          put(q.x, q.y, h + 0.3, 0.3, 0.08, 0.3, q.rot, lk.hair);
          break;
        }
        case 'smoke': case 'dust': put(q.x, q.y, h + 0.1, s * 2, s * 2, s * 2, q.rot, q.kind === 'smoke' ? '#bbbbbb' : '#b0a080'); break;
        default: put(q.x, q.y, h + 0.05, s * 2.2, s * 1.2, s * 1.6, q.rot, q.color);
      }
    }
    for (const pr of game.props) {
      if (pr.kind === 'head') {
        const lk = this.looks(pr.look);
        put(pr.x, pr.y, 0.15, 0.3, 0.3, 0.3, pr.rot, lk.skin);
        put(pr.x, pr.y, 0.3, 0.3, 0.08, 0.3, pr.rot, lk.hair);
      } else put(pr.x, pr.y, 0.04, pr.size / 14, 0.07, pr.size / 22, pr.rot, pr.color);
    }
    this.bits.count = n;
    this.bits.instanceMatrix.needsUpdate = true;
    if (this.bits.instanceColor) this.bits.instanceColor.needsUpdate = true;
  }

  // ------------------------------------------------------------------ 2D overlay: hurt, screen blood, joystick

  private drawOverlay(input: Input) {
    const ctx = this.fctx;
    const game = this.game;
    const p = game.player;
    const dpr = this.fx.width / Math.max(1, this.cssW);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.fx.width, this.fx.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const W = this.cssW, H = this.cssH;
    if (quality().post) {
      const v = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) * 0.6);
      v.addColorStop(0, 'rgba(0,0,0,0)');
      v.addColorStop(1, 'rgba(0,0,0,0.45)');
      ctx.fillStyle = v;
      ctx.fillRect(0, 0, W, H);
    }
    if (this.showPlayer && (p.hurtT > 0 || p.hp < 30)) {
      const a = Math.max(p.hurtT * 1.4, p.hp < 30 ? 0.25 + Math.sin(this.time * 6) * 0.1 : 0);
      const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.7);
      g.addColorStop(0, 'rgba(120,0,0,0)');
      g.addColorStop(1, `rgba(140,0,0,${Math.min(0.7, a)})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
    // fever: a sick green edge that pulses
    if (this.showPlayer && p.infected && (game.time - p.infectedAt) / 60 > 4) {
      const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.25, W / 2, H / 2, Math.max(W, H) * 0.7);
      g.addColorStop(0, 'rgba(60,90,20,0)');
      g.addColorStop(1, `rgba(70,100,20,${0.22 + Math.sin(this.time * 1.5) * 0.08})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
    // lightning
    if (game.lightning > 0.01) {
      ctx.fillStyle = `rgba(220,230,255,${game.lightning * 0.55})`;
      ctx.fillRect(0, 0, W, H);
    }
    if (game.screenBlood.length && settings.gore !== 'aus') {
      const S = Math.min(W, H);
      for (const b of game.screenBlood) {
        const a = Math.min(1, b.t / 1.2);
        let s = b.seed || 1;
        const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
        const X = b.x * W, Y = b.y * H, R = b.r * S;
        ctx.fillStyle = `rgba(110,0,0,${0.7 * a})`;
        ctx.beginPath();
        for (let k = 0; k <= 12; k++) {
          const ang = (k / 12) * Math.PI * 2, rr = R * (0.55 + rnd() * 0.6);
          if (k) ctx.lineTo(X + Math.cos(ang) * rr, Y + Math.sin(ang) * rr); else ctx.moveTo(X + Math.cos(ang) * rr, Y + Math.sin(ang) * rr);
        }
        ctx.fill();
        const drip = (2.5 - b.t) * R * 0.9;
        ctx.fillRect(X - 1.5, Y, 3, drip);
      }
    }
    if (input.joy) {
      const j = input.joy;
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(j.ox, j.oy, input.joyRadius, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      const dx = j.x - j.ox, dy = j.y - j.oy, d = Math.hypot(dx, dy), m = Math.min(d, input.joyRadius);
      ctx.beginPath(); ctx.arc(j.ox + (d ? (dx / d) * m : 0), j.oy + (d ? (dy / d) * m : 0), 26, 0, Math.PI * 2); ctx.fill();
    }
    // a progress bar while barricading
    if (game.busy && this.showPlayer) {
      const ps = this.playerScreen();
      const f = game.busy.t / game.busy.total;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(ps.x - 20, ps.y - 40, 40, 6);
      ctx.fillStyle = '#f2c94c';
      ctx.fillRect(ps.x - 20, ps.y - 40, 40 * f, 6);
    }
  }
}
