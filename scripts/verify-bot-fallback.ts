import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { setTimeout as wait } from 'node:timers/promises';
import { OnlineMatch } from '../server/onlineMatch';
import { selectOnlineRival } from '../server/onlineFallback';
import type { OnlineStatus } from '../src/game/onlineProtocol';

const bind = createServer().listen(0, '127.0.0.1');
await once(bind, 'listening');
const addr = bind.address();
assert.ok(addr && typeof addr !== 'string');
await new Promise<void>(resolve => bind.close(() => resolve()));
const waitMs = process.argv.includes('--production-wait') ? 13_500 : 1_250;
const disabled = process.argv.includes('--disabled');
const app = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
  env: { ...process.env, HOST: '127.0.0.1', PORT: String(addr.port), COMPETITION_DATABASE_URL: '',
    CHALLENGE_ALLOW_MEMORY: 'true', BOT_FALLBACK_WAIT_MS: String(waitMs),
    BOT_FALLBACK_ENABLED: disabled ? 'false' : 'true' },
  stdio: ['ignore', 'pipe', 'inherit'],
});
const events: Array<{ event: string; wait_ms?: number }> = [];
let log = '';
app.stdout.setEncoding('utf8');
app.stdout.on('data', (chunk: string) => {
  log += chunk;
  for (let newline = log.indexOf('\n'); newline >= 0; newline = log.indexOf('\n')) {
    const line = log.slice(0, newline);
    log = log.slice(newline + 1);
    if (line.startsWith('{')) events.push(JSON.parse(line));
  }
});
const base = 'http://127.0.0.1:' + addr.port;
const request = (path: string, init?: RequestInit) => fetch(base + '/api/online/' + path, init);
const device = randomBytes(32).toString('hex');
function post(path: string, value: object, token?: string) {
  return request(path, { method: 'POST', headers: {
    'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }),
  }, body: JSON.stringify(value) });
}
const join = async (requestId = randomUUID(), level = 10) => {
  const response = await post('join', { requestId, level, bot: false });
  assert.equal(response.status, 201);
  return (await response.json()).token as string;
};
const state = async (token: string): Promise<OnlineStatus> =>
  (await request('state', { headers: { Authorization: 'Bearer ' + token } })).json();
const leave = (token: string) => request('session', { method: 'DELETE', headers: { Authorization: 'Bearer ' + token } });

try {
  for (let i = 0;; i++) {
    if (await fetch(base + '/healthz').then(r => r.ok).catch(() => false)) break;
    assert.ok(i < 70, 'Local server failed to start');
    await wait(100);
  }
  const firstId = randomUUID();
  const [first, retry] = await Promise.all([join(firstId), join(firstId)]);
  assert.equal(first, retry);
  assert.equal((await state(first)).status, 'waiting');
  const second = await join();
  const [a, b] = await Promise.all([state(first), state(second)]);
  assert.ok(a.status === 'matched' && b.status === 'matched');
  assert.equal(a.side, 'p1'); assert.equal(b.side, 'p2');
  assert.equal(a.bot, undefined); assert.equal(b.bot, undefined);
  assert.deepEqual(a.state.snapshot.p1.x, b.state.snapshot.p1.x);
  await Promise.all([leave(first), leave(second)]);
  const cancelled = await join();
  assert.equal((await leave(cancelled)).status, 204);
  const solo = await join();
  assert.equal((await state(solo)).status, 'waiting');
  let soloState: OnlineStatus;
  const started = performance.now();
  do {
    await wait(150);
    soloState = await state(solo);
  } while (soloState.status === 'waiting' && performance.now() - started < waitMs + (disabled ? 500 : 2_000));
  assert.equal((await state(cancelled)).status, 'expired');
  if (disabled) {
    assert.equal(soloState.status, 'waiting');
    console.log('Disabled bot fallback remains in the human queue.');
  } else {
    assert.ok(soloState.status === 'matched' && soloState.bot);
    assert.equal(soloState.bot.name, selectOnlineRival(10).name);
    assert.equal(soloState.side, 'p1');
    assert.equal(soloState.ranked, undefined);
    await wait(Math.max(0, soloState.bot.startsAt - Date.now()) + 40);
    const weak = { aimRadians: 0, normalizedPower: 0.12, gripOffset01: 0 };
    assert.equal((await post('flick', { revision: 0, flick: weak }, solo)).status, 204);
    const after = await state(solo);
    assert.ok(after.status === 'matched' && after.state.turn === 'p2');
    assert.equal((await post('flick', { revision: after.state.revision, flick: weak }, solo)).status, 409);
    let botTurn = after;
    for (let i = 0; i < 80 && botTurn.state.revision === after.state.revision; i++) {
      await wait(125);
      const frame = await state(solo);
      assert.ok(frame.status === 'matched');
      botTurn = frame;
    }
    assert.ok(botTurn.state.revision > after.state.revision, 'Bot did not take a turn');
    assert.equal(botTurn.state.turn, 'p1');
    assert.equal((await leave(solo)).status, 204);
    const rewards = await (await post('challenge-rewards', { device })).json();
    assert.deepEqual(rewards.receipts, []);
    await wait(25);
    const botEvent = events.find(e => e.event === 'online_bot_fallback_started');
    assert.ok(botEvent?.wait_ms !== undefined && botEvent.wait_ms >= waitMs && botEvent.wait_ms < waitMs + 2_000);
    assert.equal(events.filter(e => e.event === 'online_queue_entered').length, 4);
    assert.equal(events.filter(e => e.event === 'online_queue_cancelled').length, 1);
    assert.equal(events.filter(e => e.event === 'online_bot_match_completed').length, 0);
    console.log('Measured wait in ms:', JSON.stringify({
      human: events.filter(e => e.event === 'online_human_matched').map(e => e.wait_ms),
      bot: botEvent.wait_ms,
      botThinkAndPoll: Math.max(0, botTurn.now - (after.replay?.endAt ?? after.now)),
    }));
  }
  const match = new OnlineMatch(Date.now(), selectOnlineRival(9), undefined, true, true);
  match.playAi(Date.now() + 5000);
  assert.equal(match.state.revision, 0, 'Bot must never shoot for the human');
  assert.equal(selectOnlineRival(1e9).index, 23, 'Keep level hints bounded');
} finally { app.kill(); }
