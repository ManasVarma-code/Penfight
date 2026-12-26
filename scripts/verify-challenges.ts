import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';
import { challengeCode } from '../src/game/challengeProtocol';
import { createInvite, initialState, reserveSeat, viewInvite, TTL, finishDuel, rememberPlayer, rewardReceipts,
  revokeInvite, rivalry, normalizeCommunity, challengeStandings } from '../server/challenge';
import { challengeTransactions } from '../server/challengeStorage';

const fighter = (name: string) => ({ device: randomBytes(32).toString('hex'), fighter: { name, pen: 'classic_ballpoint' } });
const host = fighter('Host'), guest = fighter('Guest'), outsider = fighter('Outsider');
const storage = challengeTransactions();
const now = Date.now();
const invite = await storage(state => createInvite(state, host, now));
assert.match(invite.code, challengeCode);
assert.equal(invite.status, 'waiting');
await storage(state => {
  assert.equal(viewInvite(state, invite.code, guest, now + TTL).status, 'expired');
  assert.equal(reserveSeat(state, invite.code, host, now), 'p1');
  assert.equal(reserveSeat(state, invite.code, guest, now), 'p2');
});
await assert.rejects(storage(state => reserveSeat(state, invite.code, outsider, now)), /already used/);
const match = randomUUID();
await Promise.all(Array.from({ length: 4 }, () => storage(state => finishDuel(state, invite.code, match, 'p2', now + 1))));
await storage(state => {
  assert.equal(state.referrals.length, 1);
  assert.equal(rewardReceipts(state, guest).length, 1);
  assert.equal(rewardReceipts(state, host).length, 1);
  assert.equal(rewardReceipts(state, outsider).length, 0);
  const signed = { ...guest, account: 'account-A' };
  rememberPlayer(state, signed);
  rememberPlayer(state, signed);
  assert.equal(rewardReceipts(state, signed)[0].id, 'referral_' + match);
  assert.equal(state.events.filter(entry => entry.name === 'signup_after_guest').length, 1);
  assert.equal(rewardReceipts(state, { ...signed, account: 'different' }).length, 0);
  const next = createInvite(state, outsider, now);
  assert.equal(reserveSeat(state, next.code, { ...fighter('Second device'), account: signed.account }, now), 'p2');
  finishDuel(state, next.code, randomUUID(), 'p1', now + 1);
  assert.equal(state.referrals.length, 1, 'Same account cannot earn twice through another device');
  finishDuel(state, invite.code, randomUUID(), 'p1', now + 2);
  assert.equal(rivalry(state, invite.code, 'p1').wins, 1);
  assert.equal(rivalry(state, invite.code, 'p1').losses, 1);
  assert.equal(challengeStandings(state, host, 'Friends').length, 2);
  assert.equal(normalizeCommunity({ state:'telangana', city:' Hyderabad   ', school:'Example College' }).city, 'Hyderabad');
  revokeInvite(state, invite.code, host);
  assert.equal(viewInvite(state, invite.code, guest).status, 'revoked');
});
const self = initialState();
const selfInvite = createInvite(self, host, now);
assert.equal(reserveSeat(self, selfInvite.code, host, now), 'p1');
finishDuel(self, selfInvite.code, randomUUID(), 'p1', now + 1);
assert.equal(self.referrals.length, 0);

const socket = createServer().listen(0, '127.0.0.1');
await once(socket, 'listening');
const address = socket.address();
assert.ok(address && typeof address !== 'string');
await new Promise<void>(resolve => socket.close(() => resolve()));
const child = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
  env: { ...process.env, CHALLENGE_ALLOW_MEMORY: 'true', PORT: String(address.port),
    COMPETITION_DATABASE_URL: '', HOST: '127.0.0.1' }, stdio: ['ignore', 'inherit', 'inherit'],
});
const root = 'http://127.0.0.1:' + address.port;
try {
  for (let attempts = 0;; attempts++) {
    if (await fetch(root + '/healthz').then(r => r.ok).catch(() => false)) break;
    if (attempts >= 80) throw Error('Challenge test server did not start.');
    await wait(100);
  }
  const request = (path: string, proof?: object, token?: string, method?: string) => fetch(root + '/api/online/' + path, {
    method: method ?? (proof ? 'POST' : 'GET'),
    headers: { ...(proof ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: proof ? JSON.stringify(proof) : undefined,
  });
  const response = await request('challenges', { name: 'Host', device: host.device });
  assert.equal(response.status, 201);
  const { code } = await response.json();
  const landing = await (await request('challenges/' + code)).json();
  assert.equal(landing.host.name, 'Host');
  assert.ok(!JSON.stringify(landing).includes(host.device));
  const join = (person: typeof host) => request('join', { mode: 'challenge', challenge: {
    code, name: person.fighter.name, device: person.device,
  } });
  const first = await (await join(host)).json();
  const retry = await (await join(host)).json();
  assert.equal(first.token, retry.token);
  assert.equal((await (await request('state', undefined, first.token)).json()).status, 'waiting');
  const second = await (await join(guest)).json();
  assert.equal((await join(outsider)).status, 409);
  const [one, two] = await Promise.all([first.token, second.token].map(async token =>
    (await request('state', undefined, token)).json()));
  assert.equal(one.ranked.id, two.ranked.id);
  assert.equal(one.side, 'p1');
  assert.equal(two.side, 'p2');
  assert.equal(two.ranked.players.p1.displayName, 'Host');
  await request('session', undefined, second.token, 'DELETE');
  const wallet = await (await request('challenge-rewards', { device: guest.device })).json();
  assert.equal(wallet.receipts.length, 0, 'A forfeit cannot pay a referral');
  console.log('Challenge tests passed: invite lifecycle, raced idempotent rewards, self-invite blocking, guest merge, two-guest HTTP pairing and forfeit.');
} finally {
  child.kill();
}
