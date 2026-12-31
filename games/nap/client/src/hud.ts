import {
  INK_POINTS,
  PALETTE,
  STEP_HZ,
  type Board,
  type NapPlayerView,
  type NapStateView,
  type ResultMessage,
  type Stage,
} from '@rally/game-nap-server';
import { MINI, drawMini } from './minis.ts';
import { resultLine } from './result.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const nth = (n: number) => `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th'}`;

export interface PadView {
  /** Share of the ink left. */
  left: number;
  drawn: boolean;
  drawing: boolean;
  outOfInk: boolean;
}
export interface Hud {
  render(state: NapStateView, me: string, stage: Stage, pad: PadView, result: ResultMessage | 'pending' | null): void;
  /** Everyone else's boards. */
  minis(state: NapStateView, me: string, stage: Stage, board: (id: string) => Board | undefined): void;
  /** Overrides the game's own banner (errors, "Joining…"); null returns to it. */
  setMessage(title: string | null, sub?: string): void;
  /** Big one-shot title (the stage). */
  flash(text: string, ms: number, sub?: string): void;
}

export function createHud(on: { start(): void; erase(): void; done(): void }): Hud {
  const round = $('round');
  const clock = $('clock');
  const rivals = $('rivals');
  const tools = $('tools');
  const inkBar = $('ink-bar');
  const inkText = $('ink-text');
  const erase = $<HTMLButtonElement>('erase');
  const done = $<HTMLButtonElement>('done');
  const banner = $('banner');
  const title = $('banner-title');
  const sub = $('banner-sub');
  const start = $<HTMLButtonElement>('start');
  start.addEventListener('click', on.start);
  erase.addEventListener('click', on.erase);
  done.addEventListener('click', on.done);
  let override: { title: string; sub: string } | null = null;
  let flash: { text: string; sub: string; until: number } | null = null;
  let lastTitle = '';
  let lastRound = '';
  const cards = new Map<string, { el: HTMLElement; canvas: HTMLCanvasElement; info: HTMLElement; key: string }>();
  const text = (el: HTMLElement, s: string) => {
    if (el.textContent !== s) el.textContent = s;
  };

  /** `t` is plain text; `s` is HTML built from escaped parts. */
  function show(t: string, s: string, { pop = false, high = false } = {}) {
    banner.hidden = t === '' && s === '';
    banner.classList.toggle('high', high);
    if (t !== lastTitle) {
      title.textContent = t;
      title.classList.remove('pop');
      if (pop) {
        void title.offsetWidth; // restart the animation
        title.classList.add('pop');
      }
      lastTitle = t;
    }
    if (sub.innerHTML !== s) sub.innerHTML = s;
  }
  const list = (state: NapStateView) => {
    const players: [string, NapPlayerView][] = [];
    state.players.forEach((p, id) => players.push([id, p]));
    return players;
  };

  return {
    render(state, me, stage, pad, result) {
      const mine = state.players.get(me);
      banner.classList.toggle('results', state.phase === 'over');
      const playing = state.phase === 'draw' || state.phase === 'swarm' || state.phase === 'score';
      round.hidden = clock.hidden = !playing;
      const last = state.round === state.rounds;
      const line = `${last ? 'Last round, ×2' : `Round ${state.round} of ${state.rounds}`} <span>${esc(stage.name)}</span>`;
      if (line !== lastRound) round.innerHTML = lastRound = line;
      const secs = Math.max(0, Math.ceil(state.timer));
      text(clock, state.phase === 'score' ? 'zz' : String(secs));
      clock.classList.toggle('hurry', state.phase === 'draw' && secs <= 3 && !mine?.ready);

      document.documentElement.style.setProperty('--me', PALETTE[(mine?.slot ?? 0) % PALETTE.length]!);
      tools.hidden = state.phase !== 'draw' || !mine?.playing;
      if (!tools.hidden) {
        inkBar.style.width = `${pad.left * 100}%`;
        text(
          inkText,
          pad.outOfInk
            ? 'Out of ink'
            : pad.drawn
              ? `Ink left: worth ${Math.round(INK_POINTS * pad.left)} if it sleeps on`
              : 'Ink: what you save is worth points',
        );
        erase.disabled = !pad.drawn || pad.drawing || mine!.ready;
        done.disabled = !pad.drawn || pad.drawing;
        text(done, mine!.ready ? 'Done! Tap to change' : 'Done');
        done.classList.toggle('on', mine!.ready);
      }

      start.hidden = !(state.phase === 'waiting' && state.isPrivate) || override !== null;
      start.disabled = state.players.size < 2;
      if (override) return show(override.title, override.sub);
      if (state.phase === 'waiting') {
        return show(
          state.code ? 'Do Not Disturb' : 'Getting ready',
          state.code
            ? `<div>${state.players.size < 2 ? 'Share this code with a friend' : `${state.players.size} are here`}</div><div class="code" data-role="code">${esc(state.code)}</div>`
            : 'Waiting for someone to join',
        );
      }
      if (state.phase === 'over') {
        // Whoever came for the next match has no place in this one.
        const players = list(state).filter(([, p]) => p.place > 0);
        players.sort((a, b) => a[1].place - b[1].place || a[1].slot - b[1].slot);
        // A guest's line is there from the start; a signed-in player's waits for the write.
        const told = result && (result !== 'pending' || mine?.guest === false) ? resultLine(result) : null;
        const rows = players
          .map(
            ([id, p]) =>
              `<li class="${id === me ? 'me' : ''}">${p.place}<i style="background:${PALETTE[p.slot % PALETTE.length]}"></i>${id === me ? 'You' : esc(p.name)}<span>${p.slept} slept</span><b>${p.points}</b></li>`,
          )
          .join('');
        const winner = state.players.get(state.winner);
        const tie = players.filter(([, p]) => p.place === 1).length > 1;
        // The winner may have left by now.
        const head =
          state.winner === me ? 'You win!' : winner ? `${winner.name} wins` : tie ? 'A tie!' : 'The match is over';
        return show(
          head,
          `<ol class="places" data-role="places">${rows}</ol>` +
            (told ? `<div class="result" data-role="result" data-kind="${told.kind}">${esc(told.text)}</div>` : '') +
            `<div>Next match in ${Math.max(1, secs)}</div>`,
        );
      }
      if (state.phase === 'score' && mine) {
        if (!mine.playing) return show('', '');
        const place = `${nth(mine.place)} with ${mine.points} points`;
        return show(
          mine.woke < 0 ? 'Still asleep!' : `Awake after ${(mine.woke / STEP_HZ).toFixed(1)} s`,
          `<div class="gain" data-role="gain">+${mine.gained}</div><div>${place}</div>`,
          { pop: true, high: true },
        );
      }
      const now = performance.now();
      if (flash && now < flash.until && !pad.drawing) return show(flash.text, esc(flash.sub), { pop: true });
      flash = null;
      if (mine && !mine.playing) return show('Good timing', 'You are in from the next round', { high: true });
      return show('', '');
    },
    minis(state, me, stage, board) {
      const seen = new Set<string>();
      for (const [id, p] of list(state).sort((a, b) => a[1].slot - b[1].slot)) {
        if (id === me) continue;
        seen.add(id);
        let c = cards.get(id);
        if (!c) {
          const el = document.createElement('div');
          el.className = 'rival';
          const canvas = document.createElement('canvas');
          canvas.width = MINI.width;
          canvas.height = MINI.height;
          const info = document.createElement('div');
          el.append(canvas, info);
          rivals.append(el);
          cards.set(id, (c = { el, canvas, info, key: '' }));
        }
        const mark = state.phase !== 'draw' ? '' : p.ready ? '✓' : p.drawn ? '✎' : '';
        const key = [p.name, p.points, mark, p.connected, p.playing].join('/');
        if (key !== c.key) {
          c.key = key;
          c.el.dataset.name = p.name;
          c.el.classList.toggle('out', !p.connected || !p.playing);
          c.info.innerHTML = `<div class="name"><i style="background:${PALETTE[p.slot % PALETTE.length]}"></i>${esc(p.name)}</div><b>${p.points}</b>${mark ? `<span class="mark">${mark}</span>` : ''}`;
        }
        drawMini(c.canvas, stage, board(id) ?? null, p.slot);
      }
      for (const [id, c] of cards) {
        if (seen.has(id)) continue;
        c.el.remove();
        cards.delete(id);
      }
      rivals.hidden = state.phase === 'waiting';
      // Out of the way of the places, but its room stays: the paper must not move when the next round begins.
      rivals.classList.toggle('away', state.phase === 'over');
    },
    setMessage(t, s = '') {
      override = t === null ? null : { title: t, sub: esc(s) };
      if (override) show(override.title, override.sub);
    },
    flash(t, ms, s = '') {
      flash = { text: t, sub: s, until: performance.now() + ms };
    },
  };
}
