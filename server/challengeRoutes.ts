import type { Request, Response, RequestHandler, Express } from 'express';
import { challengeCode, clientChallengeEvents, communityScopes } from '../src/game/challengeProtocol';
import { type ChallengeMutation, ChallengeError, createInvite, viewInvite, revokeInvite,
  devicePattern, digest, event, rememberPlayer, rewardReceipts, challengeStandings, normalizeCommunity, recentChallengeRivals } from './challenge';
import { ONLINE_PEN } from '../src/game/onlineProtocol';
import { PENS } from '../src/game/content';

type Account = { id: string; displayName: string; rating?: number };
type Verify = (authorization?: string) => Promise<Account | null | undefined>;

export function challengeRoutes(app: Express, db: ChallengeMutation, verify: Verify) {
  const rate = new Map<string, { end: number; left: number }>();
  function limit(key: string, maximum: number) {
    const now = Date.now();
    let entry = rate.get(key);
    if (!entry || entry.end <= now) {
      for (const [id, previous] of rate) if (previous.end <= now) rate.delete(id);
      entry = { end: now + 60_000, left: maximum };
      rate.set(key, entry);
    }
    if (--entry.left < 0) throw new ChallengeError(429, 'Too many attempts. Try again in a minute.');
  }
  async function player(req: Request, input = req.body ?? {}) {
    if (typeof input.device !== 'string' || !devicePattern.test(input.device)) throw new ChallengeError(400, 'Invalid player session.');
    const auth = req.get('Authorization');
    const account = auth ? await verify(auth) : null;
    if (auth && !account) throw new ChallengeError(401, 'Sign in again or continue as a guest.');
    const device = digest('challenge-device:' + input.device);
    const name = typeof input.name === 'string' ? input.name.normalize('NFKC').replace(/[^\p{L}\p{M}\p{N} _.-]/gu, '').trim().slice(0, 24) : '';
    return { device, account: account ? digest('challenge-account:' + account.id) : undefined,
      fighter: { name: name || 'Flicker ' + device.slice(0, 4).toUpperCase(),
        pen: PENS.find(pen => pen.id === input.pen)?.id ?? ONLINE_PEN,
        avatar: typeof input.avatar === 'string' && /^[a-z]{1,24}$/.test(input.avatar) ? input.avatar : undefined,
        rank: account?.rating === undefined ? undefined : 'Aura Rating ' + account.rating } };
  }
  const wrap = (handler: (req: Request, res: Response) => Promise<void>): RequestHandler =>
    (req, res, next) => { void handler(req, res).catch(next); };
  app.post('/api/online/challenges', wrap(async (req, res) => {
    limit('create-ip:' + req.ip, 50);
    const actor = await player(req);
    limit('create:' + (actor.account ?? actor.device), 8);
    res.status(201).json(await db(state => { rememberPlayer(state, actor); return createInvite(state, actor); }));
  }));
  app.get('/api/online/challenges/:code', wrap(async (req, res) => {
    limit('lookup:' + req.ip, 150);
    if (!challengeCode.test(req.params.code)) throw new ChallengeError(404, 'Challenge not found.');
    res.json(await db(state => viewInvite(state, req.params.code)));
  }));
  app.post('/api/online/challenges/:code/revoke', wrap(async (req, res) => {
    limit('revoke:' + req.ip, 60);
    const actor = await player(req);
    await db(state => revokeInvite(state, req.params.code, actor));
    res.sendStatus(204);
  }));
  app.post('/api/online/challenge-events', wrap(async (req, res) => {
    limit('event:' + req.ip, 210);
    const { name, code, source, platform, campaign } = req.body ?? {};
    if (!clientChallengeEvents.includes(name)) throw new ChallengeError(400, 'Unknown event.');
    const actor = await player(req);
    await db(state => event(state, name, {
      code: typeof code === 'string' && challengeCode.test(code) && state.invites[code] ? code : undefined,
      actor: actor.account ?? actor.device,
      platform: ['android', 'ios', 'desktop'].includes(platform) ? platform : undefined,
      campaign: typeof campaign === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(campaign) ? campaign : undefined,
      source: ['whatsapp', 'instagram', 'app', 'web', 'copy'].includes(source) ? source : 'web',
    }));
    res.sendStatus(204);
  }));
  app.post('/api/online/challenge-rewards', wrap(async (req, res) => {
    limit('rewards:' + req.ip, 150);
    const actor = await player(req);
    res.json(await db(state => {
      rememberPlayer(state, actor);
      const id = actor.account ?? state.links[actor.device] ?? actor.device;
      const friendsPlayed = state.referrals.filter(row => (row.host.account ?? state.links[row.host.device] ?? row.host.device) === id).length;
      return { receipts: rewardReceipts(state, actor), friendsPlayed };
    }));
  }));
  app.post('/api/online/challenge-community', wrap(async (req, res) => {
    limit('community:' + req.ip, 150);
    const actor = await player(req);
    const { scope = 'Friends', profile, report } = req.body ?? {};
    if (!communityScopes.includes(scope)) throw new ChallengeError(400, 'Choose a leaderboard.');
    if ((profile !== undefined || report) && !actor.account) throw new ChallengeError(401, 'Sign in to edit or report a community.');
    res.json(await db(state => {
      const id = actor.account ?? state.links[actor.device] ?? actor.device;
      const communities = state.community ??= {};
      if (profile !== undefined) {
        const cleaned = normalizeCommunity(profile);
        if (cleaned.state) communities[id] = cleaned;
        else delete communities[id];
      }
      if (report === true) {
        event(state, 'community_name_reported', { actor: id, source: scope });
      }
      const ranked = challengeStandings(state, actor, scope);
      const ownRank = ranked.find(row => row.mine)?.rank;
      const offset = ownRank && ownRank > 10 ? ownRank - 5 : 0;
      return { profile: actor.account ? communities[id] : undefined, rows: ranked.slice(offset, offset + 10), ownRank,
        rivals: scope === 'Friends' ? recentChallengeRivals(state, actor) : [] };
    }));
  }));
  return { player, limit };
}
