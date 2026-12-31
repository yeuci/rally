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
  DASH_COOLDOWN,
  DT,
  PALETTE,
  PATCH_MS,
  POS_SCALE,
  type DevCommand,
  type FxBatch,
  type FxEvent,
  type OutnumberPlayerView,
  type OutnumberStateView,
} from '@rally/game-outnumber-server';
import { createControls } from './controls.ts';
import { createHud, esc } from './hud.ts';
import type { LocalMatch } from './local.ts';
import { applyLowFx } from './lowfx.ts';
import { connect, type Net } from './net.ts';
import { Predictor, shouldPredict } from './predict.ts';
import { MatchResultView } from './result.ts';
import { createArenaScene } from './scene.ts';

const TELEMETRY_MS = 10_000;
/** Reconnection grace the room grants (RallyRoom.reconnectSeconds); reported to the host for "Rejoin match?". */
const RECONNECT_TTL_SEC = 60;
const UP = 1,
  DOWN = 2;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const ui = {
  canvas: $<HTMLCanvasElement>('stage'),
  labels: $('labels'),
  stick: $('stick'),
  dash: $('dash'),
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
/** Dev only: `?art=1` runs a whole match on this page (src/local.ts) for the store art. */
const ART = import.meta.env.DEV && params.has('art');
/** Dev only: `?lowfx=1` draws at most 15 fps at DPR 1, without MSAA, shadows or effects (the e2e; src/lowfx.ts). */
const LOWFX = import.meta.env.DEV && !ART && params.has('lowfx') && params.get('lowfx') !== '0';

const loader = createBootProgress({
  host: rally,
  veil: { root: ui.loading, bar: ui.loadingBar, label: ui.loadingLabel, detail: ui.loadingDetail },
  stages: [
    { id: 'start', label: 'Starting the game', weight: 1 },
    { id: 'arena', label: 'Building the arena', weight: 2 },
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
loader.stage('arena');
const scene = createArenaScene(app, LOWFX ? { shadows: false, effects: false } : {});
const hud = createHud(() => net?.start());
const controls = createControls(ui.canvas, ui.stick, ui.dash, () => net?.dash());
const audio = createAudio();
const metrics = createFrameMetrics(2000);
app.on('frameend', () => metrics.tick());

// --- netcode state -------------------------------------------------------------------------------------
let net: Net | null = null;
let dashKnown = false;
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
const strayBuffer = new SnapshotBuffer({ fields: ['x', 'y'] as const });
/** Number and kind of every stray still drawn (an eaten one stays until the render time gets there). */
const strayInfo = new Map<string, { n: number; kind: number }>();
const predictor = new Predictor();
const results = new MatchResultView();
let lastResult: unknown = null;
let lastMatch = -1;
let lastPhase = '';
let lastCount = -1;
let lastWarn = -1;
/** Where we were drawn last. */
const own = { x: 0, y: 0 };
const labels = new Map<string, { el: HTMLElement; key: string; cls: string }>();
/** Effects wait for the render time to reach their tick. */
const pendingFx: FxBatch[] = [];
const seenFx: Record<string, number> = {};

const currentState = (): OutnumberStateView | null => {
  if (local) return local.state;
  const s = net?.state;
  return s?.players ? s : null;
};

/** Let go of the stick on the server now: a paused page sends nothing more, and it would keep steering. */
function releaseInput() {
  const now = performance.now();
  const sent = net?.releaseStick(now);
  if (sent) predictor.record(now, sent);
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
    scene.trim();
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
    { title: 'Run', text: 'Drag anywhere to run. The bigger your number, the slower you are.' },
    {
      title: 'Eat',
      text: 'Run into anyone with a lower number to eat them: you gain half of it. Blue numbers are food, red ones eat you.',
    },
    {
      title: 'Dash',
      text: 'Tap Dash for a burst of speed, to catch someone or to get away. It takes 5 seconds to reload.',
    },
    {
      title: 'The flip',
      text: 'Every 20 seconds everything flips for 6 seconds: small players eat big ones. Watch the clock at the top.',
    },
    { title: 'Strays', text: 'White ones are easy food. The dark ones with eyebrows guard the middle and never flip.' },
    { title: 'Winning', text: 'First to 100 wins, or the highest number when the time is up.' },
  ],
};
function applySettings(s: PlayerSettings) {
  audio.volume = effectsVolume(s);
  controls.configure(stickLook(s.controls));
  document.body.classList.toggle('labels-off', s.game.showNames === false);
  const g = graphicsPreset(s.graphics);
  if (!FIXED_GRAPHICS) {
    setMaxPixelRatio(g.maxPixelRatio);
    if (rally.isHosted) rememberGraphics(s.graphics);
  }
  scene.setQuality({
    shadows: FIXED_GRAPHICS ? !LOWFX : g.shadows,
    effects: FIXED_GRAPHICS ? !LOWFX : g.effects,
    shake: s.game.screenShake !== false,
  });
}
const settings = bindSettings(rally, applySettings);
const netStatus = createNetStatus(rally, { rtt: () => net?.rttMs ?? null });
let playersKey = '';
/** Who is in the match, for the menu's People list. */
function reportPlayers(st: OutnumberStateView) {
  if (!rally.isHosted) return;
  const players: MenuPlayer[] = [];
  st.players.forEach((p, id) =>
    players.push({
      name: p.name.slice(0, 32) || 'Player',
      detail: p.bot ? 'Bot' : p.status === 0 ? 'Next match' : 'Playing',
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

function onFx(e: FxEvent, st: OutnumberStateView) {
  seenFx[e.k] = (seenFx[e.k] ?? 0) + 1;
  if (e.k === 'phase') return;
  const idOf = (slot: number) => {
    let id = '';
    st.players.forEach((p, key) => {
      if (p.slot === slot) id = key;
    });
    return id;
  };
  switch (e.k) {
    case 'eat': {
      const by = e.by < 0 ? '' : idOf(e.by);
      const who = e.p < 0 ? '' : idOf(e.p);
      const x = e.x / POS_SCALE,
        y = e.y / POS_SCALE;
      scene.burst(x, y, e.p < 0 ? 100 : e.p, e.p >= 0);
      if (by) scene.gulp(by);
      if (by && by === me) {
        if (scene.anchor(me, anchor))
          hud.pop(anchor.x, anchor.y - 30, `+${e.d}`, e.p < 0 ? '#1f7ae0' : '#22b573', e.p >= 0);
        if (e.p >= 0) {
          scene.shake(0.2);
          chord([0, 4, 7, 12], 0.32, 55);
        } else audio.blip(520 + Math.random() * 120, 90, { gain: 0.25, slideTo: 880 });
      } else if (who && who === me) {
        hud.setEatenBy(by ? (st.players.get(by)?.name ?? 'someone') : 'a stray');
        scene.shake(0.55);
        audio.blip(300, 460, { type: 'sawtooth', slideTo: 50, gain: 0.3 });
      } else if (e.p >= 0) audio.blip(300, 120, { gain: 0.08, slideTo: 200 });
      break;
    }
    case 'dash':
      if (idOf(e.p) === me) audio.blip(260, 180, { type: 'triangle', slideTo: 720, gain: 0.25 });
      break;
    case 'spawn':
      break;
    case 'flip':
      if (e.on) {
        hud.flash('Flip!', 1100, 'Small eats big');
        audio.blip(330, 420, { type: 'square', slideTo: 990, gain: 0.16 });
      } else audio.blip(660, 300, { type: 'square', slideTo: 220, gain: 0.12 });
      break;
    case 'win':
      if (idOf(e.p) === me) chord([0, 4, 7, 12, 16], 0.38, 110);
      break;
  }
}

/** Every patch, after it is fully decoded: feed the interpolation buffer and rebase the prediction. */
function onPatch(t: number) {
  const st = currentState();
  if (!st || !net) return;
  if (st.match !== lastMatch || (st.phase === 'countdown' && lastPhase !== 'countdown')) {
    // Everyone went back to their corner: do not interpolate across that.
    remote.clear();
    strayBuffer.clear();
    strayInfo.clear();
    predictor.reset();
    lastMatch = st.match;
  }
  const serverMs = st.tick * DT * 1000;
  clock.observe(serverMs, t);
  const entries: [string, { x: number; y: number; vx: number; vy: number }][] = [];
  st.players.forEach((p, id) => {
    // Left out while down, so nobody glides from where they were eaten to where they come back.
    if (p.status !== UP) return;
    entries.push([id, { x: p.x / POS_SCALE, y: p.y / POS_SCALE, vx: p.vx / POS_SCALE, vy: p.vy / POS_SCALE }]);
  });
  remote.push(serverMs, entries);
  const strays: [string, { x: number; y: number }][] = [];
  st.strays.forEach((s, id) => {
    strays.push([id, { x: s.x / POS_SCALE, y: s.y / POS_SCALE }]);
    const info = strayInfo.get(id);
    if (!info || info.n !== s.n) strayInfo.set(id, { n: s.n, kind: s.kind });
  });
  strayBuffer.push(serverMs, strays);
  reportPlayers(st);
  const mine = st.players.get(me);
  if (mine && !dashKnown) {
    dashKnown = true;
    net.dashFrom(mine.d);
  }
  predictor.rttMs = net.rttMs ?? 0;
  if (mine?.status === UP && shouldPredict(st.phase)) {
    predictor.rebase(
      {
        x: mine.x / POS_SCALE,
        y: mine.y / POS_SCALE,
        vx: mine.vx / POS_SCALE,
        vy: mine.vy / POS_SCALE,
        n: mine.n,
        dash: mine.dash * DT,
        cd: mine.cd * DT,
        d: mine.d,
        dir: (mine.dir / 256) * Math.PI * 2,
      },
      clock.server.toLocal(serverMs),
      t,
    );
  } else predictor.reset();
}

const anchor = { x: 0, y: 0 };
const camAt = { x: 999, y: 0 };
let localDebt = 0;
function frame(dt: number) {
  if (local && !localHold) {
    localDebt = Math.min(0.2, localDebt + dt);
    for (; localDebt >= DT; localDebt -= DT) local.tick();
  }
  const st = currentState();
  const now = performance.now();
  if (!st) {
    scene.update(dt);
    return;
  }

  const mine = st.players.get(me);
  if (net) {
    const sent = net.offerStick(lifecycle.isPaused || exiting ? { x: 0, y: 0 } : controls.stick, now);
    if (sent) predictor.record(now, sent);
  }

  // Phase cues.
  if (st.phase !== lastPhase) {
    if (st.phase === 'play' && lastPhase === 'countdown') {
      hud.flash('GO!', 650);
      audio.blip(880, 220, { gain: 0.4 });
    }
    lastPhase = st.phase;
    lastCount = -1;
  }
  if (st.phase === 'countdown') {
    const n = Math.ceil(st.timer);
    if (n !== lastCount && n > 0) audio.blip(440, 110, { gain: 0.3 });
    lastCount = n;
  }
  if (st.phase === 'play' && st.flip === 0 && st.flipIn <= 30 && st.flipIn > 0) {
    const n = Math.ceil(st.flipIn / 10);
    if (n !== lastWarn) audio.blip(440 + (3 - n) * 110, 90, { type: 'square', gain: 0.1 });
    lastWarn = n;
  } else lastWarn = -1;
  hud.hint(
    st.phase === 'countdown' || (st.phase === 'play' && !controls.used)
      ? 'Drag to run. Blue is food, red eats you'
      : null,
  );
  scene.setFlip(st.phase === 'play' && st.flip > 0);

  const renderAt = local ? null : clock.renderTime(now);
  while (pendingFx.length && (renderAt === null || pendingFx[0]!.t * DT * 1000 <= renderAt)) {
    for (const e of pendingFx.shift()!.e) onFx(e, st);
  }

  // Everyone up at the time drawn; ourselves now.
  const predicted = PREDICT && net && shouldPredict(st.phase) ? predictor.sample(now) : null;
  const live: { id: string; p: OutnumberPlayerView; x: number; y: number; dir: number; dashing: boolean }[] = [];
  const addPlayer = (id: string, at: { x: number; y: number } | null) => {
    const p = st.players.get(id);
    if (!p) return;
    const pos = at ?? { x: p.x / POS_SCALE, y: p.y / POS_SCALE };
    live.push({ id, p, x: pos.x, y: pos.y, dir: (p.dir / 256) * Math.PI * 2, dashing: p.dash > 0 });
  };
  if (renderAt === null) {
    st.players.forEach((p, id) => {
      if (p.status === UP) addPlayer(id, null);
    });
  } else {
    for (const id of remote.idsAt(renderAt)) if (id !== me) addPlayer(id, remote.sampleAt(id, renderAt));
    if (mine?.status === UP) addPlayer(me, predicted ?? remote.sampleAt(me, renderAt));
  }
  const ours = live.find((c) => c.id === me);
  if (ours) {
    if (predicted) {
      ours.dir = predicted.dir;
      ours.dashing = predicted.dash > 0;
    }
    own.x = ours.x;
    own.y = ours.y;
  }
  hud.dash(
    st.phase === 'play' && mine && (mine.status === UP || mine.status === DOWN)
      ? Math.min(1, (predicted?.cd ?? mine.cd * DT) / DASH_COOLDOWN)
      : null,
  );
  const playing = st.phase === 'play';
  const shown = new Set<string>();
  const show = (id: string, name: string, n: number, cls: string) => {
    shown.add(id);
    let l = labels.get(id);
    if (!l) {
      const el = document.createElement('div');
      ui.labels.appendChild(el);
      labels.set(id, (l = { el, key: '', cls: '' }));
    }
    if (l.cls !== cls) l.el.className = `label ${(l.cls = cls)}`;
    const key = `${name}/${n}`;
    if (l.key !== key) {
      l.key = key;
      l.el.innerHTML = `${name ? `<span>${esc(name)}</span>` : ''}<b>${n}</b>`;
    }
  };
  for (const c of live) {
    scene.setCreature(c.id, {
      x: c.x,
      y: c.y,
      n: c.p.n,
      look: c.p.slot % PALETTE.length,
      dir: c.dir,
      dashing: c.dashing,
      ghost: c.p.protect,
    });
    const over = mine ? c.p.n - mine.n : 0;
    const danger = st.flip > 0 ? over < 0 : over > 0;
    const cls = c.id === me ? 'me' : !playing || over === 0 || mine?.status !== UP ? '' : danger ? 'danger' : 'prey';
    show(c.id, c.id === me ? 'You' : c.p.name, c.p.n, cls);
  }
  const drawStray = (id: string, x: number, y: number, n: number, kind: number) => {
    const key = `s${id}`;
    scene.setCreature(key, { x, y, n, look: 100 + kind, dir: null, dashing: false, ghost: false });
    const over = mine ? n - mine.n : 0;
    const cls = !playing || over === 0 || mine?.status !== UP ? '' : over < 0 ? ' prey' : kind > 0 ? ' danger' : '';
    show(key, '', n, `stray${cls}`);
  };
  if (renderAt === null) {
    st.strays.forEach((s, id) => drawStray(id, s.x / POS_SCALE, s.y / POS_SCALE, s.n, s.kind));
  } else {
    for (const id of strayBuffer.idsAt(renderAt)) {
      const at = strayBuffer.sampleAt(id, renderAt);
      const info = strayInfo.get(id);
      if (at && info) drawStray(id, at.x, at.y, info.n, info.kind);
    }
    for (const id of strayInfo.keys()) if (!shown.has(`s${id}`) && !st.strays.get(id)) strayInfo.delete(id);
  }

  // The camera stays with us (also where we were eaten), or with the leader while we watch.
  const focus = ours ?? (mine?.status === DOWN ? null : [...live].sort((a, b) => b.p.n - a.p.n)[0]);
  if (focus) {
    const jump = Math.hypot(focus.x - camAt.x, focus.y - camAt.y) > 6;
    camAt.x = focus.x;
    camAt.y = focus.y;
    scene.look(focus.x, focus.y, focus.p.n, dt, jump || st.phase === 'countdown');
  }
  scene.update(dt);
  for (const [id, l] of labels) {
    if (!shown.has(id)) {
      l.el.remove();
      labels.delete(id);
      scene.removeCreature(id);
      continue;
    }
    const on = scene.anchor(id, anchor);
    l.el.hidden = !on;
    if (on) l.el.style.transform = `translate(${anchor.x}px, ${anchor.y}px) translate(-50%, -100%)`;
  }
  results.observe(st.phase, now);
  hud.render(st, me, results.current());
}
app.on('update', (dt: number) => frame(dt));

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
    drawn: scene.drawn,
    dpr: round(gd.maxPixelRatio, 2),
    width: gd.width,
    height: gd.height,
    readyMs,
    heapMb: jsHeapMb() ?? -1,
  };
}
setInterval(() => rally.telemetry.report('outnumber', collect()), TELEMETRY_MS);

// --- boot ------------------------------------------------------------------------------------------------
function reportReconnection() {
  if (!rally.isHosted || !net) return;
  void rally.session
    .reportReconnection({ roomId: net.room.roomId, token: net.room.reconnectionToken, ttlSec: RECONNECT_TTL_SEC })
    .catch(() => {});
}
const toWs = (url: string) => url.replace(/^http/, 'ws').replace(/\/+$/, '');

async function boot() {
  app.start();
  // First frame before ready(), so the arena is drawn under the host's screen (bounded for hidden pages).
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
      (err: unknown) => console.warn('[outnumber] menu.define failed', err),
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
    startLocal(['You', 'Biscuit', 'Pickle', 'Waffles', 'Noodle', 'Turnip'], 1);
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
      roomName: 'outnumber',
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
  const plain = (p: OutnumberPlayerView) => {
    const { name, slot, x, y, vx, vy, n, status, respawn, protect, dash, cd, d, dir } = p;
    const { bites, place, connected, guest, bot, ack } = p;
    return {
      name,
      slot,
      x,
      y,
      vx,
      vy,
      n,
      status,
      respawn,
      protect,
      dash,
      cd,
      d,
      dir,
      bites,
      place,
      connected,
      guest,
      bot,
      ack,
    };
  };
  const find = (name: string) => {
    let found: (OutnumberPlayerView & { id: string }) | null = null;
    currentState()?.players.forEach((p, id) => {
      if (p.name !== name) return;
      found = { ...plain(p), id, x: p.x / POS_SCALE, y: p.y / POS_SCALE };
    });
    return found;
  };
  (window as unknown as { __outnumber: unknown }).__outnumber = {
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
    get strays() {
      return currentState()?.strays.size ?? 0;
    },
    get flip() {
      return currentState()?.flip ?? 0;
    },
    get flipIn() {
      return currentState()?.flipIn ?? 0;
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
    /** Let the scene catch up with the held state (sizes, camera, gulps). */
    settle(seconds: number) {
      for (let t = 0; t < seconds; t += 1 / 60) frame(1 / 60);
    },
    artCamera: scene.setArtCamera,
  };
}
