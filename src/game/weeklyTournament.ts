import { live, dayMs as day } from './live';
const weekLength = 7 * day;
const mondayOffset = 3 * day;

export const WEEKLY_REWARDS = [350, 650, 1500] as const;
export const WEEKLY_CLEAN_SWEEP_BONUS = 750;
export type WeeklyProgress = { week: number; wins: number; perfectWins?: number };

const brackets = [
  { name: 'First Bell Cup', rivals: [1, 4, 8] },
  { name: 'After Hours Cup', rivals: [0, 5, 9] },
  { name: 'Chalkline Cup', rivals: [2, 6, 10] },
  { name: 'Desk Legends Cup', rivals: [3, 7, 11] },
] as const;

export function getWeeklyTournament(now = Date.now()) {
  const week = Math.floor((now + mondayOffset) / weekLength);
  const { cup } = live;
  const custom = !!cup.name && cup.monday === week * weekLength - mondayOffset;
  return {
    rewards: custom ? cup.payouts : WEEKLY_REWARDS,
    week,
    endsAt: (week + 1) * weekLength - mondayOffset,
    ...(custom ? {name: cup.name, rivals: cup.levels.map(level => level - 1)}
      : brackets[((week % brackets.length) + brackets.length) % brackets.length]),
  };
}

export function weeklyWins(progress: WeeklyProgress | undefined, week: number) {
  return progress?.week === week ? progress.wins : 0;
}

export function parseWeeklyProgress(value: unknown): WeeklyProgress | undefined {
  if (!value || typeof value !== 'object') return;
  const { week, wins, perfectWins } = value as Partial<WeeklyProgress>;
  if (typeof week === 'number' && Number.isSafeInteger(week) && week >= 0 &&
      typeof wins === 'number' && Number.isInteger(wins) && wins >= 1 && wins <= WEEKLY_REWARDS.length) {
    return typeof perfectWins === 'number' && Number.isInteger(perfectWins) && perfectWins >= 0 && perfectWins <= wins
      ? { week, wins, perfectWins } : { week, wins };
  }
}
