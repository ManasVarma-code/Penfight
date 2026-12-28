import { createHash, randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import express from 'express';
import type { ErrorRequestHandler, Request, RequestHandler, Response } from 'express';
import { botFallbackEnabled, botWaitMs, logQueue, queuePresenceMs, nextPracticeFighter, rankedPracticeLevel, selectOnlineRival } from './onlineFallback';
import { OnlineMatch, otherSide, parseFlick } from './onlineMatch';
import { getRank } from './competition';
import { loadCompetition } from './competitionConfig';
import { ONLINE_PEN, type OnlineSide, type OnlineStatus } from '../src/game/onlineProtocol';
import { getOpponentByIndex, PENS } from '../src/game/content';
import { getRivalPen } from '../src/game/garage';
import { getAuraRank } from '../src/game/ranking';
import { createRankedAuth } from './rankedAuth';

import { roomAction, seat, cleanupRooms } from './rooms';
import { LobbyError } from './social';
import { live, usesLiveContent } from '../src/game/live';
import { attachLiveOps } from './liveOps';
import { regions } from '../src/game/social';

import { ChallengeError, reserveSeat, rememberPlayer, event, finishDuel, rivalry } from './challenge';
import { challengeTransactions } from './challengeStorage';
import { challengeRoutes } from './challengeRoutes';
import { challengeCode } from '../src/game/challengeProtocol';

const app = express();
const gzipReplay = promisify(gzip);
app.disable('x-powered-by');
const SESSION_IDLE_MS = 45_000;
const RESULT_RETENTION_MS = 90_000;
const MAX_SESSIONS = 200;
const competition = loadCompetition();
const allowedOrigins = new Set(
  (process.env.ONLINE_ALLOWED_ORIGINS ?? 'https://localhost,http://localhost:3000,http://localhost:3001')
    .split(',').map(origin => origin.trim())
);

const challengeStore = competition?.store && 'challengeStorage' in competition.store ? competition.store.challengeStorage()
  : process.env.CHALLENGE_ALLOW_MEMORY === 'true' ? challengeTransactions() : undefined;
const challengeMatches = new WeakMap<OnlineMatch, { code: string; id: string }>();

interface Session {
  publicSearch?: { id: string; joined: number; level: unknown; requestId?: string };
  bot?: NonNullable<Extract<OnlineStatus, { status: 'matched' }>['bot']> & { id: string };
  challenge?: { code: string; side: OnlineSide };
  token: string;
  seen: number;
  privateCode?: string;
  cancelSeat?: () => void;
  waiting?: () => boolean;
  side?: OnlineSide;
  match?: OnlineMatch;
  accountId?: string;
  ranked?: { rating: number; displayName: string; penId: string; character?: string };
}
const privateGames = new WeakMap<OnlineMatch,(firstWon:boolean)=>void>();
const sessions = new Map<string, Session>();
const queue = new Set<Session>();
const guestRequests = new Map<string, Session>();
const completedBots = new WeakSet<OnlineMatch>();

function pairGuests(now: number) {
  const present = [...queue].filter(session => now - session.seen < queuePresenceMs);
  for (let index = 0; index + 1 < present.length; index += 2) {
    const first = present[index], second = present[index + 1];
    queue.delete(first);
    queue.delete(second);
    const match = new OnlineMatch(now, undefined, undefined, true);
    first.match = second.match = match;
    first.side = 'p1';
    second.side = 'p2';
    const matchId = randomUUID();
    logQueue('online_human_matched', first.publicSearch!, now, { match: matchId });
    logQueue('online_human_matched', second.publicSearch!, now, { match: matchId });
  }
}

function tryBotFallback(session: Session, now: number) {
  const search = session.publicSearch;
  if (!botFallbackEnabled || live.maintenance || !search || session.match || (!session.ranked && !search.requestId) || now - search.joined < botWaitMs) return;
  // Recheck human pairing before allocating a bot. Run only on a fresh player poll.
  if (session.ranked) {
    // Never take a human out of an in-flight ranked pairing.
    if (rankedQueue.size !== 1 || !rankedQueue.delete(session)) return;
  } else {
    pairGuests(now);
    if (!queue.delete(session)) return;
  }
  const rival = selectOnlineRival(search.level);
  const match = new OnlineMatch(now, rival, session.ranked?.penId ?? ONLINE_PEN, !session.ranked, true);
  match.startAfterIntro(now - 1_250);
  session.side = 'p1';
  session.match = match;
  session.bot = { id: randomUUID(), ...nextPracticeFighter(), penId: getRivalPen(rival).id, startsAt: match.startsAt };
  if (session.ranked && session.accountId) {
    fallbackMatches.set(match, { id: session.bot.id, accountId: session.accountId, opponent: session.bot.name, rating: session.ranked.rating });
    rankedPlayers.set(match, {
      p1: session.ranked,
      p2: { displayName: session.bot.name, rating: session.ranked.rating, penId: session.bot.penId },
    });
  }
  logQueue('online_bot_fallback_started', search, now, { match: session.bot.id });
}

function logBotCompletion(session: Session, now: number) {
  const match = session.match;
  const winner = match?.state.winner;
  if (!session.bot || !session.publicSearch || !match || !winner ||
      match.state.score[winner] !== 2 || completedBots.has(match)) return;
  completedBots.add(match);
  logQueue('online_bot_match_completed', session.publicSearch, now, { match: session.bot.id });
}
const rankedQueue = new Set<Session>();
const authenticatedMatches = new WeakMap<OnlineMatch,
  { id: string; p1: string; p2: string; practice: boolean } | { id: string; p1: string; rival: number }>();
const fallbackMatches = new WeakMap<OnlineMatch, { id: string; accountId: string; opponent: string; rating: number }>();
const recordedMatches = new WeakMap<OnlineMatch, Promise<unknown>>();
const rankedPlayers = new WeakMap<OnlineMatch, Record<OnlineSide, NonNullable<Session['ranked']>>>();

let matching: Promise<void> | undefined;
function matchRanked(now: number) {
  if (rankedQueue.size < 2) return;
  matching ??= pairRanked(now).finally(() => { matching = undefined; });
  return matching;
}

async function pairRanked(now: number) {
  if (!competition) return;
  for (const first of rankedQueue) {
    const search = first.ranked!;
    let best: Session | undefined;
    let bestGap = Infinity;
    for (const second of rankedQueue) {
      if (first === second) continue;
      const candidate = second.ranked!;
      // Prefer the first available rival inside the band. Never delay a match outside it.
      const gap = Math.max(0, Math.abs(search.rating - candidate.rating) - live.rankBand);
      if (gap >= bestGap || !await competition.store.rankPairEligible(first.accountId!, second.accountId!, now)) continue;
      best = second;
      bestGap = gap;
    }
    if (best) pairRankedSessions(first, best, false);
  }

  // Once rated pairings are exhausted, let remaining players duel without rating changes.
  const waiting = [...rankedQueue];
  for (const first of waiting) {
    if (!rankedQueue.has(first)) continue;
    let best: Session | undefined;
    let bestGap = Infinity;
    for (const second of waiting) {
      if (first.accountId === second.accountId || !rankedQueue.has(second)) continue;
      const gap = Math.abs(first.ranked!.rating - second.ranked!.rating);
      if (gap >= bestGap) continue;
      best = second;
      bestGap = gap;
    }
    if (best) pairRankedSessions(first, best, true);
  }
}

function pairRankedSessions(first: Session, second: Session, practice: boolean) {
  if (!rankedQueue.has(first) || !rankedQueue.has(second)) return;
  rankedQueue.delete(first);
  rankedQueue.delete(second);
  for (const player of [first, second]) {
    if (player.publicSearch) logQueue('online_human_matched', player.publicSearch, Date.now());
  }
  const now = Date.now();
  const match = new OnlineMatch(now);
  match.startAfterIntro(now);
  first.side = 'p1';
  second.side = 'p2';
  first.match = second.match = match;
  rankedPlayers.set(match, { p1: first.ranked!, p2: second.ranked! });
  authenticatedMatches.set(match, { id: randomUUID(), p1: first.accountId!, p2: second.accountId!, practice });
}

function recordResult(match: OnlineMatch, now: number): Promise<unknown> | undefined {
  const meta = authenticatedMatches.get(match);
  const winner = match.state.winner;
  if(winner) privateGames.get(match)?.(winner==='p1');
  const challenge = challengeMatches.get(match);
  if (challenge && challengeStore && winner && match.state.score[winner] === 2 && match.playedSides.size === 2) {
    const saved = recordedMatches.get(match);
    if (saved) return saved;
    const writing = challengeStore(state => finishDuel(state, challenge.code, challenge.id, winner)).catch(error => {
      recordedMatches.delete(match);
      throw error;
    });
    recordedMatches.set(match, writing);
    return writing;
  }
  if (!competition || !winner) return;
  const fallback = fallbackMatches.get(match);
  if (fallback && match.state.score[winner] === 2 && match.playedSides.has('p1')) {
    let pending = recordedMatches.get(match);
    if (!pending) {
      pending = Promise.resolve().then(() => competition.store.settleFallback(
        fallback.id, fallback.accountId, fallback.opponent, fallback.rating, winner === 'p1', now
      )).catch(error => {
        recordedMatches.delete(match);
        throw error;
      });
      recordedMatches.set(match, pending);
    }
    return pending;
  }
  if (!meta) return;
  if ('practice' in meta && meta.practice) return;
  const recorded = recordedMatches.get(match);
  if (recorded) return recorded;
  const completed = match.state.score[winner] === 2;
  const players = 'rival' in meta ? undefined : { p1: meta.p1, p2: meta.p2 };
  const pending = Promise.resolve().then(() => {
    if ('rival' in meta && completed) return competition.store.settleTournament(meta.id, meta.p1, meta.rival, winner === 'p1', now);
    if (players && (completed || match.playedSides.size === 2)) {
      return competition.store.settleRanked(meta.id, players[winner], players[otherSide(winner)], now, completed);
    }
  }).catch(error => {
    recordedMatches.delete(match);
    throw error;
  });
  recordedMatches.set(match, pending);
  return pending;
}

function reportStoreFailure() { console.error('Ranked storage operation failed.'); }

function closeSession(session: Session, now: number) {
  session.cancelSeat?.();
  if ((queue.delete(session) || rankedQueue.delete(session)) && session.publicSearch) {
    logQueue('online_queue_cancelled', session.publicSearch, now, { reason: now - session.seen >= SESSION_IDLE_MS ? 'idle' : 'cancelled' });
  }

  if (session.publicSearch?.requestId) guestRequests.delete(session.publicSearch.requestId);
  sessions.delete(session.token);
  if (session.side && session.match) {
    session.match.forfeit(session.side, now);
    return recordResult(session.match, now);
  }
}

function collectExpired(now: number) {
  cleanupRooms(now);
  for (const session of sessions.values()) {
    const match = session.match;
    if (!match && rankedQueue.has(session) && now - session.seen >= queuePresenceMs) {
      closeSession(session, now);
      continue;
    }
    if (!match && session.waiting && !session.waiting()) {
      closeSession(session,now);
      continue;
    }
    if (now - session.seen >= SESSION_IDLE_MS) {
      closeSession(session, now)?.catch(reportStoreFailure);
      continue;
    }
    if (match && (!session.ranked || session.bot || match.state.turn === session.side)) {
      if (session.ranked && !session.bot) match.allowReconnect(now, session.seen);
      match.expireTurn(now);
      if (!session.bot || now - session.seen < queuePresenceMs) match.playAi(now);
      logBotCompletion(session, now);
      recordResult(match, now)?.catch(reportStoreFailure);
    }
    if (now - session.seen >= SESSION_IDLE_MS
      || (session.match?.finishedAt && now - session.match.finishedAt >= RESULT_RETENTION_MS)) {
      closeSession(session, now)?.catch(reportStoreFailure);
    }
  }
  matchRanked(now)?.catch(reportStoreFailure);
}
setInterval(() => collectExpired(Date.now()), 1_000).unref();

const smallOnlineBody = express.json({ limit: '1kb' });
const offlineBackupBody = express.json({ limit: '48kb' });
app.use('/api/online', (req, res, next) => {
  const origin = req.get('Origin');
  if (origin && allowedOrigins.has(origin)) {
    res.set('Access-Control-Allow-Origin', origin).vary('Origin');
    res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    if (req.method === 'OPTIONS') res.set('Access-Control-Max-Age', '600');
  }
  res.set('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }
  next();
}, (req, res, next) => {
  const parser = req.method === 'PUT' && req.path === '/competition/offline-backup' ? offlineBackupBody : smallOnlineBody;
  parser(req, res, next);
});

attachLiveOps(app, async () => ({
  sessions: [...sessions.values()].filter(s => Date.now()-s.seen <= SESSION_IDLE_MS).length,
  queue: queue.size + rankedQueue.size,
  distribution: competition ? await competition.store.liveDistribution() : null,
}));

const route = (handler: (req: Request, res: Response) => Promise<void>): RequestHandler =>
  (req, res, next) => { void handler(req, res).catch(next); };

app.get('/api/online/competition/offline-backup', route(async (req, res) => {
  const identity = await competition?.verifyIdentity(req.get('Authorization'));
  if (!competition || !identity) { res.sendStatus(competition ? 401 : 503); return; }
  const slot = createHash('sha256').update(identity.id).digest('hex');
  res.json({ slot, backup: await competition.store.getOfflineBackup(identity.id) });
}));

app.put('/api/online/competition/offline-backup', route(async (req, res) => {
  const identity = await competition?.verifyIdentity(req.get('Authorization'));
  if (!competition || !identity) { res.sendStatus(competition ? 401 : 503); return; }
  const { version, progress } = req.body ?? {};
  if (!Number.isInteger(version) || version < 0 || version >= 2147483647 ||
      !progress || progress.schemaVersion !== 1 || !Number.isSafeInteger(progress.coins) || progress.coins < 0) {
    res.sendStatus(400);
    return;
  }
  if (version > 0 && req.body.liveSchema !== 1 && (process.env.LIVEOPS_DATABASE_URL || process.env.LIVEOPS_USE_COMPETITION_DB === 'true' || process.env.LIVEOPS_DB_PATH)) {
    const previous = await competition.store.getOfflineBackup(identity.id);
    if (previous && usesLiveContent(previous.progress)) { res.sendStatus(426); return; }
  }
  if (!await competition.store.putOfflineBackup(identity.id, version, progress)) { res.sendStatus(409); return; }
  res.json({ version: version + 1 });
}));

app.get('/api/online/competition/availability', route(async (_req, res) => {
  const ranked = !!competition && await competition.ready().then(() => true, () => false);
  res.json({ ranked, google: ranked && !!competition?.auth });
}));
if (competition?.auth) {
  app.use('/api/online', createRankedAuth(competition.store, competition.auth));
}
app.post(['/api/online/auth/google', '/api/online/auth/google/check'], (_req, res) => { res.sendStatus(503); });
app.get(['/api/online/auth/google/start/:launch', '/api/online/auth/google/callback'],
  (_req, res) => { res.sendStatus(503); });

const challengeApi = challengeStore && challengeRoutes(app, challengeStore, async authorization => {
  const identity = await competition?.verifyIdentity(authorization);
  if (!identity || !competition) return null;
  const profile = await competition.store.open(identity);
  return { id: identity.id, displayName: profile.displayName, rating: profile.rating };
});

const socialLimits=new Map<string,{until:number;count:number}>();
app.post('/api/online/social',route(async(req,res)=>{
  const identity=await competition?.verifyIdentity(req.get('Authorization'));
  if(!competition||!identity){res.sendStatus(competition?401:503);return;}
  const {action='view',value=''}=req.body??{};
  if(typeof value!=='string'||value.length>64||!['view','add','remove','region','create','join','invite','decline','leave'].includes(action)){
    res.sendStatus(400);return;
  }
  const now=Date.now();
  const limit=socialLimits.get(identity.id);
  if(limit&&limit.until>now){
    if(++limit.count>60){res.sendStatus(429);return;}
  } else {
    for(const [id,l] of socialLimits)if(l.until<=now)socialLimits.delete(id);
    socialLimits.set(identity.id,{count:1,until:now+60000});
  }
  const profile=await competition.store.open(identity);
  const view=await competition.store.social(identity.id,action,value);
  res.json(roomAction(view,profile.displayName,action,value));
}));

app.post('/api/online/join', route(async (req, res) => {
  const now = Date.now();
  collectExpired(now);
  if (sessions.size >= MAX_SESSIONS) {
    res.sendStatus(503);
    return;
  }
  const mode = req.body?.mode ?? 'guest';
  const requestId = typeof req.body?.requestId === 'string' && /^[a-f0-9-]{36}$/.test(req.body.requestId)
    ? req.body.requestId as string : undefined;
  const previousGuest = requestId && mode === 'guest' ? guestRequests.get(requestId) : undefined;
  if (previousGuest) { res.status(201).json({ token: previousGuest.token }); return; }
  if (live.maintenance || (!live.ranked && mode === 'ranked')) { res.sendStatus(503); return; }
  if (mode === 'challenge') {
    if (!challengeApi || !challengeStore) { res.sendStatus(503); return; }
    const proof = req.body?.challenge;
    if (!proof || typeof proof.code !== 'string' || !challengeCode.test(proof.code)) {
      throw new ChallengeError(400, 'Enter a valid challenge code.');
    }
    challengeApi.limit('join-ip:' + req.ip, 150);
    const candidate = await challengeApi.player(req, { ...proof, pen: req.body.penId });
    challengeApi.limit('join:' + candidate.device, 20);
    const side = await challengeStore(state => {
      const seat = reserveSeat(state, proof.code, candidate);
      rememberPlayer(state, candidate);
      return seat;
    });
    if (sessions.size >= MAX_SESSIONS) { res.sendStatus(503); return; }
    for (const existing of sessions.values()) {
      if (existing.challenge?.code === proof.code && existing.challenge?.side === side && !existing.match?.state.winner) {
        // Rejoin after a reload or lost HTTP response without duplicating the seat.
        if (existing.privateCode === candidate.device) { res.status(201).json({ token: existing.token }); return; }
        throw new ChallengeError(409, 'This seat is active on another device.');
      }
    }
    const token = randomUUID();
    const player: Session = { token, seen: now, privateCode: candidate.device, side,
      challenge: { code: proof.code, side },
      ranked: { rating: 0, displayName: candidate.fighter.name, penId: candidate.fighter.pen, character: candidate.fighter.avatar } };
    const other = [...sessions.values()].find(session => session.challenge?.code === proof.code &&
      session.challenge?.side !== side && !session.match);
    sessions.set(token, player);
    if (other) {
      const match = new OnlineMatch(Date.now());
      match.startAfterIntro(Date.now());
      player.match = other.match = match;
      const id = randomUUID();
      challengeMatches.set(match, { code: proof.code, id });
      const p1 = side === 'p1' ? player : other;
      const p2 = side === 'p2' ? player : other;
      rankedPlayers.set(match, { p1: p1.ranked!, p2: p2.ranked! });
      void challengeStore(state => {
        if (!state.invites[proof.code]?.finished) event(state, 'first_match_started', { code: proof.code, match: id });
      }).catch(reportStoreFailure);
    }
    res.status(201).json({ token }); return;
  }
  if (mode !== 'guest' && mode !== 'ranked' && mode !== 'room' && mode !== 'verified_tournament') {
    res.sendStatus(400);
    return;
  }
  const penId = req.body?.penId;
  if ((mode === 'ranked'||mode==='room') && penId !== undefined && !PENS.some(pen => pen.id === penId)) {
    res.sendStatus(400);
    return;
  }
  const identity = mode === 'guest' ? null : await competition?.verifyIdentity(req.get('Authorization'));
  if (mode !== 'guest' && (!competition || !identity)) {
    res.sendStatus(competition ? 401 : 503);
    return;
  }
  if (identity && [...sessions.values()].some(player => player.accountId === identity.id && !player.match?.state.winner)) {
    res.sendStatus(409);
    return;
  }
  if (identity) {
    await Promise.all([...sessions.values()].filter(session => session.accountId === identity.id && session.match)
      .map(session => recordResult(session.match!, now)));
  }
  const profile = identity && await competition!.store.open(identity);
  const saved = mode==='room' && identity ? await competition!.store.getOfflineBackup(identity.id) : null;
  const selected=(saved?.progress.cosmetics as {character?:unknown}|undefined)?.character;
  const character=typeof selected==='string' && /^[a-z]{1,24}$/.test(selected) ? selected : 'aditi';
  if ((mode === 'ranked'||mode==='room') && identity && profile && penId && penId !== ONLINE_PEN && !profile.ownedPens.includes(penId)) {
    const backup = saved ?? await competition!.store.getOfflineBackup(identity.id);
    const unlocked = backup?.progress.unlockedPens;
    if (!Array.isArray(unlocked) || !unlocked.includes(penId)) {
      res.sendStatus(403);
      return;
    }
  }
  const token = randomUUID();
  const player: Session = { token, seen: now, accountId: identity?.id };
  const rival = req.body?.rival;
  if (mode === 'verified_tournament') {
    if (!identity || !await competition?.store.canFightRival(identity.id, rival)) {
      res.sendStatus(403);
      return;
    }
    player.match = new OnlineMatch(now, getOpponentByIndex(rival), profile ? profile.equippedPen : undefined);
  }
  if (identity && [...sessions.values()].some(session => session.accountId === identity.id && !session.match?.state.winner)) {
    res.sendStatus(409);
    return;
  }
  if (sessions.size >= MAX_SESSIONS) {
    res.sendStatus(503);
    return;
  }
  if (mode === 'verified_tournament' && identity && player.match) {
    player.side = 'p1';
    authenticatedMatches.set(player.match, { id: randomUUID(), p1: identity.id, rival });
    sessions.set(token, player);
    res.status(201).json({ token });
    return;
  }
  if(mode==='room' && profile){
    const id=profile.social?.code;
    const place=id&&seat(req.body.room,id);
    if(!place){res.sendStatus(409);return;}
    player.ranked={character,rating:profile.rating,displayName:profile.displayName,penId:penId??ONLINE_PEN};
    player.privateCode=id;
    player.cancelSeat=place.cancel;
    player.waiting=place.waiting;
    if(place.opponent){
      const first=[...sessions.values()].find(s=>s.privateCode===place.opponent&&!s.match);
      if(!first){res.sendStatus(409);return;}
      const match=new OnlineMatch(Date.now());
      match.startAfterIntro(Date.now());
      first.side='p1';player.side='p2';
      first.match=player.match=match;
      rankedPlayers.set(match,{p1:first.ranked!,p2:player.ranked});
      privateGames.set(match,place.finish);
      authenticatedMatches.set(match,{id:randomUUID(),p1:first.accountId!,p2:profile.id,practice:true});
    }
    sessions.set(token,player);
    res.status(201).json({token});return;
  }
  sessions.set(token, player);
  if (mode === 'ranked' && profile) {
    player.ranked = { rating: profile.rating, displayName: profile.displayName, penId: penId ?? ONLINE_PEN };
    if (req.body?.allowPractice === true) {
      player.publicSearch = { id: randomUUID(), joined: now, level: rankedPracticeLevel(profile.rating) };
      logQueue('online_queue_entered', player.publicSearch, now);
    }
    rankedQueue.add(player);
    matchRanked(now)?.catch(reportStoreFailure);
    res.status(201).json({ token });
    return;
  }
  player.publicSearch = { id: randomUUID(), requestId, joined: now, level: req.body?.level };
  if (requestId) guestRequests.set(requestId, player);
  queue.add(player);
  logQueue('online_queue_entered', player.publicSearch, now);
  pairGuests(now);
  res.status(201).json({ token });
}));

function getSession(authorization: string | undefined) {
  const token = authorization?.match(/^Bearer ([\da-f-]+)$/)?.[1];
  return token && sessions.get(token) || undefined;
}

async function sendMatchState(session: Session, match: OnlineMatch, side: OnlineSide, req: Request, res: Response) {
  const now = Date.now();
  const { state, replay } = match;
  const includeReplay = replay && req.query.revision !== String(state.revision)
    && (req.query.presentation === '1' || replay.endAt > now);
  const meta = authenticatedMatches.get(match);
  const players = rankedPlayers.get(match);
  // Deliver the final shot before waiting for the rating receipt from storage.
  const practice = !!(meta && 'practice' in meta && meta.practice);
  const resultReady = state.winner && !includeReplay && !practice;
  if (resultReady) await recordResult(match, now);
  const rankedId = meta?.id ?? fallbackMatches.get(match)?.id;
  const ranked = rankedId && players && session.accountId ? {
    id: rankedId,
    startsAt: match.startsAt,
    privateGame: privateGames.has(match) || undefined,
    practice: practice || undefined,
    players: {
      p1: { displayName: players.p1.displayName, rating: players.p1.rating, penId: players.p1.penId, character: players.p1.character },
      p2: { displayName: players.p2.displayName, rating: players.p2.rating, penId: players.p2.penId, character: players.p2.character },
    },
    result: resultReady ? await competition?.store.rankedResult(rankedId, session.accountId) : undefined,
  } : undefined;
  const challenge = challengeMatches.get(match);
  const challengeResult = challenge && state.winner && !includeReplay && challengeStore
    ? await Promise.resolve(recordResult(match, now)).then(() =>
      challengeStore(db => rivalry(db, challenge.code, side))).catch(() => undefined) : undefined;
  const challengePair = challenge && players ? {
    id: challenge.id, startsAt: match.startsAt, privateGame: true, practice: true, players,
  } : undefined;
  const bot = session.bot;
  const packet = {
    bot: bot ? { name: bot.name, rivalIndex: bot.rivalIndex, penId: bot.penId, startsAt: bot.startsAt } : undefined,
    status: 'matched', side, now, state, ranked: challengePair ?? ranked, challengeResult, replay: includeReplay ? replay : undefined,
  } satisfies OnlineStatus;
  if (includeReplay) {
    res.vary('Accept-Encoding');
    if (req.acceptsEncodings('gzip', 'identity') === 'gzip') {
      const compressed = await gzipReplay(JSON.stringify(packet), { level: 1 });
      res.type('application/json').set('Content-Encoding', 'gzip').send(compressed);
      return;
    }
  }
  res.json(packet);
}

app.get('/api/online/state', route(async (req, res) => {
  const now = Date.now();
  collectExpired(now);
  const session = getSession(req.get('Authorization'));
  if (!session) {
    res.status(410).json({ status: 'expired' } satisfies OnlineStatus);
    return;
  }
  session.seen = now;
  if (queue.has(session)) pairGuests(now);
  tryBotFallback(session, now);
  if (!session.match || !session.side) {
    res.json({ status: 'waiting' } satisfies OnlineStatus);
    return;
  }
  await sendMatchState(session, session.match, session.side, req, res);
}));

app.post('/api/online/flick', route(async (req, res) => {
  const now = Date.now();
  collectExpired(now);
  const session = getSession(req.get('Authorization'));
  if (!session?.match || !session.side) {
    res.sendStatus(410);
    return;
  }
  session.seen = now;
  const flick = parseFlick(req.body?.flick);
  const revision = req.body?.revision;
  if (!flick || !Number.isSafeInteger(revision) || revision < 0) {
    res.sendStatus(400);
    return;
  }
  const accepted = session.match.play(session.side, revision, flick, now);
  if (accepted) {
    logBotCompletion(session, Date.now());
    recordResult(session.match, Date.now())?.catch(reportStoreFailure);
  }
  if (accepted && req.query.presentation === '1') {
    await sendMatchState(session, session.match, session.side, req, res);
    return;
  }
  res.sendStatus(accepted ? 204 : 409);
}));

app.delete('/api/online/session', route(async (req, res) => {
  const session = getSession(req.get('Authorization'));
  if (session) await closeSession(session, Date.now());
  const meta = session?.match && authenticatedMatches.get(session.match);
  const result = meta && 'practice' in meta && !meta.practice && session?.accountId
    && await competition?.store.rankedResult(meta.id, session.accountId);
  if (result) { res.json({ result }); return; }
  res.sendStatus(204);
}));

app.get('/api/online/leaderboards/:board', route(async (req, res) => {
  const board = req.params.board;
  if (board !== 'ranked' && board !== 'tournament' && board !== 'wealth') { res.sendStatus(404); return; }
  if (!competition) { res.sendStatus(503); return; }
  const region=req.query.region??'';
  if(typeof region!=='string'||(region!==''&&region!=='India'&&!regions.includes(region))){res.sendStatus(400);return;}
  res.json({region, rows: await competition.store.leaderboard(board,region) });
}));

app.get('/api/online/competition/profile', route(async (req, res) => {
  const identity = await competition?.verifyIdentity(req.get('Authorization'));
  if (!competition || !identity) { res.sendStatus(competition ? 401 : 503); return; }
  const { id: _private, social: _social, ...profile } = await competition.store.open(identity);
  res.json({ ...profile, rank: getRank(profile.rating), division: getAuraRank(profile.rating).label,
    history: await competition.store.rankedHistory(identity.id) });
}));

app.post('/api/online/competition/pens/:id', route(async (req, res) => {
  const identity = await competition?.verifyIdentity(req.get('Authorization'));
  if (!competition || !identity) { res.sendStatus(competition ? 401 : 503); return; }
  res.sendStatus(await competition.store.buy(identity.id, req.params.id) ? 204 : 409);
}));

const onlineError: ErrorRequestHandler = (error, _req, res, next) => {
  if (error instanceof ChallengeError) { res.status(error.status).json({ error: error.message }); return; }
  if (error instanceof LobbyError) {res.status(409).json({error:error.message});return;}
  if (res.headersSent) { next(error); return; }
  if (error?.status === 400 || error?.status === 413) { res.sendStatus(error.status); return; }
  reportStoreFailure();
  res.sendStatus(503);
};
app.use('/api/online', onlineError);

app.get('/healthz', (_req, res) => res.status(200).json({ status: 'ok' }));
app.use(express.static('dist'));
const port = Number(process.env.PORT ?? 3001);
const host = process.env.HOST ?? '127.0.0.1';
const server = app.listen(port, host, () => {
  const address = server.address();
  console.log(`Pen Fight Aura Wars online server listening on ${host}:${typeof address === 'object' && address ? address.port : port}`);
  if (challengeStore) {
    void challengeStore(() => undefined)
      .then(() => console.info('Challenge storage ready:', competition?.store && 'challengeStorage' in competition.store ? 'Postgres' : 'memory'))
      .catch(() => console.error('Challenge storage unavailable. Check migration and service-role grants.'));
  }
});
