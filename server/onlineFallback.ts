import type { OpponentSpec } from '../src/game/types';
import { TOURNAMENT_LADDER } from '../src/game/content';

const configuredWait = Number(process.env.BOT_FALLBACK_WAIT_MS ?? 13_500);
export const botWaitMs = Number.isSafeInteger(configuredWait) && configuredWait >= 500 && configuredWait <= 40_000
  ? configuredWait : 13_500;
export const botFallbackEnabled = process.env.BOT_FALLBACK_ENABLED?.toLowerCase() !== 'false';
export const queuePresenceMs = 8_000;

export function selectOnlineRival(level: unknown): OpponentSpec {
  const index = typeof level === 'number' && Number.isSafeInteger(level) ? Math.max(0, level) : 0;
  // Advance one rival for roughly every two campaign clears. Keep school rivals in the pool.
  return TOURNAMENT_LADDER[Math.min(TOURNAMENT_LADDER.length - 1, 23, Math.floor(index / 2))];
}

type QueueEvent = 'online_queue_entered' | 'online_human_matched' | 'online_bot_fallback_started'
  | 'online_bot_match_completed' | 'online_queue_cancelled';

export function logQueue(name: QueueEvent, player: { id: string; joined: number }, now: number,
  detail?: { reason?: 'cancelled' | 'idle'; match?: string }) {
  console.info(JSON.stringify({ event: name, search_id: player.id, at: new Date(now).toISOString(),
    wait_ms: name === 'online_bot_match_completed' ? undefined : Math.max(0, now - player.joined), ...detail }));
}
