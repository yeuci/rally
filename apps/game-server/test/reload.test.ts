import assert from 'node:assert/strict';
import type { ColyseusTestServer } from '@colyseus/testing';
import { Item } from '@rally/game-northdale-server';
import type appConfig from '../src/app.config.js';
import type { GunRunRoom } from '../src/rooms/GunRunRoom.js';
import type { NorthdaleRoom } from '../src/rooms/NorthdaleRoom.js';
import type { OverrunRoom } from '../src/rooms/OverrunRoom.js';
import { RallyRoom } from '../src/rooms/RallyRoom.js';
import type { SumoRoom } from '../src/rooms/SumoRoom.js';
import type { SushiRoom } from '../src/rooms/SushiRoom.js';
import { resetRateLimits } from '../src/routes.js';
import { waitFor } from './fakes.js';
import { testServer } from './server.js';

const sendRaw = (r: unknown, message: unknown) =>
  (r as { send(type: string, message: unknown): void }).send('input', message);

/** A page that is reloaded gets its seat back but starts over: its inputs count from 1, its taps from 0. */
describe('a reloaded page', () => {
  let colyseus: ColyseusTestServer<typeof appConfig>;
  let opened: { leave(consented?: boolean): Promise<unknown> }[] = [];

  before(async () => {
    colyseus = await testServer();
  });
  beforeEach(async () => {
    opened = [];
    RallyRoom.configureAuth(null);
    resetRateLimits();
    colyseus.sdk.auth.token = '';
    await colyseus.cleanup();
  });
  afterEach(async () => {
    await Promise.all(opened.map((r) => r.leave(true).catch(() => {})));
  });

  async function join(name: string, options: Record<string, unknown> = {}) {
    const room = await colyseus.sdk.joinOrCreate(name, { username: 'Alice', ...options });
    room.onMessage('*', () => {});
    await room.waitForInitialState();
    room.reconnection.enabled = false;
    opened.push(room);
    return room;
  }
  type Joined = Awaited<ReturnType<typeof join>>;

  async function drop(room: Joined, connected: () => boolean) {
    const token = room.reconnectionToken;
    await room.leave(false);
    await waitFor(() => !connected(), 'dropped');
    return token;
  }
  async function comeBack(token: string, connected: () => boolean) {
    const back = await colyseus.sdk.reconnect(token);
    back.onMessage('*', () => {});
    back.reconnection.enabled = false;
    opened.push(back);
    await waitFor(connected, 'back in the same seat');
    return back;
  }

  const still = {
    mx: 0,
    my: 0,
    ax: 0,
    ay: 0,
    fire: false,
    melee: false,
    act: false,
    use: 0,
    slot: 0,
    weapon: 0,
    rt: 0,
  };

  it('Sumo: steers', async () => {
    const room = await join('sumo');
    const p = () => colyseus.getRoomById<SumoRoom>(room.roomId).match.players.get(room.sessionId)!;
    sendRaw(room, { x: 1, y: 0, s: 300 });
    await waitFor(() => p().input.x === 1, 'steering');
    const back = await comeBack(await drop(room, () => p().connected), () => p().connected);
    sendRaw(back, { x: -1, y: 0, s: 1 });
    await waitFor(() => p().input.x === -1, 'steering again');
  });

  for (const name of ['gunrun', 'overrun'] as const) {
    it(`${name === 'gunrun' ? 'Gun Run' : 'Overrun'}: moves`, async () => {
      const room = await join(name);
      const server = colyseus.getRoomById<GunRunRoom | OverrunRoom>(room.roomId);
      const p = () => server.match.players.get(room.sessionId)!;
      sendRaw(room, { ...still, mx: 1, s: 300 });
      await waitFor(() => p().input.move.x === 1, 'moving');
      const back = await comeBack(await drop(room, () => p().connected), () => p().connected);
      sendRaw(back, { ...still, mx: -1, s: 1 });
      await waitFor(() => p().input.move.x === -1, 'moving again');
    });
  }

  it('Northdale: moves, and neither the drop nor the new page uses an item', async () => {
    const room = await join('northdale', { rules: { firstDayTime: 60, spawnScale: 0 } });
    const server = colyseus.getRoomById<NorthdaleRoom>(room.roomId);
    const p = () => server.match.players.get(room.sessionId)!;
    await waitFor(() => server.match.phase === 'day', 'day 1');
    sendRaw(room, { ...still, mx: 1, use: 7, s: 300 });
    await waitFor(() => p().lastUse === 7, 'a tap on an empty slot');
    p().hp = 40;
    p().items = [Item.bandage, Item.bandage];
    const token = await drop(room, () => p().connected);
    const t = server.match.tick;
    await waitFor(() => server.match.tick > t + 5, 'a few steps');
    assert.deepEqual(p().items, [Item.bandage, Item.bandage], 'dropping is not a tap');
    const back = await comeBack(token, () => p().connected);
    sendRaw(back, { ...still, mx: -1, s: 1 });
    await waitFor(() => p().input.move.x === -1, 'moving again');
    const u = server.match.tick;
    await waitFor(() => server.match.tick > u + 5, 'a few steps');
    assert.deepEqual(p().items, [Item.bandage, Item.bandage], 'neither is the first input');
    sendRaw(back, { ...still, use: 1, s: 2 });
    await waitFor(() => p().items[0] === Item.none, 'a real tap');
    assert.equal(p().items[1], Item.bandage);
  });

  it('Northdale: after a short drop the page counts on, and its first tap works', async () => {
    const room = await join('northdale', { rules: { firstDayTime: 60, spawnScale: 0 } });
    const server = colyseus.getRoomById<NorthdaleRoom>(room.roomId);
    const p = () => server.match.players.get(room.sessionId)!;
    await waitFor(() => server.match.phase === 'day', 'day 1');
    sendRaw(room, { ...still, use: 7, s: 300 });
    await waitFor(() => p().lastUse === 7, 'a tap on an empty slot');
    const back = await comeBack(await drop(room, () => p().connected), () => p().connected);
    p().hp = 40;
    p().items = [Item.bandage, Item.none];
    sendRaw(back, { ...still, use: 8, s: 301 });
    await waitFor(() => p().items[0] === Item.none, 'used');
  });

  it('Sushi Shift: moves, and the new page presses nothing by itself', async () => {
    const room = await join('sushi', { rules: { morningTime: 0.3, lobbyTime: 0.1, noArrivals: true } });
    const server = colyseus.getRoomById<SushiRoom>(room.roomId);
    const c = () => server.game.chefs.get(room.sessionId)!;
    let refused = 0;
    const step = server.game.step.bind(server.game);
    server.game.step = (dt) => {
      const events = step(dt);
      refused += events.filter((e) => e.type === 'refused').length;
      return events;
    };
    await waitFor(() => server.game.phase === 'open', 'the doors opened');
    sendRaw(room, { mx: 1, my: 0, b: 0, p: 5, t: -1, s: 300 });
    await waitFor(() => refused === 1, 'a press on nothing');
    const back = await comeBack(await drop(room, () => c().connected), () => c().connected);
    sendRaw(back, { mx: -1, my: 0, b: 0, p: 0, t: -1, s: 1 });
    await waitFor(() => c().input.move.x === -1, 'moving again');
    const t = server.game.tick;
    await waitFor(() => server.game.tick > t + 5, 'a few steps');
    assert.equal(refused, 1, 'no press');
    sendRaw(back, { mx: 0, my: 0, b: 0, p: 1, t: -1, s: 2 });
    await waitFor(() => refused === 2, 'a real press');
  });
});
