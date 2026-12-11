import './style.css';
import { Game, hasSave, clearSave } from './game';
import { Input } from './input';
import { Renderer } from './render';
import { UI } from './ui';
import { Menu } from './menu';
import { playIntro } from './intro';
import { trackFrame, currentLevel, LEVEL_NAMES } from './quality';
import { settings, onSettingsChange, GameOptions, DEFAULT_OPTIONS } from './settings';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const $ = (id: string) => document.getElementById(id)!;

let game: Game | null = null;
let renderer: Renderer | null = null;
let ui: UI | null = null;
const input = new Input(canvas, (sx, sy) => renderer?.aimAt(sx, sy) ?? 0);

function start(g: Game) {
  ui?.destroy();
  game = g;
  (window as unknown as { __game: Game }).__game = g; // handy for debugging in the console
  renderer?.stopWatching();
  renderer = new Renderer(canvas, g);
  ui = new UI(g, input, renderer);
  ui.onQuit = showTitle;
  g.onDeath = () => {
    const days = Math.floor(g.time / 60 / 24), hours = Math.floor((g.time / 60) % 24);
    $('death-text').innerHTML =
      `Du hast <b>${days} Tage und ${hours} Stunden</b> auf der Insel Nadeschda überlebt.<br>` +
      `Todesursache: <b>${g.deathCause}</b> · Getötete Zombies: <b>${g.player.kills}</b><br>` +
      `<small>Insel-Nummer ${g.world.seed}</small>`;
    lastOpts = g.opts;
    setTimeout(() => { $('death').hidden = false; }, 1200);
  };
  $('title').hidden = true;
  $('death').hidden = true;
  input.releaseAll();
  tryFullscreen();
}

function showTitle() {
  ui?.destroy();
  ui = null;
  game = null;
  renderer?.stopWatching();
  renderer = new Renderer(canvas, backdrop);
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

// a living island behind the title screen
const backdrop = new Game(20261210);
renderer = new Renderer(canvas, backdrop);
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
function loop(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  fpsT += now - last;
  fpsN++;
  if (game) trackFrame(dt);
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
