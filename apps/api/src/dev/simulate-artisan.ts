/**
 * Development helper: a pretend artisan who takes client-app bookings end to end, so the
 * client app can be clicked through without a second phone or the artisan app (M4).
 *
 *   npm run sim:artisan -w @amrevo/api            # Kwame, East Legon, plumbing etc.
 *   SIM_STEP_MS=2000 npm run sim:artisan -w @amrevo/api
 *
 * It talks to the same database as the running API and drives the job through the real
 * routes in-process (app.inject). It reads the start code from the database, which a real
 * artisan never can, so it refuses to run in production.
 */
import { buildApp } from '../app';
import { loadConfig } from '../config';
import { createPool } from '../db';
import { ConsoleSms } from '../lib/sms';

const config = loadConfig();
if (config.nodeEnv === 'production') throw new Error('simulate-artisan is for development only');

const PHONE = process.env.SIM_PHONE ?? '+233249990001';
const NAME = process.env.SIM_NAME ?? 'Kwame Asante';
const START = { lat: Number(process.env.SIM_LAT ?? 5.6420), lng: Number(process.env.SIM_LNG ?? -0.1680) }; // ~1 km from East Legon
const STEP_MS = Number(process.env.SIM_STEP_MS ?? 4000);

const db = createPool(config.databaseUrl);
// nodeEnv 'test' only silences request logging; the simulator prints its own one-line log.
const app = await buildApp({ db, sms: new ConsoleSms(true), config: { ...config, nodeEnv: 'test' } });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log = (m: string) => console.log(`[${new Date().toLocaleTimeString()}] ${NAME}: ${m}`);

// Create or reuse the artisan account and give it every launch category.
const u = await db.query<{ id: string }>(`INSERT INTO users (phone, name, is_artisan) VALUES ($1,$2,true)
  ON CONFLICT (phone) DO UPDATE SET name = EXCLUDED.name, is_artisan = true RETURNING id`, [PHONE, NAME]);
const id = u.rows[0]!.id;
await db.query(`INSERT INTO artisan_profiles (user_id, level, rating_sum, rating_count) VALUES ($1,'verified',190,40)
  ON CONFLICT (user_id) DO UPDATE SET level = 'verified', debt = 0`, [id]);
await db.query(`INSERT INTO artisan_skills (artisan_id, category_id, verified) SELECT $1, id, true FROM categories ON CONFLICT DO NOTHING`, [id]);
const token = app.jwt.sign({ sub: id, artisan: true, ops: false });

async function call<T = any>(method: 'GET' | 'POST', url: string, body?: unknown): Promise<T> {
  const r = await app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(body ? { payload: body as object } : {}) });
  const json = r.body ? r.json() : undefined;
  if (r.statusCode >= 400) throw new Error(`${method} ${url} → ${r.statusCode} ${JSON.stringify(json)}`);
  return json as T;
}
const state = async (jobId: string) => (await call<{ state: string }>('GET', `/jobs/${jobId}`)).state;
async function waitFor(jobId: string, want: string[], timeoutMs = 10 * 60_000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const s = await state(jobId);
    if (want.includes(s)) return s;
    if (['cancelled', 'closed_callout_only', 'rated'].includes(s)) return s;
    await call('POST', '/artisan/status', { online: true, ...pos });
    await sleep(2000);
  }
  return 'timeout';
}

let pos = { ...START };
const goOnline = () => call('POST', '/artisan/status', { online: true, ...pos });

async function runJob(offer: { id: string; jobId: string; category: string; tier: string }) {
  await sleep(STEP_MS);
  await call('POST', `/offers/${offer.id}/accept`);
  log(`accepted ${offer.category} ${offer.tier} job ${offer.jobId.slice(0, 8)}`);
  const job = await call<{ location: { lat: number; lng: number } }>('GET', `/jobs/${offer.jobId}`);
  await sleep(STEP_MS);
  await call('POST', `/jobs/${offer.jobId}/events`, { type: 'DEPART' });
  log('on the way');
  // Drive toward the job in 4 hops so the client sees the dot move.
  const from = { ...pos };
  for (let i = 1; i <= 4; i++) {
    pos = { lat: from.lat + ((job.location.lat - from.lat) * i) / 4, lng: from.lng + ((job.location.lng - from.lng) * i) / 4 };
    await goOnline();
    if ((await state(offer.jobId)) === 'cancelled') return log('client cancelled');
    await sleep(STEP_MS);
  }
  const code = (await db.query<{ start_code: string }>('SELECT start_code FROM jobs WHERE id = $1', [offer.jobId])).rows[0]!.start_code;
  await call('POST', `/jobs/${offer.jobId}/events`, { type: 'ARRIVE', startCode: code });
  log(`arrived (start code ${code})`);
  await sleep(STEP_MS * 1.5);
  await call('POST', `/jobs/${offer.jobId}/quotes`, { items: [
    { kind: 'labour', description: 'Replace fitting and trap seal', qty: 1, unitPrice: 22000 },
    { kind: 'material', description: '1/2" compression fitting', qty: 1, unitPrice: 4500 },
    { kind: 'material', description: 'Trap washer set', qty: 1, unitPrice: 1500 },
  ] });
  log('sent quote, waiting for approval');
  const s1 = await waitFor(offer.jobId, ['in_progress']);
  if (s1 !== 'in_progress') return log(`job ended: ${s1}`);
  await sleep(STEP_MS * 1.5);
  await call('POST', `/jobs/${offer.jobId}/events`, { type: 'COMPLETE' });
  log('marked complete, waiting for the client to confirm');
  const s2 = await waitFor(offer.jobId, ['paid']);
  if (s2 !== 'paid') return log(`job ended: ${s2}`);
  await sleep(STEP_MS);
  await call('POST', `/jobs/${offer.jobId}/ratings`, { stars: 5, tags: ['accurate_description', 'paid_promptly'] });
  log('rated the client');
}

log(`online at ${pos.lat},${pos.lng}. Book a job in the client app.`);
for (;;) {
  try {
    await goOnline();
    const offers = await call<Array<{ id: string; jobId: string; category: string; tier: string }>>('GET', '/artisan/offers');
    if (offers[0]) await runJob(offers[0]);
  } catch (e) { log(`error: ${(e as Error).message}`); }
  await sleep(2000);
}
