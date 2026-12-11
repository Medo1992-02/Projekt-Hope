import './style.css';
import { Game, hasSave, clearSave } from './game';
import { Input } from './input';
import { Renderer } from './render';
import { UI } from './ui';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const $ = (id: string) => document.getElementById(id)!;

let game: Game | null = null;
let renderer: Renderer | null = null;
let ui: UI | null = null;
const input = new Input(canvas, () => renderer?.playerScreen() ?? { x: innerWidth / 2, y: innerHeight / 2 });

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
      `Todesursache: <b>${g.deathCause}</b> · Getötete Zombies: <b>${g.player.kills}</b>`;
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
  $('title').hidden = false;
  $('btn-continue').hidden = !hasSave();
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

let confirmNew = false;
$('btn-new').onclick = () => {
  // ask once inside the page (browser dialogs are blocked in some embeds)
  if (hasSave() && !confirmNew) {
    confirmNew = true;
    $('btn-new').textContent = 'Wirklich? Dein Spielstand wird gelöscht';
    setTimeout(() => { confirmNew = false; $('btn-new').textContent = 'Neues Spiel'; }, 4000);
    return;
  }
  confirmNew = false;
  $('btn-new').textContent = 'Neues Spiel';
  clearSave();
  start(new Game((Math.random() * 1e9) | 0));
};
$('btn-continue').onclick = () => {
  const g = Game.load();
  if (g) start(g);
  else { clearSave(); $('btn-continue').hidden = true; }
};
$('btn-again').onclick = () => start(new Game((Math.random() * 1e9) | 0));
$('btn-continue').hidden = !hasSave();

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
function loop(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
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
