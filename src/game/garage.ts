import { live } from './live';
import { getPenById, ORIGINAL_RIVAL_COUNT } from './content';
import type { OpponentSpec, PenSpec, PenUpgradePart, ProfileV1 } from './types';
import { getPenRequirement } from './progression';

export const MAX_PEN_UPGRADE_LEVEL = 5;

const UPGRADE_COSTS = {
  grip: [90, 150, 240, 360, 520],
  nib: [120, 210, 300, 390, 480],
} satisfies Record<PenUpgradePart, number[]>;

export function getPenUpgradeLevel(profile: ProfileV1, penId: string, part: PenUpgradePart): number {
  return (part === 'grip' ? profile.penGripLevels : profile.penMastery)[penId] ?? 0;
}

export function penFittings(profile: ProfileV1, id: string) {
  return { grip: getPenUpgradeLevel(profile, id, 'grip'), nib: getPenUpgradeLevel(profile, id, 'nib') };
}

export function getPenUpgradeCost(part: PenUpgradePart, level: number): number | undefined {
  const cost = UPGRADE_COSTS[part][level];
  return cost === undefined ? undefined : Math.round(cost * live.upgradePercent / 100);
}

export function isPenPurchaseUnlocked(profile: ProfileV1, pen: PenSpec): boolean {
  return getPenRequirement(pen.requiredTournamentWins, profile.defeatedRivals).met;
}

export function getTournamentPen(profile: ProfileV1, pen: PenSpec): PenSpec {
  return fittedPen(pen, penFittings(profile, pen.id));
}

// National rivals equip the same parts and respect the same cap as players.
export function rivalFittings(index: number) {
  const stage = index - ORIGINAL_RIVAL_COUNT;
  if (stage < 0) return undefined;
  const bossBonus = stage % 4 === 3 ? 1 : 0;
  const grip = Math.min(MAX_PEN_UPGRADE_LEVEL, 3 + Math.floor(stage / 9) + bossBonus);
  const nib = Math.min(MAX_PEN_UPGRADE_LEVEL, 2 + Math.floor(stage / 6) + bossBonus);
  return { grip, nib };
}

export function getRivalPen(rival: OpponentSpec): PenSpec {
  const pen = getPenById(rival.penId);
  const parts = rivalFittings(rival.index);
  return parts ? fittedPen(pen, parts) : pen;
}

function fittedPen(pen: PenSpec, { grip: gripLevel, nib: nibLevel }: { grip: number; nib: number }): PenSpec {
  return {
    ...pen,
    impactGrip: (pen.impactGrip ?? 1) * (1 + gripLevel * live.grip / 100),
    power: pen.power * (1 + nibLevel * live.nib / 100),
  };
}
