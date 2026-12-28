import { randomInt } from 'node:crypto';
import { AURA_DIVISIONS, getAuraRank } from '../src/game/ranking';
import type { OpponentSpec } from '../src/game/types';
import { TOURNAMENT_LADDER } from '../src/game/content';

const configuredWait = Number(process.env.BOT_FALLBACK_WAIT_MS ?? 13_500);
export const botWaitMs = Number.isSafeInteger(configuredWait) && configuredWait >= 500 && configuredWait <= 40_000
  ? configuredWait : 13_500;
export const botFallbackEnabled = process.env.BOT_FALLBACK_ENABLED?.toLowerCase() !== 'false';
export const queuePresenceMs = 8_000;

export function selectOnlineRival(level: unknown): OpponentSpec {
  const index = typeof level === 'number' && Number.isSafeInteger(level) ? Math.max(0, level) : 0;
  // A level hint only affects practice, never ranked pairing or rewards.
  return TOURNAMENT_LADDER[Math.min(TOURNAMENT_LADDER.length - 1, index)];
}

export function rankedPracticeLevel(rating: number) {
  const division = getAuraRank(rating).position;
  return Math.round(division * (TOURNAMENT_LADDER.length - 1) / (AURA_DIVISIONS.length - 1));
}

// Keep portrait and name together. Skill comes separately from the player's progress.
const cast = TOURNAMENT_LADDER.filter(rival => !rival.name.startsWith('Principal'));
let remaining: OpponentSpec[] = [];
let previous: OpponentSpec | undefined;
export function nextPracticeFighter() {
  if (!remaining.length) remaining = [...cast];
  let index = randomInt(remaining.length);
  if (remaining[index] === previous) index = (index + 1) % remaining.length;
  const [fighter] = remaining.splice(index, 1);
  previous = fighter;
  return { name: fighter.name.split(' ')[0], rivalIndex: fighter.index };
}

type QueueEvent = 'online_queue_entered' | 'online_human_matched' | 'online_bot_fallback_started'
  | 'online_bot_match_completed' | 'online_queue_cancelled';

export function logQueue(name: QueueEvent, player: { id: string; joined: number }, now: number,
  detail?: { reason?: 'cancelled' | 'idle'; match?: string }) {
  console.info(JSON.stringify({ event: name, search_id: player.id, at: new Date(now).toISOString(),
    wait_ms: name === 'online_bot_match_completed' ? undefined : Math.max(0, now - player.joined), ...detail }));
}
