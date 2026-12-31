import {
  RenderClock,
  SnapshotBuffer,
  applySafeAreaVars,
  bindSettings,
  createApp,
  createAudio,
  createBootProgress,
  createFrameMetrics,
  createLifecycle,
  createNetStatus,
  effectsVolume,
  graphicsPreset,
  jsHeapMb,
  matchmakingLabel,
  rememberGraphics,
  rememberedGraphics,
  round,
  safeArea,
  stickLook,
} from '@rally/game-kit';
import { rally, type MenuPlayer, type PlayerSettings } from '@rally/sdk';
import {
  ClientMessage,
  DT,
  OFF_SCALE,
  OGRE,
  PADS,
  PATCH_MS,
  POS_SCALE,
  laneAt,
  offerFor,
  type DevCommand,
  type FxBatch,
  type FxEvent,
  type KeepEnemyView,
  type KeepPlayerView,
  type KeepStateView,
} from '@rally/game-keep-server';
import { createControls } from './controls.ts';
import { createHud, esc, type MapDots } from './hud.ts';
import type { LocalMatch } from './local.ts';
import { applyLowFx } from './lowfx.ts';
import { loadKeepModels } from './models.ts';
import { connect, type Net } from './net.ts';
import { Predictor } from './predict.ts';
import { MatchResultView } from './result.ts';
import { createKeepScene, type EnemyView, type KeepScene } from './scene.ts';

const TELEMETRY_MS = 10_000;
/** Reconnection grace the room grants (RallyRoom.reconnectSeconds); reported to the host for "Rejoin match?". */
const RECONNECT_TTL_SEC = 60;
const PAD_NAMES = {
  archer: 'Archers',
  cannon: 'Cannon',
  frost: 'Frost',
  wall: 'Wall',
  mine: 'Gold mine',
  armoury: 'Armoury',
  keep: 'Mend the keep',
} as const;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const ui = {
  canvas: $<HTMLCanvasElement>('stage'),
  labels: $('labels'),
  stick: $('stick'),
  exit: $<HTMLButtonElement>('exit'),
  paused: $('paused'),
  loading: $('loading'),
  loadingBar: $('loading-bar'),
  loadingLabel: $('loading-label'),
  loadingDetail: $('loading-detail'),
};
const params = new URLSearchParams(location.search);
/** `?predict=0` draws your own player interpolated like everyone else's (to compare). */
const PREDICT = params.get('predict') !== '0';
/** Dev only: `?art=1` runs a whole night on this page (src/local.ts) for the store art. */
const ART = import.meta.env.DEV && params.has('art');
/** Dev only: `?lowfx=1` draws at most 15 fps at DPR 1, without MSAA, shadows or effects (the e2e; src/lowfx.ts). */
const LOWFX = import.meta.env.DEV && !ART && params.has('lowfx') && params.get('lowfx') !== '0';

const loader = createBootProgress({
  host: rally,
  veil: { root: ui.loading, bar: ui.loadingBar, label: ui.loadingLabel, detail: ui.loadingDetail },
  stages: [
    { id: 'start', label: 'Starting the game', weight: 1 },
    { id: 'models', label: 'Calling the knights', weight: 2 },
    { id: 'field', label: 'Raising the keep', weight: 1 },
    { id: 'match', label: 'Finding players', weight: 3 },
    { id: 'join', label: 'Joining the match', weight: 2 },
  ],
});
const bootStart = performance.now();

// --- engine, scene, HUD, input -----------------------------------------------------------------------
/** The game menu sets DPR, shadows and effects live; MSAA and clustered lighting are fixed at boot from last time. */
const FIXED_GRAPHICS = LOWFX || ART;
const bootGraphics = graphicsPreset(rememberedGraphics());
const { app, setMaxPixelRatio } = createApp({
  canvas: ui.canvas,
  antialias: bootGraphics.antialias,
  maxPixelRatio: bootGraphics.maxPixelRatio,
  ...(ART ? { maxPixelRatio: 3, antialias: true } : {}),
  ...(LOWFX ? { maxPixelRatio: 1, antialias: false } : {}),
});
if (LOWFX) applyLowFx(app);
else if (!FIXED_GRAPHICS && !bootGraphics.clusteredLighting) app.scene.clusteredLightingEnabled = false;
/** Made in boot(), once the models are in. */
let scene: KeepScene;
const hud = createHud(() => net?.start());
const controls = createControls(ui.canvas, ui.stick);
const audio = createAudio();
const metrics = createFrameMetrics(2000);
app.on('frameend', () => metrics.tick());

// --- netcode state -------------------------------------------------------------------------------------
let net: Net | null = null;
/** Matchmaking + socket join in flight (exit must wait for it, then leave, or the seat is held as a ghost). */
let joining: Promise<Net> | null = null;
let local: LocalMatch | null = null;
let localHold = false;
let me = '';
let readyMs = -1;
let exiting = false;
/** Everyone else: snapshots on the server's timeline, drawn 2–3 patch intervals behind (game-kit netclock.ts). */
const clock = new RenderClock({ intervalMs: PATCH_MS });
const remote = new SnapshotBuffer({
  fields: ['x', 'y', 'vx', 'vy'] as const,
  rates: { x: 'vx', y: 'vy' },
  extrapolateMs: PATCH_MS,
});
/** Enemies walk on rails: how far along, and how far to the side. */
const horde = new SnapshotBuffer({ fields: ['s', 'off'] as const });
/** What we last heard of every enemy still drawn (a beaten one stays until the render time gets there). */
const hordeInfo = new Map<string, KeepEnemyView>();
const predictor = new Predictor();
const results = new MatchResultView();
let lastResult: unknown = null;
let lastMatch = -1;
let lastPhase = '';
let lastWave = 0;
let lastCount = -1;
let built = 0;
/** Where we were drawn last. */
const own = { x: 0, y: 0 };
/** Where heroes and enemies were drawn last, for arrows between them. */
const drawnHeroes = new Map<string, { x: number; y: number }>();
const drawnEnemies = new Map<number, { x: number; y: number }>();
const labels = new Map<string, { el: HTMLElement; key: string }>();
/** Effects wait for the render time to reach their tick. */
const pendingFx: FxBatch[] = [];
const seenFx: Record<string, number> = {};

const currentState = (): KeepStateView | null => {
  if (local) return local.state;
  const s = net?.state;
  return s?.players ? s : null;
};

/** Let go of the stick on the server now: a paused page sends nothing more, and it would keep steering. */
function releaseInput() {
  const now = performance.now();
  const sent = net?.releaseStick(now);
  if (sent) predictor.recordStick(now, sent);
}

const lifecycle = createLifecycle(rally, app, {
  onPause: () => {
    ui.paused.hidden = false;
    controls.enabled = false;
    releaseInput();
    audio.suspend();
  },
  onResume: () => {
    ui.paused.hidden = true;
    controls.enabled = true;
    audio.resume();
    metrics.reset();
  },
  onExitRequested: async () => {
    exiting = true;
    netStatus.stop();
    controls.enabled = false;
    releaseInput();
    // Consented leave: the seat is freed at once. A join still in flight is awaited first.
    const joined = net ?? (await joining?.catch(() => null));
    await joined?.leave().catch(() => {});
    if (!rally.isHosted) hud.setMessage('You left the game', 'Reload to play again');
  },
  onLowMemory: () => {
    scene?.trim();
    audio.close();
  },
  // The host's game menu: the match keeps running underneath, but nothing we hold keeps steering.
  onMenu: (open) => {
    controls.enabled = !open;
    if (open) releaseInput();
  },
});
ui.exit.addEventListener('click', () => void lifecycle.exit('button'));
// In the shell, Leave is in the host's game menu: ours stays for a plain browser.
ui.exit.hidden = rally.isHosted;

const MENU = {
  settings: [
    { type: 'toggle' as const, key: 'showNames', label: 'Names over players', default: true },
    { type: 'toggle' as const, key: 'screenShake', label: 'Screen shake', default: true },
  ],
  help: [
    { title: 'Walk', text: 'Drag anywhere to walk. You shoot the nearest enemy by yourself.' },
    {
      title: 'Coins',
      text: 'Beaten enemies drop coins. Walk over them: everyone shares one purse, shown at the top right.',
    },
    {
      title: 'Build',
      text: 'Stand on a circle to pay for what it offers: towers, walls, a gold mine, better weapons. Stay on it for the next level. Two of you on one circle pay twice as fast.',
    },
    {
      title: 'Towers',
      text: 'Archers shoot fast, cannons hit groups, frost slows them down. Walls hold a lane while the towers work.',
    },
    {
      title: 'Enemies',
      text: 'Imps run, brutes hit hard, rams go straight for the walls, and the ogre does all of it.',
    },
    {
      title: 'Dawn',
      text: 'Ten waves until dawn. The night is lost when the keep has nothing left, so mend it in time.',
    },
  ],
};
/** The latest scene settings: they can arrive before the scene is there. */
let quality: Parameters<KeepScene['setQuality']>[0] | null = null;
function applySettings(s: PlayerSettings) {
  audio.volume = effectsVolume(s);
  controls.configure(stickLook(s.controls));
  document.body.classList.toggle('labels-off', s.game.showNames === false);
  const g = graphicsPreset(s.graphics);
  if (!FIXED_GRAPHICS) {
    setMaxPixelRatio(g.maxPixelRatio);
    if (rally.isHosted) rememberGraphics(s.graphics);
  }
  quality = {
    shadows: FIXED_GRAPHICS ? !LOWFX : g.shadows,
    effects: FIXED_GRAPHICS ? !LOWFX : g.effects,
    shake: s.game.screenShake !== false,
  };
  scene?.setQuality(quality);
}
const settings = bindSettings(rally, applySettings);
const netStatus = createNetStatus(rally, { rtt: () => net?.rttMs ?? null });
let playersKey = '';
/** Who is in the match, for the menu's People list. */
function reportPlayers(st: KeepStateView) {
  if (!rally.isHosted) return;
  const players: MenuPlayer[] = [];
  st.players.forEach((p, id) =>
    players.push({
      name: p.name.slice(0, 32) || 'Player',
      detail: p.down ? 'Knocked out' : 'Defending',
      ...(id === me ? { you: true } : {}),
    }),
  );
  players.sort((a, b) => Number(!!b.you) - Number(!!a.you) || a.name.localeCompare(b.name));
  const key = JSON.stringify(players);
  if (key === playersKey) return;
  playersKey = key;
  rally.menu.players(players.slice(0, 16));
}
const stopInput = () => {
  controls.release();
  releaseInput();
};
window.addEventListener('blur', stopInput);
window.addEventListener('pagehide', stopInput);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopInput();
});

// --- effects ---------------------------------------------------------------------------------------------
const chord = (steps: number[], gain: number, gap = 90) =>
  steps.forEach((st, i) => audio.blip(523.25 * 2 ** (st / 12), 160, { gain, delayMs: i * gap }));

function onFx(e: FxEvent, st: KeepStateView) {
  seenFx[e.k] = (seenFx[e.k] ?? 0) + 1;
  const idOf = (slot: number) => {
    let id = '';
    st.players.forEach((p, key) => {
      if (p.slot === slot) id = key;
    });
    return id;
  };
  switch (e.k) {
    case 'shot': {
      const target = drawnEnemies.get(e.e);
      if (!target) break;
      const secs = Math.max(2, e.n) * DT;
      // Follows its target while that is drawn, then flies on to where it fell.
      const to = (): [number, number] | null => {
        const at = drawnEnemies.get(e.e);
        return at ? [at.x, at.y] : null;
      };
      if (e.p >= 0) {
        const id = idOf(e.p);
        const from = id === me ? own : drawnHeroes.get(id);
        if (!from) break;
        scene.heroShoots(id);
        scene.shoot('arrow', [from.x, 0.7, from.y], to, secs);
        if (id === me) audio.blip(760 + Math.random() * 90, 60, { type: 'triangle', slideTo: 340, gain: 0.07 });
      } else {
        const kind = PADS[e.q]!.kind;
        scene.shoot(kind === 'cannon' ? 'ball' : kind === 'frost' ? 'ice' : 'arrow', scene.muzzle(e.q), to, secs);
        if (kind === 'cannon') audio.blip(150, 190, { type: 'square', slideTo: 45, gain: 0.07 });
      }
      break;
    }
    case 'kill':
      scene.burst(e.x / POS_SCALE, e.y / POS_SCALE, e.kind, e.kind === OGRE ? 26 : 7);
      audio.blip(e.kind === OGRE ? 130 : 240, e.kind === OGRE ? 600 : 90, { slideTo: 60, gain: 0.12 });
      if (e.kind === OGRE) scene.shake(0.4);
      break;
    case 'coin':
      if (idOf(e.p) !== me) break;
      hud.bump();
      audio.blip(990, 60, { gain: 0.14 });
      audio.blip(1320, 90, { gain: 0.12, delayMs: 45 });
      if (scene.project(own.x, 1.4, own.y, anchor)) hud.pop(anchor.x, anchor.y, `+${e.v}`, '#ffd65c');
      break;
    case 'mine': {
      const at = PADS.find((p) => p.kind === 'mine')!;
      scene.burst(at.sx, at.sy, 'gold', 5, 1);
      if (scene.project(at.sx, 1.8, at.sy, anchor)) hud.pop(anchor.x, anchor.y, `+${e.v}`, '#ffd65c');
      break;
    }
    case 'built': {
      built++;
      const at = PADS[e.q]!;
      scene.burst(at.sx, at.sy, 'gold', 16, 1);
      chord(e.repair ? [0, 5] : [0, 4, 7, 12].slice(0, 2 + e.level), 0.2, 70);
      break;
    }
    case 'wallDown': {
      const at = PADS[e.q]!;
      scene.burst(at.sx, at.sy, 'stone', 22, 0.8);
      scene.shake(0.25);
      audio.blip(180, 320, { type: 'sawtooth', slideTo: 40, gain: 0.16 });
      break;
    }
    case 'keepHit':
      scene.shake(0.12);
      audio.blip(110, 130, { type: 'square', slideTo: 60, gain: 0.1 });
      break;
    case 'down':
      if (idOf(e.p) === me) {
        scene.shake(0.45);
        audio.blip(300, 460, { type: 'sawtooth', slideTo: 50, gain: 0.25 });
      }
      break;
    case 'up':
      if (idOf(e.p) === me) chord([0, 7], 0.2);
      break;
    case 'end':
      chord(e.won ? [0, 4, 7, 12, 16] : [0, -3, -7, -12], 0.32, 130);
      break;
    case 'phase':
      break;
  }
}

/** Every patch, after it is fully decoded: feed the interpolation buffers and rebase the prediction. */
function onPatch(t: number) {
  const st = currentState();
  if (!st || !net) return;
  if (st.match !== lastMatch) {
    // Everyone went back to the keep: do not interpolate across that.
    remote.clear();
    horde.clear();
    hordeInfo.clear();
    predictor.reset();
    lastMatch = st.match;
  }
  const serverMs = st.tick * DT * 1000;
  clock.observe(serverMs, t);
  const entries: [string, { x: number; y: number; vx: number; vy: number }][] = [];
  st.players.forEach((p, id) => {
    // Left out while down, so nobody glides from where they fell to where they come back.
    if (p.down > 0) return;
    entries.push([id, { x: p.x / POS_SCALE, y: p.y / POS_SCALE, vx: p.vx / POS_SCALE, vy: p.vy / POS_SCALE }]);
  });
  remote.push(serverMs, entries);
  const walking: [string, { s: number; off: number }][] = [];
  st.enemies.forEach((e, id) => {
    walking.push([id, { s: e.s / POS_SCALE, off: e.off / OFF_SCALE }]);
    const { kind, lane, s, off, hp, slow, hitting } = e;
    hordeInfo.set(id, { kind, lane, s, off, hp, slow, hitting });
  });
  horde.push(serverMs, walking);
  reportPlayers(st);
  const mine = st.players.get(me);
  predictor.rttMs = net.rttMs ?? 0;
  if (mine && mine.down === 0) {
    predictor.rebase(
      { x: mine.x / POS_SCALE, y: mine.y / POS_SCALE, vx: mine.vx / POS_SCALE, vy: mine.vy / POS_SCALE },
      clock.server.toLocal(serverMs),
      t,
    );
  } else predictor.reset();
}

const anchor = { x: 0, y: 0 };
const camAt = { x: 999, y: 0 };
const rail = { x: 0, y: 0, dir: 0 };
const angle = (d: number) => (d / 256) * Math.PI * 2;
let localDebt = 0;

function label(id: string, cls: string, name: string, price: number | null, x: number, h: number, y: number) {
  let l = labels.get(id);
  if (!l) {
    const el = document.createElement('div');
    ui.labels.appendChild(el);
    labels.set(id, (l = { el, key: '' }));
  }
  const key = `${cls}/${name}/${price}`;
  if (l.key !== key) {
    l.key = key;
    l.el.className = `label ${cls}`;
    l.el.innerHTML = `<span>${esc(name)}</span>${price === null ? '' : `<b>${price}</b>`}`;
  }
  const on = scene.project(x, h, y, anchor);
  l.el.hidden = !on;
  if (on) l.el.style.transform = `translate(${anchor.x}px, ${anchor.y}px) translate(-50%, -50%)`;
}

/** The phase and the waves, as sounds and titles. */
function cues(st: KeepStateView) {
  if (st.phase !== lastPhase || st.wave !== lastWave) {
    if (st.phase === 'wave') {
      const ogre = st.wave === 5 || st.wave === 10;
      hud.flash(
        `Wave ${st.wave}`,
        1300,
        st.wave === st.waves ? 'The last one before dawn' : ogre ? 'Here comes the ogre' : '',
      );
      chord([0, 0, 5], 0.2, 120);
    } else if (st.phase === 'calm' && lastPhase === 'wave') chord([0, 7, 12], 0.22);
    if (st.phase === 'calm' && st.wave === 1) built = 0;
    lastPhase = st.phase;
    lastWave = st.wave;
    lastCount = -1;
  }
  if (st.phase === 'calm') {
    const n = Math.ceil(st.timer);
    if (n !== lastCount && n > 0 && n <= 3) audio.blip(440, 110, { gain: 0.2 });
    lastCount = n;
  }
  const on = st.phase === 'calm' || st.phase === 'wave';
  hud.hint(
    !on || st.wave > 2
      ? null
      : !controls.used
        ? 'Drag to walk. You shoot by yourself'
        : built === 0
          ? 'Stand on a circle to build'
          : null,
  );
  scene.setNight(st.phase === 'over' && st.won ? 1 : ((st.wave - 1) / Math.max(1, st.waves)) * 0.96);
}

function frame(dt: number) {
  if (local && !localHold) {
    localDebt = Math.min(0.2, localDebt + dt);
    for (; localDebt >= DT; localDebt -= DT) local.tick();
  }
  const st = currentState();
  const now = performance.now();
  if (!st) {
    scene.look(0, -6, dt);
    scene.update(dt);
    return;
  }
  if (net) {
    const sent = net.offerStick(lifecycle.isPaused || exiting ? { x: 0, y: 0 } : controls.stick, now);
    if (sent) predictor.recordStick(now, sent);
  }
  cues(st);

  const renderAt = local ? null : clock.renderTime(now);
  const mine = st.players.get(me);

  // Heroes: others at the render time, ourselves now.
  const predicted = PREDICT && net && mine && mine.down === 0 ? predictor.sample(now) : null;
  const standing = new Map<string, { x: number; y: number }>();
  if (renderAt === null) {
    st.players.forEach((p, id) => {
      if (p.down === 0) standing.set(id, { x: p.x / POS_SCALE, y: p.y / POS_SCALE });
    });
  } else {
    for (const id of remote.idsAt(renderAt)) {
      const at = id === me ? null : remote.sampleAt(id, renderAt);
      if (at) standing.set(id, { x: at.x, y: at.y });
    }
    if (mine && mine.down === 0) {
      standing.set(me, predicted ?? remote.sampleAt(me, renderAt) ?? { x: mine.x / POS_SCALE, y: mine.y / POS_SCALE });
    }
  }
  for (const id of drawnHeroes.keys()) if (!standing.has(id)) scene.setHero(id, null);
  drawnHeroes.clear();
  const dots: MapDots = { heroes: [], enemies: [] };
  for (const [id, at] of standing) {
    const p = st.players.get(id);
    if (!p) {
      scene.setHero(id, null);
      continue;
    }
    drawnHeroes.set(id, { x: at.x, y: at.y });
    scene.setHero(id, { x: at.x, y: at.y, slot: p.slot, dir: angle(p.dir), moving: Math.hypot(p.vx, p.vy) > 40 });
    dots.heroes.push({ x: at.x, y: at.y, slot: p.slot });
    if (id === me) {
      own.x = at.x;
      own.y = at.y;
    }
  }

  // Enemies, at the render time.
  const enemies: EnemyView[] = [];
  drawnEnemies.clear();
  const walk = (id: string, e: KeepEnemyView, s: number, off: number) => {
    laneAt(e.lane, s, off, rail);
    enemies.push({
      id: Number(id),
      kind: e.kind,
      x: rail.x,
      y: rail.y,
      dir: rail.dir,
      hp: e.hp / 255,
      slow: e.slow,
      hitting: e.hitting,
    });
    drawnEnemies.set(Number(id), { x: rail.x, y: rail.y });
    dots.enemies.push({ x: rail.x, y: rail.y, big: e.kind === OGRE });
  };
  if (renderAt === null) st.enemies.forEach((e, id) => walk(id, e, e.s / POS_SCALE, e.off / OFF_SCALE));
  else {
    const seen = new Set(horde.idsAt(renderAt));
    for (const id of seen) {
      const at = horde.sampleAt(id, renderAt);
      const e = hordeInfo.get(id);
      if (at && e) walk(id, e, at.s, at.off);
    }
    for (const id of hordeInfo.keys()) if (!seen.has(id) && !st.enemies.get(id)) hordeInfo.delete(id);
  }
  scene.setEnemies(enemies);
  const coins: { x: number; y: number; v: number }[] = [];
  st.drops.forEach((c) => coins.push({ x: c.x / POS_SCALE, y: c.y / POS_SCALE, v: c.v }));
  scene.setCoins(coins);

  // Effects when the render time reaches them (after placing everyone: arrows fly between what is drawn).
  while (pendingFx.length && (renderAt === null || pendingFx[0]!.t * DT * 1000 <= renderAt)) {
    for (const e of pendingFx.shift()!.e) onFx(e, st);
  }

  // The camera stays with us, also where we fell; the keep while there is nobody to follow.
  const focus = standing.get(me) ?? (mine ? own : { x: 0, y: -8 });
  const jump = Math.hypot(focus.x - camAt.x, focus.y - camAt.y) > 8;
  camAt.x = focus.x;
  camAt.y = focus.y;
  // Too far to have walked: a new night, or back on our feet at the keep.
  scene.look(focus.x, focus.y, dt, jump);

  const on = st.phase === 'calm' || st.phase === 'wave';
  const offers = PADS.map((p) => {
    const pad = st.pads.get(String(p.id));
    const level = pad?.level ?? 0;
    const strength = p.kind === 'wall' && level > 0 ? (pad?.strength ?? 100) / 100 : 1;
    const offer = on ? offerFor(p, { level, strength }, st.wave, st.keep) : null;
    scene.setPad(p.id, level, offer !== null, offer ? (pad?.paid ?? 0) / offer.cost : 0, strength);
    return offer ? { p, offer, level, left: Math.max(1, offer.cost - (pad?.paid ?? 0)) } : null;
  });
  scene.update(dt);

  const shown = new Set<string>();
  for (const o of offers) {
    if (!o) continue;
    const id = `pad${o.p.id}`;
    const repair = o.offer.what === 'repair';
    const name = o.p.kind === 'wall' && repair ? 'Mend the wall' : PAD_NAMES[o.p.kind];
    const cls = `${st.coins >= o.left ? 'can' : ''}${repair ? ' repair' : ''}`;
    label(id, cls, o.level > 0 && !repair ? `${name} ${o.level + 1}` : name, o.left, o.p.x, 0.1, o.p.y);
    shown.add(id);
  }
  for (const [id, at] of drawnHeroes) {
    if (id === me) continue;
    label(id, 'hero', st.players.get(id)?.name ?? '', null, at.x, 1.55, at.y);
    shown.add(id);
  }
  for (const [id, l] of labels) {
    if (shown.has(id)) continue;
    l.el.remove();
    labels.delete(id);
  }
  results.observe(st.phase, now);
  hud.render(st, me, results.current());
  if (on) hud.map(dots, st);
}

// --- telemetry -------------------------------------------------------------------------------------------
function collect() {
  const f = metrics.snapshot();
  const gd = app.graphicsDevice;
  return {
    fps: f.fps,
    frameMs: f.frameMs,
    p95Ms: f.p95Ms,
    worstMs: f.worstMs,
    wsRttMs: net?.rttMs ?? -1,
    players: net?.state?.players?.size ?? 0,
    phase: net?.state?.phase ?? 'none',
    drawn: scene?.drawn ?? 0,
    dpr: round(gd.maxPixelRatio, 2),
    width: gd.width,
    height: gd.height,
    readyMs,
    heapMb: jsHeapMb() ?? -1,
  };
}
setInterval(() => rally.telemetry.report('keep', collect()), TELEMETRY_MS);

// --- boot ------------------------------------------------------------------------------------------------
function reportReconnection() {
  if (!rally.isHosted || !net) return;
  void rally.session
    .reportReconnection({ roomId: net.room.roomId, token: net.room.reconnectionToken, ttlSec: RECONNECT_TTL_SEC })
    .catch(() => {});
}
const toWs = (url: string) => url.replace(/^http/, 'ws').replace(/\/+$/, '');

async function boot() {
  loader.stage('models');
  const models = await loadKeepModels(app, (f, bytes) => loader.progress(f, bytes));
  loader.stage('field');
  scene = createKeepScene(app, models, LOWFX ? { shadows: false, effects: false } : {});
  if (quality) scene.setQuality(quality);
  app.on('update', (dt: number) => frame(dt));
  app.start();
  // First frame before ready(), so the field is drawn under the host's screen (bounded for hidden pages).
  await new Promise<void>((resolve) => {
    app.once('frameend', () => resolve());
    setTimeout(resolve, 1000);
  });
  loader.progress(1);
  let username = params.get('name') ?? 'player';
  if (rally.isHosted) {
    const ctx = await rally.ready();
    applySafeAreaVars(safeArea(ctx.device.safeArea));
    username = ctx.user.username;
    // The host's menu button sits top-left: keep our HUD out of it.
    const b = ctx.device.menuButton;
    if (b) document.documentElement.style.setProperty('--rally-menu-inset', `${b.x + b.width + 8}px`);
    settings.refresh();
    void rally.menu.define(MENU).then(
      () => settings.refresh(),
      (err: unknown) => console.warn('[keep] menu.define failed', err),
    );
  } else {
    applySafeAreaVars(safeArea());
  }
  readyMs = Math.round(performance.now() - bootStart);
  if (import.meta.env.DEV && ART) {
    const { LocalMatch } = await import('./local.ts');
    startLocal = (names, seed) => {
      local = new LocalMatch(names, seed);
      me = local.me;
    };
    startLocal(['You', 'Biscuit', 'Pickle', 'Waffles'], 1);
    loader.done();
    return;
  }

  if (exiting) return; // exit requested while loading: never take a seat
  hud.setMessage('Joining…');
  joining = (async () => {
    if (rally.isHosted) {
      // The host matchmakes (with the player's Supabase token) and hands over a seat; the socket is ours.
      loader.stage('match', matchmakingLabel(rally.context));
      const { endpoint, seatReservation } = await rally.session.join();
      loader.stage('join');
      return connect(endpoint, { seatReservation });
    }
    loader.stage('match', 'Connecting to the server');
    const endpoint = toWs(params.get('colyseus') ?? `ws://${location.hostname || 'localhost'}:2567`);
    return connect(endpoint, {
      roomName: 'keep',
      options: { username, ...(params.has('private') ? { private: true } : {}) },
    });
  })();
  let joined: Net;
  try {
    joined = await joining;
  } catch (err) {
    if (exiting) return;
    hud.setMessage("Couldn't join", err instanceof Error ? err.message : String(err));
    loader.done();
    throw err;
  }
  if (exiting) {
    // Exit was requested while the join was in flight: give the seat back now instead of leaving a ghost.
    await joined.leave().catch(() => {});
    return;
  }
  net = joined;
  me = net.sessionId;
  hud.setMessage(null);
  // Guests show the launch-context name; the server ignores this for signed-in players.
  net.room.send(ClientMessage.profile, { username });
  net.onPatch(onPatch);
  net.onFx((batch) => pendingFx.push(batch));
  net.onResult((r) => {
    lastResult = r;
    results.receive(r, performance.now());
  });
  reportReconnection();
  netStatus.set('connected');
  net.room.onDrop(() => {
    netStatus.set('reconnecting');
    if (!rally.isHosted) hud.setMessage('Connection lost', 'Reconnecting…');
  });
  net.room.onReconnect(() => {
    net?.resync();
    netStatus.set('connected');
    if (!rally.isHosted) hud.setMessage(null);
    reportReconnection();
  });
  net.room.onLeave((code) => {
    if (exiting) return;
    netStatus.set('disconnected');
    if (!rally.isHosted) hud.setMessage('Disconnected', `The server closed the connection (${code}).`);
  });
  loader.done();
}
let startLocal: (names: string[], seed: number) => void = () => {};

boot().catch((err) => {
  console.error(err);
  rally.reportError(err);
  loader.done();
});

// Dev-only probe for the Playwright e2e and the art script (stripped from production builds).
if (import.meta.env.DEV) {
  const plain = (p: KeepPlayerView) => {
    const { name, slot, vx, vy, dir, hp, down, kills, coins, connected, guest, ack } = p;
    return { name, slot, vx, vy, dir, hp, down, kills, coins, connected, guest, ack };
  };
  const find = (name: string) => {
    let found: (ReturnType<typeof plain> & { id: string; x: number; y: number }) | null = null;
    currentState()?.players.forEach((p, id) => {
      if (p.name !== name) return;
      found = { ...plain(p), id, x: p.x / POS_SCALE, y: p.y / POS_SCALE };
    });
    return found;
  };
  (window as unknown as { __keep: unknown }).__keep = {
    get joined() {
      return net !== null && !!net.state?.players;
    },
    get lowfx() {
      return LOWFX;
    },
    get me() {
      return me;
    },
    get phase() {
      return currentState()?.phase ?? null;
    },
    get match() {
      return currentState()?.match ?? 0;
    },
    get wave() {
      return currentState()?.wave ?? 0;
    },
    get coins() {
      return currentState()?.coins ?? 0;
    },
    get keep() {
      return currentState()?.keep ?? 0;
    },
    get enemies() {
      return currentState()?.enemies.size ?? 0;
    },
    get drops() {
      return currentState()?.drops.size ?? 0;
    },
    /** Every pad: where to stand, what is there, what is paid. */
    get pads() {
      return PADS.map(({ id, kind, lane, x, y }) => {
        const p = currentState()?.pads.get(String(id));
        return { id, kind, lane, x, y, level: p?.level ?? 0, paid: p?.paid ?? 0, strength: p?.strength ?? 0 };
      });
    },
    get code() {
      return net?.state.code ?? '';
    },
    get roomId() {
      return net?.room.roomId ?? '';
    },
    get result() {
      return lastResult;
    },
    get resultLine() {
      const el = document.querySelector<HTMLElement>('[data-role="result"]');
      return el ? { kind: el.dataset.kind ?? '', text: el.textContent ?? '' } : null;
    },
    get fx() {
      return { ...seenFx };
    },
    /** Where we are drawn. */
    get own() {
      return { ...own };
    },
    get drawn() {
      return scene.drawn;
    },
    get applied() {
      return { volume: audio.volume, dpr: app.graphicsDevice.maxPixelRatio, settings: rally.settings };
    },
    names() {
      const out: string[] = [];
      currentState()?.players.forEach((p) => out.push(p.name));
      return out.sort();
    },
    player: find,
    dev: (cmd: DevCommand) => net?.dev(cmd),
    // --- ?art=1 ---
    get local() {
      return local;
    },
    startLocal: (names: string[], seed: number) => startLocal(names, seed),
    hold(on: boolean) {
      localHold = on;
    },
    /** Let the scene catch up with the held state (camera, sky, arrows). */
    settle(seconds: number) {
      for (let t = 0; t < seconds; t += 1 / 60) frame(1 / 60);
    },
    get artCamera() {
      return scene.setArtCamera;
    },
  };
}
