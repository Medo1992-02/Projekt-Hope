import './style.css';
import { Game, hasSave, clearSave } from './game';
import { Input } from './input';
import { Renderer } from './render';
import { Renderer3D, webglAvailable } from './render3d';
import { UI } from './ui';
import { icon } from './icons';
import { ACHIEVEMENTS } from './progress';
import { Menu } from './menu';
import { playIntro } from './intro';
import { unlockAudio, play, setVolume, updateAmbience, updateMusic } from './audio';
import { hash2 } from './rng';
import { O } from './world';
import { trackFrame, currentLevel, LEVEL_NAMES } from './quality';
import { settings, onSettingsChange, GameOptions, DEFAULT_OPTIONS } from './settings';

// pixel icons in the static HTML
document.querySelectorAll<HTMLElement>('[data-ic]').forEach((e) => { e.innerHTML = icon(e.dataset.ic!); });
// a soft click for buttons in menus and windows
document.addEventListener('pointerdown', (e) => {
  const b = (e.target as HTMLElement).closest('button, .seg-btn, .menu-btn, .tab, .cat');
  if (b && b.closest('#title, #panel, #death')) play('ui');
}, true);

const canvas = document.getElementById('game') as HTMLCanvasElement;
const $ = (id: string) => document.getElementById(id)!;

let game: Game | null = null;
let renderer: Renderer | Renderer3D | null = null;
// 3D unless this device cannot do WebGL or the player chose the classic 2D view
const use3D = settings.style === '3d' && webglAvailable();
document.body.classList.toggle('view-3d', use3D);
const makeRenderer = (g: Game) => (use3D ? new Renderer3D(canvas, g) : new Renderer(canvas, g));
let ui: UI | null = null;
const input = new Input(canvas, (sx, sy) => renderer?.aimAt(sx, sy) ?? 0);

function start(g: Game) {
  ui?.destroy();
  game = g;
  (window as unknown as { __game: Game }).__game = g; // handy for debugging in the console
  renderer?.stopWatching();
  renderer = makeRenderer(g);
  (window as unknown as { __renderer: unknown }).__renderer = renderer;
  ui = new UI(g, input, renderer);
  g.onSound = (name, x, y) => {
    const p = g.player;
    const dx = x - p.x, dy = y - p.y;
    // screen right is the world direction (1, -1)
    play(name as Parameters<typeof play>[0], Math.hypot(dx, dy), ((dx - dy) / Math.SQRT2) / 8);
  };
  ui.onQuit = showTitle;
  g.onDeath = () => {
    const days = Math.floor(g.time / 60 / 24), hours = Math.floor((g.time / 60) % 24);
    $('end-title').textContent = 'DIE HOFFNUNG IST GESTORBEN';
    $('death').classList.remove('won');
    $('death-text').innerHTML =
      `Du hast <b>${days} Tage und ${hours} Stunden</b> auf der Insel Nadeschda überlebt.<br>` +
      `Todesursache: <b>${g.deathCause}</b><br><small>Insel-Nummer ${g.world.seed}</small>`;
    $('end-stats').innerHTML = endStats(g);
    lastOpts = g.opts;
    setTimeout(() => { $("death").hidden = false; }, 4200);
  };
  g.onWin = () => {
    const days = Math.floor(g.time / 60 / 24), hours = Math.floor((g.time / 60) % 24);
    $('end-title').textContent = 'GERETTET!';
    $('death').classList.add('won');
    $('death-text').innerHTML = `${g.winText}<br>Du hast <b>${days} Tage und ${hours} Stunden</b> auf der Insel Nadeschda überlebt.<br><small>Insel-Nummer ${g.world.seed}</small>`;
    $('end-stats').innerHTML = endStats(g);
    lastOpts = g.opts;
    play('achieve');
    setTimeout(() => { $("death").hidden = false; }, 1500);
  };
  $('title').hidden = true;
  $('death').hidden = true;
  input.releaseAll();
  tryFullscreen();
}

/** the numbers of a run and the achievements earned in it */
function endStats(g: Game) {
  const s = g.stats;
  const km = (s.distance / 1000).toFixed(1).replace('.', ',');
  const cells: [string, string | number][] = [
    ['Zombies erledigt', s.kills], ['Köpfe ab', s.decaps], ['Verbrannt', s.fireKills], ['Schüsse', s.shots],
    ['Durchsucht', s.searched], ['Gebaut', s.crafted], ['Bretter genagelt', s.barricades], ['Gelaufen', `${km} km`],
  ];
  const ach = [...g.achieved].map((id) => ACHIEVEMENTS.find((a) => a.id === id)?.name).filter(Boolean);
  return cells.map(([k, v]) => `<div class="st"><span>${k}</span><b>${v}</b></div>`).join('') +
    (ach.length ? `<div class="ach">${ach.map((n) => `<span>${icon('pokal')}${n}</span>`).join('')}</div>` : '');
}

function showTitle() {
  ui?.destroy();
  ui = null;
  game = null;
  renderer?.stopWatching();
  renderer = makeRenderer(backdrop);
  renderer.showPlayer = false;
  menu.show();
}

function tryFullscreen() {
  // real fullscreen on Android; on iPhone use "Zum Home-Bildschirm"
  const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
  if (!matchMedia('(pointer: coarse)').matches || document.fullscreenElement) return;
  try {
    if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
    else el.webkitRequestFullscreen?.();
  } catch { /* not allowed here */ }
}

let lastOpts: GameOptions = DEFAULT_OPTIONS;
const newGame = (opts: GameOptions, seed = (Math.random() * 1e9) | 0) => {
  clearSave();
  lastOpts = opts;
  start(new Game(seed, opts));
};
const menu = new Menu($('title'), {
  hasSave,
  onContinue: () => {
    const g = Game.load();
    if (g) start(g);
    else { clearSave(); menu.show(); }
  },
  onStart: (opts, seed) => newGame(opts, seed),
});
$('btn-again').onclick = () => newGame(lastOpts);
$('btn-menu').onclick = () => { $('death').hidden = true; showTitle(); };

// settings that live in the page itself (button size, left-handed, ...)
const applyBodySettings = () => {
  document.body.classList.toggle('lefty', settings.leftHanded);
  document.body.dataset.buttons = settings.buttons;
  document.body.classList.toggle('no-hints', !settings.hints);
  $('fps').hidden = !settings.fps;
};
applyBodySettings();
onSettingsChange(applyBodySettings);
onSettingsChange(setVolume);
// sound may only start after the first tap or key
window.addEventListener('pointerdown', unlockAudio);
window.addEventListener('keydown', unlockAudio);
onSettingsChange(() => {
  if ((settings.style === '3d') !== use3D && (settings.style === '2d' || webglAvailable())) {
    game?.save();
    location.reload();
  }
});

// a living island behind the title screen
const backdrop = new Game(20261210);
renderer = makeRenderer(backdrop);
renderer.showPlayer = false;

// iPhones report the new size a moment after turning, so measure again a bit later
const remeasure = () => {
  renderer?.resize();
  setTimeout(() => renderer?.resize(), 150);
  setTimeout(() => renderer?.resize(), 500);
};
window.addEventListener('resize', remeasure);
window.addEventListener('orientationchange', remeasure);
window.visualViewport?.addEventListener('resize', remeasure);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) game?.save();
});
window.addEventListener('pagehide', () => game?.save());

let last = performance.now();
let titleT = 0;
let fpsT = 0, fpsN = 0;
let ambienceT = 0;
function loop(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  fpsT += now - last;
  fpsN++;
  if (game) trackFrame(dt);
  ambienceT -= dt;
  if (ambienceT <= 0) {
    ambienceT = 0.25;
    if (game) {
      // is something burning close by?
      const w = game.world, p = game.player;
      let fire = 0;
      for (let y = Math.floor(p.y) - 6; y <= p.y + 6; y++)
        for (let x = Math.floor(p.x) - 6; x <= p.x + 6; x++) {
          const o = w.o(x, y);
          const burning = (o === O.CAR && hash2(x, y, w.seed + 99) < 0.22) || (o === O.BARREL && hash2(x, y, w.seed + 55) < 0.3);
          if (burning) fire = Math.max(fire, 1 - Math.hypot(x - p.x, y - p.y) / 7);
        }
      for (const f of [...game.fires, ...game.campfires]) fire = Math.max(fire, 1 - Math.hypot(f.x - p.x, f.y - p.y) / 8);
      updateAmbience({ rain: game.rain, night: game.darkness(), fire, indoors: game.playerBuilding() >= 0, menu: false, heart: game.player.hp > 0 && game.player.hp < 35 ? 1 - game.player.hp / 35 : 0 });
      const hunted = game.zombies.some((z) => !z.dead && z.state === 'chase' && Math.hypot(z.x - game!.player.x, z.y - game!.player.y) < 14);
      updateMusic(game.over ? 'none' : hunted || game.story.bloodMoon ? 'danger' : game.darkness() > 0.5 ? 'night' : 'day');
    } else { updateAmbience({ rain: 0, night: 0.6, fire: 0, indoors: false, menu: true }); updateMusic(document.getElementById('intro') ? 'none' : 'menu'); }
  }
  if (fpsT > 500) {
    if (settings.fps) $('fps').textContent = `${Math.round((fpsN * 1000) / fpsT)} FPS · ${LEVEL_NAMES[currentLevel()]}`;
    fpsT = 0; fpsN = 0;
  }
  last = now;
  input.update();
  if (game && renderer && ui) {
    ui.handleInput();
    if (!ui.isPaused() && !game.over) game.update(dt, input);
    renderer.draw(input, dt);
    ui.update(dt);
  } else if (renderer) {
    // slow pan over the island on the title screen
    titleT += dt;
    const s = backdrop.world.settlements[0];
    backdrop.player.x = s.x + Math.cos(titleT * 0.05) * 14;
    backdrop.player.y = s.y + Math.sin(titleT * 0.05) * 10;
    renderer.draw(input, dt);
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// the opening scene, once per visit
if (settings.intro) playIntro();
