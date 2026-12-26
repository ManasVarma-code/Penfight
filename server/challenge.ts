import { createHash, randomBytes } from 'node:crypto';
import { regions } from '../src/game/social';
import type { ChallengeResult, ChallengeView, Fighter, ChallengeCommunity, CommunityScope, CommunityRow, ChallengeRival } from '../src/game/challengeProtocol';

export const DAY = 86_400_000;
export const TTL = 7 * DAY;
export const devicePattern = /^[a-f0-9]{64}$/;
const envInt = (value: string | undefined, fallback: number, max: number) =>
  value && /^\d+$/.test(value) ? Math.min(Number(value), max) : fallback;
const aura = envInt(process.env.CHALLENGE_REWARD_AURA, 250, 10_000);
const dailyCap = envInt(process.env.CHALLENGE_REWARD_DAILY_LIMIT, 5, 100);
export const digest = (value: string) => createHash('sha256').update(value).digest('hex');

interface Player { device: string; account?: string; fighter: Fighter }
interface Invite { host: Player; guest?: Player; expires: number; revoked?: boolean; finished?: number }
interface Referral { code: string; at: number; host: Player; guest: Player; aura: number; match: string }
interface Duel {
  code: string; at: number; winner: string; rankChange?: ChallengeResult['rankChange'];
}
interface Event { name: string; at: number; code?: string; actor?: string; inviter?: string; match?: string; source?: string; platform?: string; campaign?: string }
export interface ChallengeState {
  invites: Record<string, Invite>;
  referrals: Referral[];
  duels: Record<string, Duel>;
  links: Record<string, string>;
  events: Event[];
  community?: Record<string, ChallengeCommunity>;
}
export type ChallengeMutation = <T>(fn: (state: ChallengeState) => T) => Promise<T>;
export const initialState = (): ChallengeState => ({ invites: {}, referrals: [], duels: {}, links: {}, events: [] });

export class ChallengeError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
function canonical(state: ChallengeState, player: Pick<Player, 'device' | 'account'>) {
  return player.account ?? state.links[player.device] ?? player.device;
}
function same(state: ChallengeState, a: Player, b: Player) {
  return a.device === b.device || canonical(state, a) === canonical(state, b);
}
export function event(state: ChallengeState, name: string, options: Omit<Event, 'name'|'at'> = {}, at = Date.now()) {
  const invite = options.code && state.invites[options.code];
  state.events.push({ at, name, ...options, inviter: invite ? canonical(state, invite.host) : undefined });
  if (state.events.length > 30_000) state.events.splice(0, 1000);
}
export function rememberPlayer(state: ChallengeState, player: Player) {
  if (player.account && !state.links[player.device]) {
    state.links[player.device] = player.account;
    if (Object.values(state.invites).some(invite =>
      (invite.host.device === player.device && !invite.host.account) ||
      (invite.guest?.device === player.device && !invite.guest.account))) {
      event(state, 'signup_after_guest', { actor: player.account });
    }
  }
}
export function createInvite(state: ChallengeState, host: Player, now = Date.now()) {
  // Retain completed outcomes separately. Expired invite metadata remains available for 30 days.
  for (const [key, invite] of Object.entries(state.invites)) {
    if (invite.expires < now - 30 * DAY && !invite.finished) delete state.invites[key];
  }
  const code = randomBytes(12).toString('base64url');
  state.invites[code] = { host, expires: now + TTL };
  event(state, 'challenge_created', { code, actor: canonical(state, host) }, now);
  return viewInvite(state, code, host, now);
}
export function viewInvite(state: ChallengeState, code: string, player?: Player, now = Date.now()): ChallengeView {
  const invite = state.invites[code];
  if (!invite) throw new ChallengeError(404, 'Challenge not found.');
  const owner = !!player && same(state, invite.host, player);
  const member = owner || !!(player && invite.guest && same(state, invite.guest, player));
  return { code, host: invite.host.fighter, expires: invite.expires, owner,
    status: invite.revoked ? 'revoked' : invite.expires <= now ? 'expired' :
      invite.guest && player && !member ? 'already used' : invite.finished ? 'match finished' :
      invite.guest ? 'accepted' : 'waiting' };
}
export function revokeInvite(state: ChallengeState, code: string, player: Player) {
  if (!viewInvite(state, code, player).owner) throw new ChallengeError(403, 'Only the challenger can revoke this link.');
  state.invites[code].revoked = true;
}
export function reserveSeat(state: ChallengeState, code: string, player: Player, now = Date.now()) {
  const view = viewInvite(state, code, player, now);
  if (['expired', 'already used', 'revoked'].includes(view.status)) {
    throw new ChallengeError(409, 'This challenge is ' + view.status + '. Create your own.');
  }
  const invite = state.invites[code];
  if (view.owner) {
    if (invite.host.account && player.account && invite.host.account !== player.account) {
      throw new ChallengeError(409, 'Open this challenge on a different device.');
    }
    return 'p1' as const;
  }
  if (!invite.guest) {
    invite.guest = player;
    if (!player.account && !Object.values(state.invites).some(other =>
      other !== invite && (other.guest?.device === player.device || other.host.device === player.device))) {
      event(state, 'guest_created', { code, actor: canonical(state, player) }, now);
    }
    event(state, 'invite_accepted', { code, actor: canonical(state, player) }, now);
  }
  return 'p2' as const;
}
export function finishDuel(state: ChallengeState, code: string, match: string, winner: 'p1'|'p2', now = Date.now()) {
  const invite = state.invites[code];
  if (!invite?.guest || state.duels[match]) return;
  const first = !invite.finished;
  invite.finished ??= now;
  const winningPlayer = winner === 'p1' ? invite.host : invite.guest;
  const community = state.community?.[canonical(state, winningPlayer)];
  const scope = community?.city ? 'City' : community?.state ? 'State' : undefined;
  const before = scope ? challengeStandings(state, winningPlayer, scope).find(row => row.mine)?.rank : undefined;
  const duel: Duel = state.duels[match] = { code, at: now, winner };
  if (scope && community) {
    const rank = challengeStandings(state, winningPlayer, scope).find(row => row.mine)?.rank;
    if (rank && rank !== before) duel.rankChange = { rank, name: community.city || community.state };
  }
  event(state, first ? 'first_match_completed' : 'rematch_completed', { code, match, actor: canonical(state, invite.guest) }, now);
  if (!first || !aura || same(state, invite.host, invite.guest) ||
    state.referrals.some(referral => same(state, referral.guest, invite.guest!)) ||
    state.referrals.filter(referral => Math.floor(referral.at / DAY) === Math.floor(now / DAY) &&
      same(state, referral.host, invite.host)).length >= dailyCap) {
    if (first) event(state, 'referral_ineligible', { code, match }, now);
    return;
  }
  state.referrals.push({ code, match, at: now, host: invite.host, guest: invite.guest, aura });
  event(state, 'referral_reward_granted', { code, match, actor: canonical(state, invite.guest) }, now);
}
export function rewardReceipts(state: ChallengeState, player: Player) {
  const eligible = (candidate: Player) => player.account
    ? canonical(state, candidate) === player.account
    : candidate.device === player.device && !candidate.account;
  return state.referrals.filter(row => eligible(row.host) || eligible(row.guest))
    .map(row => ({ id: 'referral_' + row.match, amount: row.aura }));
}
export function rivalry(state: ChallengeState, code: string, side: 'p1'|'p2'): ChallengeResult {
  const invite = state.invites[code];
  const result: ChallengeResult = { wins: 0, losses: 0, lastAura: 0 };
  if (!invite?.guest) return result;
  const self = side === 'p1' ? invite.host : invite.guest;
  const opponent = side === 'p1' ? invite.guest : invite.host;
  for (const [id, duel] of Object.entries(state.duels)) {
    const pair = state.invites[duel.code];
    if (!pair?.guest) continue;
    const ownSide = same(state, pair.host, self) && same(state, pair.guest, opponent) ? 'p1' :
      same(state, pair.host, opponent) && same(state, pair.guest, self) ? 'p2' : undefined;
    if (!ownSide) continue;
    if (duel.winner === ownSide) result.wins++; else result.losses++;
    if (!result.lastMatch || duel.at >= result.lastMatch) {
      result.lastMatch = duel.at;
      result.lastAura = state.referrals.find(row => row.match === id)?.aura ?? 0;
      result.rankChange = duel.winner === ownSide ? duel.rankChange : undefined;
    }
  }
  return result;
}

export function normalizeCommunity(input: unknown): ChallengeCommunity {
  const raw = input as Partial<ChallengeCommunity> | null;
  const normalize = (value: unknown) => typeof value === 'string'
    ? value.normalize('NFKC').replace(/[^\p{L}\p{M}\p{N} &'().-]/gu, ' ').trim().replace(/\s+/g, ' ').slice(0, 60) : '';
  const state = regions.find(region => region.toLowerCase() === normalize(raw?.state).toLowerCase()) ?? '';
  const city = state ? normalize(raw?.city) : '';
  const school = city ? normalize(raw?.school) : '';
  if (/\b(?:fuck|shit|bitch|cunt|nigger|chutiya|madarchod)\b/i.test(city + ' ' + school)) {
    throw new ChallengeError(400, 'Enter a school or city name without offensive language.');
  }
  return { state, city, school };
}

export function challengeStandings(state: ChallengeState, player: Player, scope: CommunityScope): CommunityRow[] {
  const me = canonical(state, player);
  const community = state.community?.[me];
  const totals = new Map<string, { name: string; wins: number }>();
  const friends = new Set([me]);
  for (const duel of Object.values(state.duels)) {
    const invite = state.invites[duel.code];
    if (!invite?.guest) continue;
    const winner = duel.winner === 'p1' ? invite.host : invite.guest;
    const first = canonical(state, invite.host);
    const second = canonical(state, invite.guest);
    if (first === me) friends.add(second);
    if (second === me) friends.add(first);
    const id = canonical(state, winner);
    totals.set(id, { name: winner.fighter.name, wins: (totals.get(id)?.wins ?? 0) + 1 });
  }
  const key = (label: string) => label.normalize('NFKC').toLocaleLowerCase('en-IN').replace(/[^\p{L}\p{M}\p{N}]/gu, '');
  return [...totals].filter(([id]) => {
    if (scope === 'Friends') return friends.has(id);
    const peer = state.community?.[id];
    if (!peer?.state || !community?.state) return false;
    if (scope === 'National') return true;
    if (peer.state !== community.state) return false;
    if (scope === 'State') return true;
    if (!community.city || key(peer.city) !== key(community.city)) return false;
    if (scope === 'City') return true;
    return !!community.school && key(peer.school) === key(community.school);
  }).sort((a, b) => b[1].wins - a[1].wins || a[0].localeCompare(b[0]))
    .map(([id, row], index) => ({ ...row, rank: index + 1, mine: id === me }));
}

export function recentChallengeRivals(state: ChallengeState, player: Player): ChallengeRival[] {
  const peers = new Map<string, ChallengeRival>();
  for (const [match, duel] of Object.entries(state.duels)) {
    const invite = state.invites[duel.code];
    if (!invite?.guest) continue;
    const side = same(state, player, invite.host) ? 'p1' : same(state, player, invite.guest) ? 'p2' : undefined;
    if (!side) continue;
    const opponent = side === 'p1' ? invite.guest : invite.host;
    const key = canonical(state, opponent);
    const row = peers.get(key) ?? { name: opponent.fighter.name, wins: 0, losses: 0, lastMatch: 0, lastAura: 0 };
    if (side === duel.winner) row.wins++; else row.losses++;
    if (duel.at > row.lastMatch) {
      row.lastMatch = duel.at;
      row.lastAura = state.referrals.find(referral => referral.match === match)?.aura ?? 0;
      row.name = opponent.fighter.name;
    }
    peers.set(key, row);
  }
  return [...peers.values()].sort((a, b) => b.lastMatch - a.lastMatch).slice(0, 8);
}
