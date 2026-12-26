import express, { type Express } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { Pool } from 'pg';
import { fileURLToPath } from 'node:url';
import { defaults, maxBytes, type LiveConfig } from '../src/game/live';
import { checkRelease, decode, installCatalog } from '../src/game/liveCatalog';
import { PENS } from '../src/game/content';

type Revision = { revision: number; created: number; data: LiveConfig };
const initial: Revision = { revision:0, created:0, data:defaults };

export function openLiveStore() {
  const url = process.env.LIVEOPS_DATABASE_URL ||
    (process.env.LIVEOPS_USE_COMPETITION_DB === 'true' ? process.env.COMPETITION_DATABASE_URL : undefined);
  if (url) {
    const ca = (process.env.LIVEOPS_DATABASE_CA || process.env.COMPETITION_DATABASE_CA || '').replace(/\\n/g,'\n');
    if (!ca.includes('BEGIN CERTIFICATE') || new URL(url).search || new URL(url).hash) throw new Error('Check LiveOps database TLS configuration');
    const pool = new Pool({ connectionString:url, ssl:{ca,rejectUnauthorized:true}, max:2, connectionTimeoutMillis:4000,statement_timeout:5000 });
    return {
      async list(since?: number): Promise<Revision[]> {
        return (await pool.query('SELECT revision, created::float8 AS created, data FROM pen_fight_live.releases WHERE revision > $1 ORDER BY revision DESC LIMIT $2',
          [since ?? 0, since === undefined ? 12 : 1])).rows;
      },
      async add(item: Revision) {
        const saved = await pool.query('INSERT INTO pen_fight_live.releases VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',
          [item.revision, item.created, item.data]);
        return saved.rowCount === 1;
      }
    };
  }
  if (!process.env.LIVEOPS_DB_PATH) return;
  const db = new DatabaseSync(process.env.LIVEOPS_DB_PATH);
  db.exec('CREATE TABLE IF NOT EXISTS releases (revision INTEGER PRIMARY KEY, created INTEGER NOT NULL, data TEXT NOT NULL)');
  return {
    async list(): Promise<Revision[]> {
      return db.prepare('SELECT * FROM releases ORDER BY revision DESC LIMIT 12').all()
        .map(r => ({revision:Number(r.revision), created:Number(r.created), data:JSON.parse(String(r.data))}));
    },
    async add(item: Revision) {
      return db.prepare('INSERT OR IGNORE INTO releases VALUES (?,?,?)').run(item.revision,item.created,JSON.stringify(item.data)).changes === 1;
    }
  };
}

export function attachLiveOps(app: Express, metrics: () => Promise<unknown>) {
  const store = openLiveStore();
  if (!store) return;
  const key = Buffer.from(process.env.LIVEOPS_ADMIN_KEY ?? '');
  let current: Revision | undefined;
  function activate(item: Revision) {
    if (current && current.revision >= item.revision) return;
    installCatalog(decode(item.data));
    current = item;
  }
  async function refresh(since?: number) {
    const items = await store!.list(since);
    activate(items[0] ?? initial);
    return items;
  }
  const recover = () => { void refresh(current?.revision ?? 0).catch(() => console.error('LiveOps storage unavailable. Retaining last configuration.')); };
  recover();
  if (process.env.LIVEOPS_DATABASE_URL || process.env.LIVEOPS_USE_COMPETITION_DB === 'true') setInterval(recover,60000).unref();
  app.get('/api/online/live', (req,res) => {
    res.set('Cache-Control','no-store');
    if (!current) { res.sendStatus(503); return; }
    if (req.query.since === String(current.revision)) { res.status(204).end(); return; }
    res.json(current);
  });
  if (key.length < 32) return;
  const admin = express.Router();
  app.use('/liveops', admin);
  admin.use((_req,res,next) => {
    res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
      'Content-Security-Policy':"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; img-src 'self' data:; object-src 'none'"});
    next();
  });
  admin.use(express.static(fileURLToPath(new URL('./dashboard/',import.meta.url)),{redirect:false}));
  admin.get('/', (_req,res) => res.sendFile(fileURLToPath(new URL('./dashboard/index.html',import.meta.url))));
  admin.use((req,res,next) => {
    const header = req.get('authorization') ?? '';
    const value = Buffer.from(header.startsWith('Bearer ') ? header.slice(7) : '');
    if (value.length !== key.length || !timingSafeEqual(value,key)) { res.sendStatus(401); return; }
    next();
  });
  admin.get('/state', async (_req,res) => {
    try {
      const rows = await refresh();
      res.json({ current, history:[...rows,initial].filter(r => r.revision < current!.revision)
        .map(({revision,created}) => ({revision,created})), pens:PENS.map(({id,name})=>({id,name})),
        metrics: await metrics().catch(()=>null) });
    } catch { res.sendStatus(503); }
  });
  admin.post('/publish', express.json({limit:maxBytes+1024}), async (req,res) => {
    try {
      const rows = await refresh();
      const base = current!;
      if (base.revision !== req.body?.base) { res.status(409).send('Reload the latest revision first.'); return; }
      let data: LiveConfig;
      try {
        if (req.body.rollback !== undefined) {
          const old = [...rows,initial].find(row => row.revision === req.body.rollback);
          if (!old) throw new Error('Revision unavailable');
          data = structuredClone(old.data);
          // Keep new unlocks accessible even after reverting balance or artwork.
          data.leagues.push(...base.data.leagues.slice(data.leagues.length));
          data.skins.push(...base.data.skins.slice(data.skins.length));
          data.fighters.push(...base.data.fighters.slice(data.fighters.length));
        } else data = decode(req.body.data);
        decode(data);
        checkRelease(data,base.data);
      } catch (err) { res.status(400).send(err instanceof Error ? err.message : 'Invalid draft'); return; }
      const next = {revision:base.revision+1, created:Date.now(), data};
      if (!await store.add(next)) { res.status(409).send('Another editor published first. Reload.'); return; }
      activate(next);
      res.json({revision:next.revision});
    } catch { res.sendStatus(503); }
  });
  const badBody: express.ErrorRequestHandler = (_error,_req,res,_next) => { res.status(400).send('Invalid or oversized draft.'); };
  admin.use(badBody);
}
