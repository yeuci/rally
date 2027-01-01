import type { Phase, ResultMessage, UnlockedAchievement } from '@rally/game-scarf-server';

/** The `result` message on the match-over screen: validation, the line shown, and which match a message belongs to. */

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A well-formed `ResultMessage`, or null (a server message is still input: never trust its shape). */
export function parseResultMessage(raw: unknown): ResultMessage | null {
  if (!isObj(raw) || typeof raw.matchId !== 'string') return null;
  const matchId = raw.matchId;
  if (raw.recorded === false) {
    return raw.reason === 'guest' || raw.reason === 'unavailable'
      ? { matchId, recorded: false, reason: raw.reason }
      : null;
  }
  if (raw.recorded !== true) return null;
  const boards: Record<string, { score: number; rank: number }> = {};
  if (isObj(raw.boards)) {
    for (const [key, b] of Object.entries(raw.boards)) {
      if (isObj(b) && typeof b.score === 'number' && typeof b.rank === 'number' && b.rank >= 1) {
        boards[key] = { score: b.score, rank: b.rank };
      }
    }
  }
  const unlocked: UnlockedAchievement[] = [];
  if (Array.isArray(raw.unlocked)) {
    for (const a of raw.unlocked) {
      if (isObj(a) && typeof a.key === 'string' && typeof a.title === 'string') {
        unlocked.push({ key: a.key, title: a.title, icon: typeof a.icon === 'string' && a.icon ? a.icon : null });
      }
    }
  }
  return { matchId, recorded: true, boards, unlocked };
}

/** The match-over line, as plain text (the HUD escapes it). */
export function resultLine(result: ResultMessage | 'pending'): {
  kind: 'recorded' | 'guest' | 'unavailable' | 'pending';
  text: string;
} {
  if (result === 'pending') return { kind: 'pending', text: 'Saving your result…' };
  if (!result.recorded) {
    return result.reason === 'guest'
      ? { kind: 'guest', text: 'Guest: sign in to keep your wins' }
      : { kind: 'unavailable', text: 'Result not saved' };
  }
  const parts: string[] = [];
  const { wins, length } = result.boards;
  if (wins) parts.push(`Wins #${wins.rank}`);
  // The board counts in decimetres.
  if (length) parts.push(`Longest scarf ${(length.score / 10).toFixed(1)} m (#${length.rank})`);
  for (const a of result.unlocked) parts.push(`${a.icon ?? '🏅'} ${a.title} unlocked`);
  return { kind: 'recorded', text: parts.join(' · ') || 'Result saved' };
}

/** How much earlier than this client sees the match end its result may arrive (patches can trail messages). */
const EARLY_MS = 2000;

/** Feed it every message and every frame's phase; `current()` is what belongs to the match on screen. */
export class MatchResultView {
  private result: ResultMessage | null = null;
  private receivedAt = -Infinity;
  private endSeenAt = -Infinity;
  private ending = false;

  receive(result: ResultMessage, now: number): void {
    this.result = result;
    this.receivedAt = now;
  }
  observe(phase: Phase, now: number): void {
    const ending = phase === 'over';
    if (ending && !this.ending) this.endSeenAt = now;
    if (!ending && this.ending) this.result = null;
    this.ending = ending;
  }
  current(): ResultMessage | 'pending' | null {
    if (!this.ending) return null;
    return this.result && this.receivedAt >= this.endSeenAt - EARLY_MS ? this.result : 'pending';
  }
}
