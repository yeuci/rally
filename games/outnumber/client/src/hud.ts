import {
  FLIP_WARNING,
  GOAL,
  PALETTE,
  type ResultMessage,
  type OutnumberPlayerView,
  type OutnumberStateView,
} from '@rally/game-outnumber-server';
import { resultLine } from './result.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const WATCHING = 0,
  DOWN = 2;

export interface Hud {
  render(state: OutnumberStateView, me: string, result: ResultMessage | 'pending' | null): void;
  /** Overrides the game's own banner (errors, "Joining…"); null returns to it. */
  setMessage(title: string | null, sub?: string): void;
  /** Big one-shot title (GO!). */
  flash(text: string, ms: number, sub?: string): void;
  /** The dash button: `wait` 0 (ready) … 1 (just used); null hides it. */
  dash(wait: number | null): void;
  /** "+12" rising from a spot on screen. */
  pop(x: number, y: number, text: string, color: string, big?: boolean): void;
  hint(text: string | null): void;
  /** Who ate you, for the wait. */
  setEatenBy(name: string): void;
}

export function createHud(onStart: () => void): Hud {
  const scores = $('scores');
  const banner = $('banner');
  const title = $('banner-title');
  const sub = $('banner-sub');
  const hint = $('hint');
  const pops = $('pops');
  const clock = $('clock');
  const time = $('time');
  const flipEl = $('flip');
  const dash = $('dash');
  const tint = $('tint');
  const start = $<HTMLButtonElement>('start');
  start.addEventListener('click', onStart);
  let override: { title: string; sub: string } | null = null;
  let flash: { text: string; sub: string; until: number } | null = null;
  let lastTitle = '';
  let lastScores = '';
  let eatenBy = 'Eaten!';

  /** `t` is plain text; `s` is HTML built from escaped parts. */
  function show(t: string, s: string, big = false) {
    banner.hidden = t === '' && s === '';
    if (t !== lastTitle) {
      title.textContent = t;
      title.classList.remove('pop');
      if (big) {
        void title.offsetWidth; // restart the animation
        title.classList.add('pop');
      }
      lastTitle = t;
    }
    title.classList.toggle('big', big && t.length <= 3);
    if (sub.innerHTML !== s) sub.innerHTML = s;
  }

  return {
    render(state, me, result) {
      const players: [string, OutnumberPlayerView][] = [];
      state.players.forEach((p, id) => players.push([id, p]));
      players.sort(
        (a, b) =>
          Number(a[1].status === WATCHING) - Number(b[1].status === WATCHING) ||
          b[1].n - a[1].n ||
          a[1].slot - b[1].slot,
      );
      const html = players
        .map(([id, p]) => {
          const cls = `chip${id === me ? ' me' : ''}${p.status === WATCHING ? ' out' : ''}`;
          const n = state.phase === 'waiting' || p.status === WATCHING ? '' : p.n;
          return `<div class="${cls}" data-name="${esc(p.name)}"><i style="background:${PALETTE[p.slot % PALETTE.length]}"></i><span class="name">${id === me ? 'You' : esc(p.name)}</span>${n === '' ? '' : `<b>${n}</b>`}</div>`;
        })
        .join('');
      // The places say it all, and need the room on a small screen.
      scores.hidden = state.phase === 'over';
      if (html !== lastScores) scores.innerHTML = lastScores = html;

      const playing = state.phase === 'play';
      clock.hidden = !playing;
      $('labels').hidden = state.phase === 'over';
      tint.classList.toggle('on', playing && state.flip > 0);
      if (playing) {
        const t = Math.ceil(state.timer);
        const text = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
        if (time.textContent !== text) time.textContent = text;
        const soon = state.flip === 0 && state.flipIn <= FLIP_WARNING * 10;
        const f =
          state.flip > 0 ? `Small eats big ${Math.ceil(state.flip / 10)}` : `Flip in ${Math.ceil(state.flipIn / 10)}`;
        if (flipEl.textContent !== f) flipEl.textContent = f;
        flipEl.classList.toggle('on', state.flip > 0);
        flipEl.classList.toggle('soon', soon);
      }

      const mine = state.players.get(me);
      banner.classList.toggle('results', state.phase === 'over');
      start.hidden = !(state.phase === 'waiting' && state.isPrivate) || override !== null;
      start.disabled = players.length < 2;
      if (override) return show(override.title, override.sub);
      const now = performance.now();
      if (flash && now < flash.until) return show(flash.text, esc(flash.sub), true);
      flash = null;

      const name = (id: string) => (id === me ? 'You' : (state.players.get(id)?.name ?? 'Someone'));
      switch (state.phase) {
        case 'waiting':
          return show(
            'Waiting for players',
            state.code
              ? `<div>Share this code with a friend</div><div class="code" data-role="code">${esc(state.code)}</div>`
              : '<div>Starting soon</div>',
          );
        case 'countdown':
          return show(String(Math.max(1, Math.ceil(state.timer))), `Eat lower numbers. First to ${GOAL} wins`, true);
        case 'play':
          if (mine?.status === WATCHING) return show('', 'You play in the next match');
          if (mine?.status === DOWN) return show(eatenBy, `Back in ${Math.max(1, Math.ceil(mine.respawn / 10))}`);
          return show('', '');
        case 'over': {
          const placed = players.filter(([, p]) => p.place > 0).sort((a, b) => a[1].place - b[1].place);
          // A guest's line is there from the start; a signed-in player's waits for the write.
          const line = result && (result !== 'pending' || mine?.guest === false) ? resultLine(result) : null;
          const list = placed
            .slice(0, 5)
            .map(
              ([id, p]) =>
                `<li class="${id === me ? 'me' : ''}">${p.place}<i style="background:${PALETTE[p.slot % PALETTE.length]}"></i>${id === me ? 'You' : esc(p.name)}<b>${p.n}</b><span>${p.bites} eaten</span></li>`,
            )
            .join('');
          return show(
            state.winner === me ? 'You win!' : `${name(state.winner)} wins`,
            `<ol class="places" data-role="places">${list}</ol>` +
              (line ? `<div class="result" data-role="result" data-kind="${line.kind}">${esc(line.text)}</div>` : '') +
              `<div>Next match in ${Math.max(1, Math.ceil(state.timer))}</div>`,
          );
        }
      }
    },
    setMessage(t, s = '') {
      override = t === null ? null : { title: t, sub: esc(s) };
      if (override) show(override.title, override.sub);
    },
    flash(text, ms, s = '') {
      flash = { text, sub: s, until: performance.now() + ms };
    },
    pop(x, y, text, color, big = false) {
      if (pops.childElementCount > 14) return;
      const el = document.createElement('div');
      el.className = `pop${big ? ' big' : ''}`;
      el.style.setProperty('--c', color);
      el.style.transform = `translate(${x}px, ${y}px)`;
      el.textContent = text;
      el.addEventListener('animationend', () => el.remove());
      pops.appendChild(el);
    },
    dash(wait) {
      dash.hidden = wait === null;
      if (wait === null) return;
      dash.style.setProperty('--wait', wait.toFixed(2));
      dash.classList.toggle('waiting', wait > 0);
    },
    setEatenBy(name) {
      eatenBy = `Eaten by ${name}`;
    },
    hint(text) {
      hint.classList.toggle('gone', text === null);
      if (text !== null && hint.textContent !== text) hint.textContent = text;
    },
  };
}
