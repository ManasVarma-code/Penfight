export const challengeCode = /^[A-Za-z0-9_-]{16}$/;
export const challengeSite = 'https://pen-fight-aura-wars.manasvig43.workers.dev';
export interface Fighter { name: string; pen: string; avatar?: string; rank?: string }
export interface ChallengeView {
  code: string;
  host: Fighter;
  status: 'waiting' | 'accepted' | 'match finished' | 'expired' | 'already used' | 'revoked';
  expires: number;
  owner?: boolean;
  series?: boolean;
}
export interface ChallengeResult {
  wins: number;
  losses: number;
  lastMatch?: number;
  lastAura: number;
  rankChange?: { name: string; rank: number };
}
export const clientChallengeEvents = [
  'challenge_share_opened', 'challenge_link_copied', 'invite_landing_viewed', 'invite_play_clicked',
  'result_card_generated', 'result_card_shared', 'rematch_clicked', 'leaderboard_viewed', 'leaderboard_shared',
] as const;
export type ChallengeEvent = typeof clientChallengeEvents[number];
export interface ChallengeProof { code: string; device: string; name: string; rematch?: boolean }
export interface ChallengeCommunity { state: string; city: string; school: string }
export const communityScopes = ['Friends', 'School / College', 'City', 'State', 'National'] as const;
export type CommunityScope = typeof communityScopes[number];
export interface ChallengeRival { name: string; wins: number; losses: number; lastMatch: number; lastAura: number }
export interface CommunityRow { name: string; wins: number; rank: number; mine: boolean }
