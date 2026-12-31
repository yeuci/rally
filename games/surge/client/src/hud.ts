import { PALETTE, type ResultMessage, type SurgePlayerView, type SurgeStateView } from '@rally/game-surge-server';
import { resultLine } from './result.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const RACING = 1,
  RING = 2,
  OUT = 3;

export interface Hud {
  render(state: SurgeStateView, me: string, result: ResultMessage | 'pending' | null): void;
  /** Overrides the game's own banner (errors, "Joining…"); null returns to it. */
  setMessage(title: string | null, sub?: string): void;
  /** Big one-shot title (GO!). */
  flash(text: string, ms: number, sub?: string): void;
  /** "+12" rising from a spot on screen. */
  pop(x: number, y: number, text: string, color: string, big?: boolean): void;
  hint(text: string | null): void;
}

export function createHud(onStart: () => void): Hud {
  const scores = $('scores');
  const banner = $('banner');
  const title = $('banner-title');
  const sub = $('banner-sub');
  const hint = $('hint');
  const pops = $('pops');
  const start = $<HTMLButtonElement>('start');
  start.addEventListener('click', onStart);
  let override: { title: string; sub: string } | null = null;
  let flash: { text: string; sub: string; until: number } | null = null;
  let lastTitle = '';
  let lastScores = '';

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
      const players: [string, SurgePlayerView][] = [];
      state.players.forEach((p, id) => players.push([id, p]));
      const live = (p: SurgePlayerView) => (p.status === RACING || p.status === RING ? 1 : 0);
      players.sort((a, b) => live(b[1]) - live(a[1]) || b[1].n - a[1].n || a[1].slot - b[1].slot);
      const html = players
        .map(([id, p]) => {
          const cls = `chip${id === me ? ' me' : ''}${live(p) ? '' : ' out'}`;
          const n = state.phase === 'waiting' || p.status === 0 ? '' : p.status === OUT ? '✕' : p.n;
          return `<div class="${cls}" data-name="${esc(p.name)}"><i style="background:${PALETTE[p.slot % PALETTE.length]}"></i><span class="name">${id === me ? 'You' : esc(p.name)}</span>${n === '' ? '' : `<b>${n}</b>`}</div>`;
        })
        .join('');
      // The places say it all, and need the room on a small screen.
      scores.hidden = state.phase === 'over';
      if (html !== lastScores) scores.innerHTML = lastScores = html;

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
          return show(String(Math.max(1, Math.ceil(state.timer))), 'Each gate works only once', true);
        case 'race':
          if (mine?.status === RING) return show('', "You're in! Waiting for the others");
          if (mine?.status === 0) return show('', 'You run in the next match');
          return show('', '');
        case 'ready':
          return show('Get ready', 'Last crowd standing wins', true);
        case 'fight':
          if (mine?.status === OUT) return show("You're out", 'Watch the rest of the fight');
          return show('', '');
        case 'over': {
          const placed = players.filter(([, p]) => p.place > 0).sort((a, b) => a[1].place - b[1].place);
          // A guest's line is there from the start; a signed-in player's waits for the write.
          const line = result && (result !== 'pending' || mine?.guest === false) ? resultLine(result) : null;
          const list = placed
            .slice(0, 5)
            .map(
              ([id, p]) =>
                `<li class="${id === me ? 'me' : ''}">${p.place}<i style="background:${PALETTE[p.slot % PALETTE.length]}"></i>${id === me ? 'You' : esc(p.name)}<span>brought ${p.entered}</span></li>`,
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
    hint(text) {
      hint.classList.toggle('gone', text === null);
      if (text !== null && hint.textContent !== text) hint.textContent = text;
    },
  };
}
