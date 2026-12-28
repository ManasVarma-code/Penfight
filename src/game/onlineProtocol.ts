import type { ChallengeResult } from './challengeProtocol';
import type { FlickCommand, PhysicsEvent, PhysicsSnapshot } from './types';
import type { RankedHistoryEntry } from './ranking';

export type OnlineSide = 'p1' | 'p2';
export type DuelMode = 'guest' | 'ranked' | 'room' | 'challenge';
export type OnlineFlick = Pick<FlickCommand, 'aimRadians' | 'gripOffset01' | 'normalizedPower'>;

export const ONLINE_DESK = 'school_oak';
export const ONLINE_PEN = 'classic_ballpoint';
export const LEGACY_OPENING_FLICK_MULT = 0.52;
export const ONLINE_FRAME_MS = 1000 / 30;

export interface OnlineReplay {
  frames: Array<{ snapshot: PhysicsSnapshot; events: PhysicsEvent[] }>;
  startAt: number;
  endAt: number;
  power: number;
  turbo: boolean;
}

export interface OnlineMatchState {
  duelPhysics?: 'standard' | 'guest';
  revision: number;
  snapshot: PhysicsSnapshot;
  score: Record<OnlineSide, number>;
  surge: Record<OnlineSide, number>;
  turn: OnlineSide;
  round: number;
  shots: number;
  winner: OnlineSide | null;
  deadline: number;
}

// Bank carried charge until each side has had a regular turn.
export function onlineTurboReady(state: OnlineMatchState, side: OnlineSide): boolean {
  return state.surge[side] >= 100 && (!state.duelPhysics || state.shots >= 2);
}

export type OnlineStatus =
  | { status: 'waiting' }
  | { status: 'expired' }
  | {
      status: 'matched';
      side: OnlineSide;
      now: number;
      state: OnlineMatchState;
      replay?: OnlineReplay;
      bot?: { name: string; rivalIndex: number; penId: string; startsAt: number };
      challengeResult?: ChallengeResult;
      ranked?: {
        id: string;
        startsAt: number;
        practice?: boolean;
        privateGame?: boolean;
        players: Record<OnlineSide, { displayName: string; rating: number; penId?: string; character?: string }>;
        result?: RankedHistoryEntry;
      };
    };
