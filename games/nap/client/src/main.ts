import {
  RenderClock,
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
} from '@rally/game-kit';
import { rally, type MenuPlayer, type PlayerSettings } from '@rally/sdk';
import {
  ClientMessage,
  DT,
  PATCH_MS,
  SPACING,
  STAGES,
  STEPS_PER_TICK,
  stageAt,
  type DevCommand,
  type MatchRules,
  type NapPlayerView,
  type NapStateView,
  type Stage,
  type Vec2,
} from '@rally/game-nap-server';
import { Boards } from './boards.ts';
import { createHud } from './hud.ts';
import type { LocalMatch } from './local.ts';
import { applyLowFx } from './lowfx.ts';
import { connect, type Net } from './net.ts';
import { Pad } from './pad.ts';
import { MatchResultView } from './result.ts';
import { createNapScene } from './scene.ts';

const TELEMETRY_MS = 10_000;
/** Reconnection grace the room grants (RallyRoom.reconnectSeconds); reported to the host for "Rejoin match?". */
const RECONNECT_TTL_SEC = 60;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const ui = {
  canvas: $<HTMLCanvasElement>('stage'),
  rivals: $('rivals'),
  exit: $<HTMLButtonElement>('exit'),
  paused: $('paused'),
  loading: $('loading'),
  loadingBar: $('loading-bar'),
  loadingLabel: $('loading-label'),
  loadingDetail: $('loading-detail'),
};
const params = new URLSearchParams(location.search);
/** Dev only: `?art=1` runs a whole match on this page (src/local.ts) for the store art. */
const ART = import.meta.env.DEV && params.has('art');
/** Dev only: `?lowfx=1` draws at most 15 fps at DPR 1, without MSAA, shadows or effects (the e2e; src/lowfx.ts). */
const LOWFX = import.meta.env.DEV && !ART && params.has('lowfx') && params.get('lowfx') !== '0';

const loader = createBootProgress({
  host: rally,
  veil: { root: ui.loading, bar: ui.loadingBar, label: ui.loadingLabel, detail: ui.loadingDetail },
  stages: [
    { id: 'start', label: 'Starting the game', weight: 1 },
    { id: 'paper', label: 'Laying out the paper', weight: 2 },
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
loader.stage('paper');
const scene = createNapScene(app, LOWFX ? { shadows: false, effects: false } : {});
const hud = createHud({ start: () => net?.start(), erase: () => pad.clear(), done: () => toggleDone() });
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
/** The server's timeline, drawn 2–3 patch intervals behind (game-kit netclock.ts): how far the swarm is. */
const clock = new RenderClock({ intervalMs: PATCH_MS });
/** Your line goes to the round it was drawn in: `inRound` is the one on the paper. */
let inRound = 0;
const pad = new Pad((line) => net?.draw(inRound, line));
const boards = new Boards();
const results = new MatchResultView();
let lastResult: unknown = null;
let lastPhase = '';
let lastCount = -1;
let lastBump = 0;
/** Whose sleeper woke up this round, as far as the boards here have got. */
const woken = new Set<string>();
let stage: Stage = STAGES[0]!;
let stageKey = '';
/** Dev only (store art): how much of the line is on the paper yet. */
let sketch = 1;
const seen: Record<string, number> = {};

const currentState = (): NapStateView | null => {
  if (local) return local.state;
  const s = net?.state;
  return s?.players ? s : null;
};

// --- the pen -----------------------------------------------------------------------------------------------
let enabled = true;
let finger: number | null = null;
let penAt: Vec2 | null = null;
const canDraw = (st: NapStateView | null) => {
  const mine = st?.players.get(me);
  return enabled && !exiting && st?.phase === 'draw' && mine?.playing === true && !mine.ready;
};
/** Put the pen down for good: a paused page or an open menu draws nothing. */
function liftPen() {
  finger = null;
  penAt = null;
  pad.up();
  pad.flush(performance.now(), true);
}
function toggleDone() {
  const st = currentState();
  const mine = st?.players.get(me);
  if (!st || st.phase !== 'draw' || !mine) return;
  liftPen();
  net?.ready(st.round, !mine.ready);
  audio.blip(mine.ready ? 330 : 660, 90, { gain: 0.2 });
}
ui.canvas.addEventListener('pointerdown', (e) => {
  if (finger !== null || !canDraw(currentState())) return;
  e.preventDefault();
  finger = e.pointerId;
  ui.canvas.setPointerCapture(e.pointerId);
  penAt = scene.pick(e.clientX, e.clientY);
  pad.down(penAt);
});
ui.canvas.addEventListener('pointermove', (e) => {
  if (e.pointerId !== finger) return;
  // Every place the finger went through since the last frame, for round corners.
  const path = e.getCoalescedEvents?.() ?? [];
  for (const p of path.length ? path : [e]) pad.move((penAt = scene.pick(p.clientX, p.clientY)));
});
for (const type of ['pointerup', 'pointercancel'] as const) {
  ui.canvas.addEventListener(type, (e) => {
    if (e.pointerId === finger) liftPen();
  });
}

const lifecycle = createLifecycle(rally, app, {
  onPause: () => {
    ui.paused.hidden = false;
    enabled = false;
    liftPen();
    audio.suspend();
  },
  onResume: () => {
    ui.paused.hidden = true;
    enabled = true;
    audio.resume();
    metrics.reset();
  },
  onExitRequested: async () => {
    exiting = true;
    netStatus.stop();
    enabled = false;
    liftPen();
    // Consented leave: the seat is freed at once. A join still in flight is awaited first.
    const joined = net ?? (await joining?.catch(() => null));
    await joined?.leave().catch(() => {});
    if (!rally.isHosted) hud.setMessage('You left the game', 'Reload to play again');
  },
  onLowMemory: () => {
    scene.trim();
    audio.close();
  },
  // The host's game menu: the match keeps running underneath, but nothing goes on drawing.
  onMenu: (open) => {
    enabled = !open;
    if (open) liftPen();
  },
});
ui.exit.addEventListener('click', () => void lifecycle.exit('button'));
// In the shell, Leave is in the host's game menu: ours stays for a plain browser.
ui.exit.hidden = rally.isHosted;

const MENU = {
  settings: [
    { type: 'toggle' as const, key: 'rivals', label: 'Show the other boards', default: true },
    { type: 'toggle' as const, key: 'screenShake', label: 'Screen shake', default: true },
  ],
  help: [
    {
      title: 'Draw',
      text: 'Draw one line with your finger. It turns solid, falls into place, and has to keep the bees off the cub for eight seconds.',
    },
    { title: 'Again', text: 'Not happy? Just draw again: a new line replaces the old one until the time is up.' },
    {
      title: 'Ink',
      text: 'Everyone gets the same stage and the same ink, and less of it every round. What you do not use is worth points if the cub sleeps on.',
    },
    { title: 'Bees', text: 'They feel their way along your line and find any gap wider than a bee. They push, too.' },
    { title: 'Acorns', text: 'They fall straight down, and they are heavy.' },
    {
      title: 'Points',
      text: '100 for a round slept through, up to 50 for ink saved. Woken up, you get a few for how long it lasted. The last round counts twice.',
    },
  ],
};
function applySettings(s: PlayerSettings) {
  audio.volume = effectsVolume(s);
  ui.rivals.style.visibility = s.game.rivals === false ? 'hidden' : '';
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
function reportPlayers(st: NapStateView) {
  if (!rally.isHosted) return;
  const players: MenuPlayer[] = [];
  st.players.forEach((p, id) =>
    players.push({
      name: p.name.slice(0, 32) || 'Player',
      detail: p.bot ? 'Bot' : p.playing ? 'Playing' : 'Next round',
      ...(id === me ? { you: true } : {}),
    }),
  );
  players.sort((a, b) => Number(!!b.you) - Number(!!a.you) || a.name.localeCompare(b.name));
  const key = JSON.stringify(players);
  if (key === playersKey) return;
  playersKey = key;
  rally.menu.players(players.slice(0, 16));
}
window.addEventListener('blur', liftPen);
window.addEventListener('pagehide', liftPen);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) liftPen();
});

// --- effects ---------------------------------------------------------------------------------------------
const chord = (steps: number[], gain: number, gap = 90) =>
  steps.forEach((st, i) => audio.blip(523.25 * 2 ** (st / 12), 160, { gain, delayMs: i * gap }));

/** Every patch, after it is fully decoded. */
function onPatch(t: number) {
  const st = currentState();
  if (!st || !net) return;
  clock.observe(st.tick * DT * 1000, t);
  reportPlayers(st);
}

/** The phases, as sounds and titles. */
function cues(st: NapStateView) {
  const phase = `${st.match}:${st.round}:${st.phase}`;
  if (phase !== lastPhase) {
    lastPhase = phase;
    lastCount = -1;
    measureIn = 0;
    if (st.phase === 'draw') {
      woken.clear();
      hud.flash(stage.name, 1500, st.round === 1 ? 'Draw a line to keep the bees off' : 'A little less ink this time');
      chord([0, 5], 0.16, 110);
    } else if (st.phase === 'swarm') audio.blip(170, 700, { type: 'sawtooth', slideTo: 240, gain: 0.07 });
    else if (st.phase === 'score' && st.players.get(me)?.woke === -1) chord([0, 4, 7], 0.24, 100);
    else if (st.phase === 'over') chord(st.winner === me ? [0, 4, 7, 12, 16] : [0, 4, 0], 0.28, 120);
  }
  if (st.phase === 'draw' && !st.players.get(me)?.ready) {
    const n = Math.ceil(st.timer);
    if (n !== lastCount && n > 0 && n <= 3) audio.blip(520, 90, { gain: 0.2 });
    lastCount = n;
  }
}

/** The swarm on every board, and who wakes up. */
function swarm(st: NapStateView, now: number) {
  const tick = local ? st.tick : (clock.renderTime(now) ?? 0) / (DT * 1000);
  boards.update(st, stage, (tick - st.swarmAt) * STEPS_PER_TICK);
  st.players.forEach((_, id) => {
    const b = boards.get(id);
    if (!b || b.asleep || woken.has(id)) return;
    woken.add(id);
    seen.woke = (seen.woke ?? 0) + 1;
    if (id === me) {
      scene.shake(0.4);
      scene.burst(stage.sleeper.x, stage.sleeper.y + 0.6, '#ffd54a', 18);
      audio.blip(420, 380, { type: 'triangle', slideTo: 980, gain: 0.3 });
    } else audio.blip(500, 130, { type: 'triangle', slideTo: 760, gain: 0.07 });
  });
  const mine = boards.get(me);
  if (mine?.asleep && mine.bumps > 0 && now - lastBump > 85) {
    lastBump = now;
    audio.blip(150 + Math.random() * 70, 55, { type: 'square', gain: 0.045 });
  }
}

/** Room for the other boards above the paper and the ink below it. Measured now and then: it costs a layout. */
let measureIn = 0;
function measure(dt: number) {
  measureIn -= dt;
  if (measureIn > 0) return;
  measureIn = 0.25;
  const css = getComputedStyle(document.documentElement);
  const safe = (side: string) => parseFloat(css.getPropertyValue(`--safe-${side}`)) || 0;
  const strip = ui.rivals.offsetHeight;
  scene.setInsets(safe('top') + 56 + (strip ? strip + 6 : 0), safe('bottom') + 104);
}

let localDebt = 0;
function frame(dt: number) {
  if (local && !localHold) {
    localDebt = Math.min(0.2, localDebt + dt);
    for (; localDebt >= DT; localDebt -= DT) local.tick();
  }
  const st = currentState();
  const now = performance.now();
  if (!st) {
    scene.setStage('', stage);
    measure(dt);
    scene.update(dt);
    return;
  }
  const mine = st.players.get(me);
  const slot = mine?.slot ?? 0;
  const key = `${st.match}:${st.round}`;
  if (st.round > 0 && key !== stageKey) {
    stageKey = key;
    stage = stageAt(st.stage, st.mirror);
  }
  scene.setStage(stageKey, stage);
  cues(st);
  let left = pad.left;
  const line = local ? local.match.players.get(me)!.line.slice(0, Math.ceil(sketch * 99)) : pad.points;

  if (st.phase === 'draw' || st.phase === 'waiting') {
    boards.clear();
    if (st.phase === 'draw') {
      if (inRound !== st.round || !pad.drawing) inRound = st.round;
      pad.begin(key, stage, st.ink);
    }
    if (pad.drawing && !canDraw(st)) liftPen();
    pad.flush(now, st.timer < 0.5);
    scene.setBoard(null, slot, 0);
    scene.setLine(st.phase === 'draw' ? line : [], slot, local ? (line.at(-1) ?? null) : pad.drawing ? penAt : null);
  } else {
    finger = null;
    penAt = null;
    swarm(st, now);
    scene.setBoard(boards.get(me) ?? null, slot, boards.frac);
    // Watching only: the bare stage.
    if (!boards.get(me)) scene.setLine([], slot, null);
  }
  // The store art shows a line half drawn; everyone else sees their own paper.
  if (local && line.length > 1) left = 1 - ((line.length - 1) * SPACING) / st.ink;
  results.observe(st.phase, now);
  hud.minis(st, me, stage, (id) => boards.get(id));
  hud.render(
    st,
    me,
    stage,
    { left, drawn: line.length > 0, drawing: pad.drawing, outOfInk: pad.outOfInk },
    results.current(),
  );
  // After the HUD, so that the paper is in its place in the very frame a round begins, and never under a drawing finger.
  if (!pad.drawing) measure(dt);
  scene.update(dt);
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
setInterval(() => rally.telemetry.report('nap', collect()), TELEMETRY_MS);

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
  // First frame before ready(), so the paper is drawn under the host's screen (bounded for hidden pages).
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
      (err: unknown) => console.warn('[nap] menu.define failed', err),
    );
  } else {
    applySafeAreaVars(safeArea());
  }
  readyMs = Math.round(performance.now() - bootStart);
  if (import.meta.env.DEV && ART) {
    const { LocalMatch } = await import('./local.ts');
    startLocal = (names, seed, rules) => {
      local = new LocalMatch(names, seed, rules);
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
      roomName: 'nap',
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
    pad.resend();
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
let startLocal: (names: string[], seed: number, rules?: Partial<MatchRules>) => void = () => {};

boot().catch((err) => {
  console.error(err);
  rally.reportError(err);
  loader.done();
});

// Dev-only probe for the Playwright e2e and the art script (stripped from production builds).
if (import.meta.env.DEV) {
  const plain = (p: NapPlayerView) => {
    const { name, slot, points, gained, playing, drawn, ready, line, woke, slept, place, connected, bot, guest } = p;
    return { name, slot, points, gained, playing, drawn, ready, line, woke, slept, place, connected, bot, guest };
  };
  const find = (name: string) => {
    let found: (ReturnType<typeof plain> & { id: string }) | null = null;
    currentState()?.players.forEach((p, id) => {
      if (p.name !== name) return;
      found = { ...plain(p), id };
    });
    return found;
  };
  (window as unknown as { __nap: unknown }).__nap = {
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
    get round() {
      return currentState()?.round ?? 0;
    },
    get stage() {
      return stage;
    },
    /** Points of the line on our own paper. */
    get line() {
      return pad.points.map((p) => ({ ...p }));
    },
    get ink() {
      return pad.left;
    },
    /** CSS px of a place on the paper. */
    at(x: number, y: number) {
      const out = { x: 0, y: 0 };
      scene.project(x, y, out);
      return out;
    },
    pick: scene.pick,
    /** The step a board here woke up in; −1 = asleep, null = no board. */
    woke(name: string) {
      let id = '';
      currentState()?.players.forEach((p, key) => {
        if (p.name === name) id = key;
      });
      return boards.get(id)?.woke ?? null;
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
      return { ...seen };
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
    startLocal: (names: string[], seed: number, rules?: Partial<MatchRules>) => startLocal(names, seed, rules),
    sketch(share: number) {
      sketch = share;
    },
    hold(on: boolean) {
      localHold = on;
    },
    /** Let the scene catch up with the held state. */
    settle(seconds: number) {
      for (let t = 0; t < seconds; t += 1 / 60) frame(1 / 60);
    },
    artView: scene.setArtView,
  };
}
