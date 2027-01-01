import { Mode, PALETTE, type ResultMessage, type IcePlayerView, type IceStateView } from '@rally/game-ice-server';
import { resultLine } from './result.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const color = (slot: number) => PALETTE[slot % PALETTE.length]!;

export interface Hud {
  render(state: IceStateView, me: string, result: ResultMessage | 'pending' | null, tip: string, thaw: number): void;
  /** The names over the others: `head` finds where, false = off screen. */
  tags(state: IceStateView, me: string, head: (id: string, out: { x: number; y: number }) => boolean): void;
  /** Overrides the game's own banner (errors, "Joining…"); null returns to it. */
  setMessage(title: string | null, sub?: string): void;
  /** Big one-shot title ("Hold on!"). */
  flash(text: string, ms: number, sub?: string): void;
}

export function createHud(on: { start(): void }): Hud {
  const round = $('round');
  const clock = $('clock');
  const scores = $('scores');
  const layer = $('tags');
  const tipBox = $('tip');
  const banner = $('banner');
  const title = $('banner-title');
  const sub = $('banner-sub');
  const start = $<HTMLButtonElement>('start');
  start.addEventListener('click', on.start);
  let override: { title: string; sub: string } | null = null;
  let flash: { text: string; sub: string; until: number } | null = null;
  let lastTitle = '';
  let lastRound = '';
  const chips = new Map<string, { el: HTMLElement; key: string }>();
  const labels = new Map<string, HTMLElement>();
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
  const list = (state: IceStateView) => {
    const players: [string, IcePlayerView][] = [];
    state.players.forEach((p, id) => players.push([id, p]));
    return players;
  };

  /** In the water, or only watching this round. */
  const wet = (state: IceStateView, p: IcePlayerView) =>
    (state.phase === 'play' || state.phase === 'score') && (!p.playing || p.mode === Mode.out);

  function points(state: IceStateView, me: string) {
    const seen = new Set<string>();
    const all = list(state).sort((a, b) => Number(b[0] === me) - Number(a[0] === me) || a[1].slot - b[1].slot);
    for (const [id, p] of all) {
      seen.add(id);
      let c = chips.get(id);
      if (!c) {
        const el = document.createElement('div');
        scores.append(el);
        chips.set(id, (c = { el, key: '' }));
      }
      const key = [p.name, p.fish, p.connected, p.slot, id === state.dry, wet(state, p)].join('/');
      if (key === c.key) continue;
      c.key = key;
      c.el.className = `chip${id === me ? ' me' : ''}${id === state.dry ? ' dry' : ''}${p.connected ? '' : ' out'}${wet(state, p) ? ' wet' : ''}`;
      const fish = Array.from({ length: state.fish }, (_, i) => `<b class="${i < p.fish ? 'on' : ''}"></b>`).join('');
      c.el.innerHTML = `<i style="background:${color(p.slot)}"></i><span>${id === me ? 'You' : esc(p.name)}</span><em>${fish}</em>`;
    }
    for (const [id, c] of chips) {
      if (seen.has(id)) continue;
      c.el.remove();
      chips.delete(id);
    }
    scores.hidden = state.phase === 'waiting';
    scores.classList.toggle('away', state.phase === 'over');
  }

  return {
    render(state, me, result, tip, thaw) {
      const mine = state.players.get(me);
      document.documentElement.style.setProperty('--me', color(mine?.slot ?? 0));
      banner.classList.toggle('results', state.phase === 'over');
      const playing = state.phase === 'ready' || state.phase === 'play' || state.phase === 'score';
      round.hidden = clock.hidden = !playing;
      const line = `Round ${state.round} <span>First to ${state.fish} fish</span>`;
      if (line !== lastRound) round.innerHTML = lastRound = line;
      const secs = Math.max(0, Math.ceil(state.timer));
      const cold = Math.max(0, Math.ceil(thaw));
      // How long the ice will last; after that, the sun.
      const sunny = state.phase === 'play' && cold === 0;
      text(clock, sunny ? '' : state.phase === 'play' ? String(cold) : state.phase === 'ready' ? '…' : '✓');
      clock.classList.toggle('sunny', sunny);
      clock.classList.toggle('hurry', state.phase === 'play' && cold > 0 && cold <= 5);
      points(state, me);
      tipBox.hidden = tip === '' || override !== null;
      text(tipBox, tip);

      start.hidden = !(state.phase === 'waiting' && state.isPrivate) || override !== null;
      start.disabled = state.players.size < 2;
      if (override) return show(override.title, override.sub);
      if (state.phase === 'waiting') {
        return show(
          state.code ? 'Thin Ice' : 'Getting ready',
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
              `<li class="${id === me ? 'me' : ''}">${p.place}<i style="background:${color(p.slot)}"></i>${id === me ? 'You' : esc(p.name)}<b>${'<em class="fish"></em>'.repeat(p.fish) || '–'}</b></li>`,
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
      if (state.phase === 'ready') {
        const most = Math.max(...list(state).map(([, p]) => p.fish));
        const one = (mine?.fish ?? 0) === state.fish - 1 ? 'One more fish and you win' : '';
        const first = state.round === 1 ? 'Stay dry to the last' : '';
        const danger = most === state.fish - 1 ? 'Somebody needs only one more fish' : 'Fresh ice for everybody';
        return show(`Round ${state.round}`, one || first || danger, { pop: true, high: true });
      }
      if (state.phase === 'score') {
        const r = state.players.get(state.dry);
        const title = !r ? 'All wet!' : state.dry === me ? 'Your fish!' : `${r.name} stays dry`;
        return show(title, r ? `${r.fish} of ${state.fish} fish` : 'Nobody gets the fish', { pop: true, high: true });
      }
      const now = performance.now();
      if (flash && now < flash.until) return show(flash.text, esc(flash.sub), { pop: true, high: true });
      flash = null;
      return show('', '');
    },
    tags(state, me, head) {
      const at = { x: 0, y: 0 };
      const seen = new Set<string>();
      if (state.phase !== 'waiting' && state.phase !== 'over')
        state.players.forEach((p, id) => {
          if (id === me || !p.playing || p.mode === Mode.out) return;
          if (!head(id, at) || at.x < -40 || at.y < 40 || at.x > innerWidth + 40 || at.y > innerHeight) return;
          seen.add(id);
          let el = labels.get(id);
          if (!el) {
            el = document.createElement('div');
            layer.append(el);
            labels.set(id, el);
          }
          text(el, p.name);
          el.hidden = false;
          el.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px) translate(-50%, -100%)`;
        });
      for (const [id, el] of labels) {
        if (!state.players.get(id)) {
          el.remove();
          labels.delete(id);
        } else if (!seen.has(id)) el.hidden = true;
      }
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
