import { signInReturn } from './signInReturn';
import { createHash, randomBytes } from 'node:crypto';
import { Router, type Response } from 'express';
import type { Identity } from './competition';

interface Challenge {
  launch: string;
  deadline: number;
  name: string;
  mode: 'signin' | 'signup' | 'legacy';
  fullName?: string;
  state: string;
  verifier: string;
  returnToApp: boolean;
  started: boolean;
  consumed: boolean;
  failed?: boolean;
  inlineSignup?: boolean;
  verifiedNewId?: string;
  accountMissing?: boolean;
  redeeming?: boolean;
  identity?: Identity;
  token?: string;
}

const secret = () => randomBytes(32).toString('base64url');
const validSecret = /^[A-Za-z0-9_-]{43}$/;
const lifetime = 5 * 60_000;
export type RankedAuthConfig = { redirectUri: string } & (
  { provider?: 'google'; clientId: string; clientSecret: string } |
  { provider: 'supabase'; projectUrl: string; publishableKey: string }
);
const supabaseCookie = 'pf_supabase_state';

function signInPage(res: Response, status: number, returnToApp = false, needsName = false) {
  res.status(status).set({
    'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
    'Referrer-Policy': 'no-referrer',
  }).type('html').send(signInReturn(status, returnToApp, needsName));
}

interface RankedAccountStore {
  get(accountId: string): Identity | undefined | Promise<Identity | undefined>;
  createAccountSession(identity: Identity, now: number): string | Promise<string>;
  revokeAccountSession(authorization: string | undefined): void | Promise<void>;
}

export function createRankedAuth(store: RankedAccountStore, config: RankedAuthConfig,
  fetchProvider = fetch) {
  const redirect = new URL(config.redirectUri);
  if (redirect.pathname !== '/api/online/auth/google/callback' || redirect.search || redirect.hash
    || (redirect.protocol !== 'https:' && !(redirect.protocol === 'http:' && redirect.hostname === 'localhost'))) {
    throw new Error('Invalid GOOGLE_RANKED_REDIRECT_URI.');
  }
  const project = config.provider === 'supabase' ? new URL(config.projectUrl) : null;
  if (project && (project.protocol !== 'https:' || project.pathname !== '/' || project.search || project.hash
    || project.username || project.password)) throw new Error('SUPABASE_URL must be an HTTPS project origin.');
  const challenges = new Map<string, Challenge>();
  const router = Router();
  const active = (value: Challenge | undefined) => value && value.deadline > Date.now() ? value : undefined;
  router.post('/auth/google', (req, res) => {
    const name = typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : '';
    const mode = req.body?.mode ?? 'legacy';
    const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
    if (mode !== 'signin' && mode !== 'signup' && mode !== 'legacy') { res.sendStatus(400); return; }
    if (mode !== 'signin' && !/^[\p{L}\p{N}][\p{L}\p{N} _'-]{1,23}$/u.test(name)) { res.sendStatus(400); return; }
    if (mode === 'signup' && !/^[\p{L}\p{M}][\p{L}\p{M} .'-]{1,49}$/u.test(fullName)) { res.sendStatus(400); return; }
    for (const [key, challenge] of challenges) if (!active(challenge)) challenges.delete(key);
    if (challenges.size >= 200) { res.sendStatus(429); return; }
    const key = secret();
    const launch = secret();
    challenges.set(key, {
      inlineSignup: req.body?.inlineSignup === true, launch, deadline: Date.now() + lifetime, name, mode, fullName, state: secret(), verifier: secret(),
      started: false, consumed: false, returnToApp: req.body?.returnToApp === true,
    });
    res.status(201).json({ check: key, url: new URL(`/api/online/auth/google/start/${launch}`, redirect).href });
  });

  router.get('/auth/google/start/:launch', (req, res) => {
    const attempt = validSecret.test(req.params.launch)
      ? active([...challenges.values()].find(item => item.launch === req.params.launch)) : undefined;
    if (!attempt || attempt.started) { signInPage(res, 410, attempt?.returnToApp); return; }
    attempt.started = true;
    const origin = project ? new URL('/auth/v1/authorize', project) : new URL('https://accounts.google.com/o/oauth2/v2/auth');
    const challenge = createHash('sha256').update(attempt.verifier).digest('base64url');
    const params = config.provider === 'supabase' ? new URLSearchParams({
      provider: 'google', redirect_to: redirect.href, code_challenge: challenge,
      code_challenge_method: 's256', prompt: 'select_account',
    }) : new URLSearchParams({
      client_id: config.clientId, redirect_uri: redirect.href, response_type: 'code', scope: 'openid',
      state: attempt.state, code_challenge: challenge,
      code_challenge_method: 'S256', prompt: 'select_account',
    });
    origin.search = params.toString();
    res.cookie(project ? supabaseCookie : `pf_signin_${attempt.state.slice(0, 12)}`, attempt.state, {
      httpOnly: true, sameSite: 'lax', secure: redirect.protocol === 'https:', maxAge: lifetime, path: redirect.pathname,
    });
    res.set('Referrer-Policy', 'no-referrer').redirect(origin.href);
  });

  router.get('/auth/google/callback', async (req, res) => {
    res.set('Referrer-Policy', 'no-referrer');
    const cookies = req.get('Cookie')?.split(';').map(pair => pair.trim()) ?? [];
    const state = project ? cookies.find(pair => pair.startsWith(supabaseCookie + '='))?.slice(supabaseCookie.length + 1) ?? ''
      : typeof req.query.state === 'string' ? req.query.state : '';
    const cookieName = project ? supabaseCookie : `pf_signin_${state.slice(0, 12)}`;
    const attempt = validSecret.test(state) && cookies.includes(`${cookieName}=${state}`)
      ? active([...challenges.values()].find(item => item.state === state)) : undefined;
    if (!attempt || attempt.consumed) { signInPage(res, 410, attempt?.returnToApp); return; }
    attempt.consumed = true;
    res.clearCookie(cookieName, { path: redirect.pathname });
    try {
      if (typeof req.query.code !== 'string') throw new Error('Authorization denied');
      let sub: unknown;
      if (config.provider === 'supabase' && project) {
        const credentials = await fetchProvider(new URL('/auth/v1/token?grant_type=pkce', project).href, {
          method: 'POST', redirect: 'error', signal: AbortSignal.timeout(7000),
          headers: { apikey: config.publishableKey, 'Content-Type': 'application/json' },
          body: JSON.stringify({ auth_code: req.query.code, code_verifier: attempt.verifier }),
        });
        if (!credentials.ok) throw new Error('Supabase token exchange failed');
        const data = await credentials.json();
        const identities = Array.isArray(data.user?.identities) ? data.user.identities : [];
        sub = identities.find((identity: { provider?: string }) => identity?.provider === 'google')?.identity_data?.sub;
      } else if (config.provider !== 'supabase') {
        const credentials = await fetchProvider('https://oauth2.googleapis.com/token', {
          method: 'POST', signal: AbortSignal.timeout(7000),
          body: new URLSearchParams({
            client_id: config.clientId, client_secret: config.clientSecret, redirect_uri: redirect.href,
            code: req.query.code, code_verifier: attempt.verifier, grant_type: 'authorization_code',
          }),
        });
        if (!credentials.ok) throw new Error('Token exchange failed');
        const { access_token } = await credentials.json();
        if (typeof access_token !== 'string') throw new Error('Missing provider token');
        const response = await fetchProvider('https://openidconnect.googleapis.com/v1/userinfo', {
          headers: { Authorization: `Bearer ${access_token}` }, signal: AbortSignal.timeout(7000),
        });
        if (!response.ok) throw new Error('Could not verify account');
        ({ sub } = await response.json());
      }
      if (typeof sub !== 'string' || !/^[\w.-]{1,128}$/.test(sub)) throw new Error('Invalid subject');
      const id = `google:${sub}`;
      const existing = await store.get(id);
      if (!existing && attempt.mode === 'signin') {
        if (attempt.inlineSignup) {
          attempt.verifiedNewId = id;
          signInPage(res, 200, attempt.returnToApp, true);
          return;
        }
        attempt.accountMissing = true;
        signInPage(res, 404, attempt.returnToApp);
        return;
      }
      attempt.identity = existing && (attempt.mode !== 'signup' || existing.username)
        ? { id, displayName: existing.displayName }
        : { id, displayName: attempt.name, ...(attempt.mode === 'signup' && { username: attempt.name, fullName: attempt.fullName }) };
      signInPage(res, 200, attempt.returnToApp);
    } catch {
      attempt.failed = true;
      signInPage(res, 400, attempt.returnToApp);
    }
  });

  router.post('/auth/google/check', async (req, res, next) => {
    const attempt = typeof req.body?.check === 'string' ? active(challenges.get(req.body.check)) : undefined;
    if (!attempt || attempt.failed) { res.sendStatus(410); return; }
    if (attempt.verifiedNewId) {
      const details = req.body.profile;
      if (!details) { res.json({ needsProfile: true }); return; }
      const username = typeof details.displayName === 'string' ? details.displayName.trim() : '';
      const fullName = typeof details.fullName === 'string' ? details.fullName.trim() : '';
      if (!/^[\p{L}\p{N}][\p{L}\p{N} _'-]{1,23}$/u.test(username) ||
          !/^[\p{L}\p{M}][\p{L}\p{M} .'-]{1,49}$/u.test(fullName)) { res.sendStatus(400); return; }
      attempt.identity = { id: attempt.verifiedNewId, displayName: username, username, fullName };
      delete attempt.verifiedNewId;
    }
    if (attempt.accountMissing) { res.sendStatus(404); return; }
    if (attempt.token) { res.json({ token: attempt.token }); return; }
    if (!attempt.identity || attempt.redeeming) { res.sendStatus(202); return; }
    attempt.redeeming = true;
    try {
      const token = await store.createAccountSession(attempt.identity, Date.now());
      // Android may lose the response when the browser backgrounds its WebView.
      // Let the same private check key recover the same session until it expires.
      if (attempt.returnToApp) attempt.token = token;
      else challenges.delete(req.body.check);
      attempt.redeeming = false;
      res.json({ token });
    } catch (error) {
      attempt.redeeming = false;
      next(error);
    }
  });
  router.delete('/auth/session', async (req, res, next) => {
    try {
      await store.revokeAccountSession(req.get('Authorization'));
      res.sendStatus(204);
    } catch (error) { next(error); }
  });
  return router;
}
