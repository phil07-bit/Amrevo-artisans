import {
  type Actor, ARTISAN_TAGS, CLIENT_TAGS, IllegalTransition, type JobEvent, type JobState, makeStartCode, nextState,
  type PaymentMethod, type QuoteItem, settleApprovedJob, settleCalloutOnly, summariseQuote, validateRating, assertLatLng, ratingsRevealed, bayesianAverage,
} from '@amrevo/domain';
import { randomUUID } from 'node:crypto';
import { type Db, type Tx, withTx } from '../db';
import { badRequest, conflict, forbidden, HttpError, notFound } from '../lib/errors';
import type { AuthUser } from '../lib/auth';

export interface JobRow {
  id: string; client_id: string; artisan_id: string | null; service_id: number; callout_fee: number; state: JobState;
  address_text: string; ghana_post_gps: string | null; landmark: string | null; description: string; start_code: string;
  scheduled_for: Date | null; payment_method: PaymentMethod; approved_quote_version: number | null;
  lat: number; lng: number; completed_at: Date | null; created_at: Date;
}

const JOB_COLS = `j.id, j.client_id, j.artisan_id, j.service_id, j.callout_fee, j.state, j.address_text, j.ghana_post_gps,
  j.landmark, j.description, j.start_code, j.scheduled_for, j.payment_method, j.approved_quote_version,
  ST_Y(j.location::geometry) AS lat, ST_X(j.location::geometry) AS lng, j.completed_at, j.created_at`;

export async function lockJob(tx: Tx, jobId: string): Promise<JobRow> {
  const { rows } = await tx.query<JobRow>(`SELECT ${JOB_COLS} FROM jobs j WHERE j.id = $1 FOR UPDATE`, [jobId]);
  if (!rows[0]) throw notFound('Job not found');
  return rows[0];
}

/** Work out which role this user plays on this job. */
export function roleOn(job: Pick<JobRow, 'client_id' | 'artisan_id'>, user: AuthUser): Actor | null {
  if (job.client_id === user.sub) return 'client';
  if (job.artisan_id && job.artisan_id === user.sub) return 'artisan';
  if (user.ops) return 'ops';
  return null;
}

/** Apply a state-machine event inside a transaction and append it to the event log. */
export async function applyEvent(tx: Tx, job: JobRow, event: JobEvent, actor: Actor, actorId: string | null,
  payload: Record<string, unknown> = {}, clientTs?: string): Promise<JobState> {
  let to: JobState;
  try { to = nextState(job.state, event, actor); } catch (e) {
    if (e instanceof IllegalTransition) throw conflict('illegal_transition', e.message);
    throw e;
  }
  await tx.query('UPDATE jobs SET state = $2, updated_at = now() WHERE id = $1', [job.id, to]);
  await tx.query(
    `INSERT INTO job_events (job_id, event, from_state, to_state, actor_id, actor_role, client_ts, payload)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [job.id, event, job.state, to, actorId, actor, clientTs ?? null, JSON.stringify(payload)]);
  job.state = to;
  return to;
}

export interface CreateJobInput {
  serviceId: number; lat: number; lng: number; addressText: string; ghanaPostGps?: string; landmark?: string;
  description: string; scheduledFor?: string; paymentMethod?: PaymentMethod;
}

export async function createJob(db: Db, clientId: string, input: CreateJobInput) {
  try { assertLatLng(input); } catch (e) { throw badRequest('invalid_location', (e as Error).message); }
  const svc = await db.query<{ id: number; callout_fee: number; tier: string }>(
    'SELECT id, callout_fee, tier FROM services WHERE id = $1 AND active', [input.serviceId]);
  if (!svc.rows[0]) throw badRequest('unknown_service', 'That service is not available');
  if (svc.rows[0].tier === 'inspection' && !input.scheduledFor) throw badRequest('schedule_required', 'Inspection-first jobs must be scheduled');
  const startCode = makeStartCode();
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO jobs (client_id, service_id, callout_fee, location, address_text, ghana_post_gps, landmark, description,
       start_code, scheduled_for, payment_method)
     VALUES ($1,$2,$3, ST_SetSRID(ST_MakePoint($5,$4),4326)::geography, $6,$7,$8,$9,$10,$11,$12) RETURNING id`,
    [clientId, input.serviceId, svc.rows[0].callout_fee, input.lat, input.lng, input.addressText.trim(),
      input.ghanaPostGps ?? null, input.landmark ?? null, input.description.trim(), startCode,
      input.scheduledFor ?? null, input.paymentMethod ?? 'momo']);
  return { id: rows[0]!.id, startCode, calloutFee: svc.rows[0].callout_fee };
}

/**
 * The job as a given viewer may see it. Artisans see the exact address only after accepting;
 * the start code is shown to the client only, since it proves the artisan arrived.
 */
export async function getJobFor(db: Db, jobId: string, user: AuthUser) {
  const { rows } = await db.query<JobRow>(`SELECT ${JOB_COLS} FROM jobs j WHERE j.id = $1`, [jobId]);
  const job = rows[0];
  if (!job) throw notFound('Job not found');
  let role = roleOn(job, user);
  if (!role && user.artisan) {
    const offer = await db.query('SELECT 1 FROM job_offers WHERE job_id = $1 AND artisan_id = $2 AND status = $3', [jobId, user.sub, 'pending']);
    if (offer.rowCount) role = 'artisan';
  }
  if (!role) throw notFound('Job not found');
  const assigned = role !== 'artisan' || job.artisan_id === user.sub;
  const quote = await db.query<{ version: number; labour: number; materials: number; within_band: boolean; status: string }>(
    'SELECT version, labour, materials, within_band, status FROM quotes WHERE job_id = $1 ORDER BY version DESC LIMIT 1', [jobId]);
  const latest = quote.rows[0];
  const items = latest
    ? (await db.query('SELECT kind, description, qty, unit_price AS "unitPrice" FROM quote_items WHERE job_id = $1 AND version = $2 ORDER BY id', [jobId, latest.version])).rows
    : [];
  const svc = (await db.query<{ category_id: string; category: string; tier: string; band_min: number; band_max: number | null }>(
    `SELECT s.category_id, c.name AS category, s.tier, s.band_min, s.band_max FROM services s JOIN categories c ON c.id = s.category_id WHERE s.id = $1`,
    [job.service_id])).rows[0]!;
  return {
    id: job.id, state: job.state, serviceId: job.service_id, calloutFee: job.callout_fee, description: job.description,
    scheduledFor: job.scheduled_for, paymentMethod: job.payment_method, artisanId: job.artisan_id,
    location: assigned ? { lat: job.lat, lng: job.lng } : { lat: round2(job.lat), lng: round2(job.lng) },
    addressText: assigned ? job.address_text : null,
    ghanaPostGps: assigned ? job.ghana_post_gps : null,
    landmark: assigned ? job.landmark : null,
    startCode: role === 'client' ? job.start_code : undefined,
    latestQuote: latest ? { ...latest, items } : null,
    service: { categoryId: svc.category_id, category: svc.category, tier: svc.tier, bandMin: svc.band_min, bandMax: svc.band_max },
    artisan: role === 'client' && job.artisan_id ? await artisanCard(db, job.artisan_id, job.state) : null,
    createdAt: job.created_at,
    viewerRole: role,
  };
}
/**
 * What a client sees about their assigned artisan. No phone number: contact goes through the
 * app so jobs are not taken off-platform. Position is shared only while the artisan is on the
 * way (last ping; the realtime stream comes in M3).
 */
async function artisanCard(db: Db, artisanId: string, state: JobState) {
  const { rows } = await db.query<{ name: string | null; level: string; rating_sum: number; rating_count: number; lat: number | null; lng: number | null; jobs_done: number }>(
    `SELECT u.name, p.level, p.rating_sum, p.rating_count,
            ST_Y(p.last_location::geometry) AS lat, ST_X(p.last_location::geometry) AS lng,
            (SELECT count(*) FROM jobs x WHERE x.artisan_id = p.user_id AND x.state IN ('paid','rated'))::int AS jobs_done
     FROM artisan_profiles p JOIN users u ON u.id = p.user_id WHERE p.user_id = $1`, [artisanId]);
  const a = rows[0];
  if (!a) return null;
  const sharing = state === 'assigned' || state === 'en_route';
  return {
    id: artisanId, name: a.name ?? 'Your artisan', level: a.level,
    rating: Math.round(bayesianAverage(a.rating_sum, a.rating_count) * 10) / 10, ratingCount: a.rating_count, jobsDone: a.jobs_done,
    location: sharing && a.lat !== null && a.lng !== null ? { lat: a.lat, lng: a.lng } : null,
  };
}

/** A client's recent jobs, newest first, for the history screen. */
export async function listClientJobs(db: Db, clientId: string) {
  const { rows } = await db.query(
    `SELECT j.id, j.state, j.created_at AS "createdAt", j.address_text AS "addressText", c.name AS category, s.tier,
            j.callout_fee AS "calloutFee", u.name AS "artisanName"
     FROM jobs j JOIN services s ON s.id = j.service_id JOIN categories c ON c.id = s.category_id
     LEFT JOIN users u ON u.id = j.artisan_id
     WHERE j.client_id = $1 ORDER BY j.created_at DESC LIMIT 30`, [clientId]);
  return rows;
}

const round2 = (x: number) => Math.round(x * 100) / 100; // ~1 km blur before acceptance

const CLIENT_EVENTS: JobEvent[] = ['SCHEDULE', 'DECLINE_QUOTE', 'CONFIRM', 'DISPUTE', 'CANCEL'];
const ARTISAN_EVENTS: JobEvent[] = ['DEPART', 'ARRIVE', 'PAUSE', 'RESUME', 'COMPLETE', 'DISPUTE', 'CANCEL'];

/** Generic event endpoint for events with no extra data beyond what's checked here. */
export async function userEvent(db: Db, jobId: string, user: AuthUser, event: JobEvent,
  opts: { startCode?: string; scheduledFor?: string; clientTs?: string; reason?: string }, takeRateBps: number) {
  return withTx(db, async (tx) => {
    const job = await lockJob(tx, jobId);
    const role = roleOn(job, user);
    if (!role) throw notFound('Job not found');
    const allowed = role === 'client' ? CLIENT_EVENTS : role === 'artisan' ? ARTISAN_EVENTS : ['CANCEL', 'RESOLVE'];
    if (!allowed.includes(event)) throw forbidden(`${event} is not available here`);
    if (event === 'ARRIVE' && opts.startCode !== job.start_code) throw badRequest('wrong_start_code', 'Start code does not match. Ask the client to read it from their app.');
    if (event === 'SCHEDULE') {
      if (!opts.scheduledFor || Number.isNaN(Date.parse(opts.scheduledFor))) throw badRequest('schedule_required', 'Pick a date and time');
      await tx.query('UPDATE jobs SET scheduled_for = $2 WHERE id = $1', [jobId, opts.scheduledFor]);
    }
    const from = job.state;
    await applyEvent(tx, job, event, role, user.sub, opts.reason ? { reason: opts.reason } : {}, opts.clientTs);
    if (event === 'CANCEL') await tx.query(`UPDATE job_offers SET status = 'withdrawn' WHERE job_id = $1 AND status = 'pending'`, [jobId]);
    if (event === 'COMPLETE') await tx.query('UPDATE jobs SET completed_at = now() WHERE id = $1', [jobId]);
    if (event === 'DECLINE_QUOTE') {
      await tx.query(`UPDATE quotes SET status = 'declined' WHERE job_id = $1 AND status = 'sent'`, [jobId]);
      await postSettlement(tx, job, settleCalloutOnly(job.callout_fee), 'Call-out only (quote declined)');
    }
    if (event === 'CONFIRM') await settleJob(tx, job, takeRateBps);
    if (event === 'DISPUTE') await tx.query('INSERT INTO disputes (job_id, opened_by, reason) VALUES ($1,$2,$3)', [jobId, user.sub, opts.reason ?? 'Not given']);
    return { from, state: job.state };
  });
}

export async function sendQuote(db: Db, jobId: string, user: AuthUser, items: QuoteItem[]) {
  return withTx(db, async (tx) => {
    const job = await lockJob(tx, jobId);
    if (roleOn(job, user) !== 'artisan') throw notFound('Job not found');
    const svc = await tx.query<{ band_min: number; band_max: number | null }>('SELECT band_min, band_max FROM services WHERE id = $1', [job.service_id]);
    let summary;
    try { summary = summariseQuote(items, { bandMin: svc.rows[0]!.band_min, bandMax: svc.rows[0]!.band_max }); }
    catch (e) { throw badRequest('invalid_quote', (e as Error).message); }
    const v = await tx.query<{ v: number }>('SELECT coalesce(max(version),0)+1 AS v FROM quotes WHERE job_id = $1', [jobId]);
    const version = v.rows[0]!.v;
    await applyEvent(tx, job, 'SEND_QUOTE', 'artisan', user.sub, { version });
    await tx.query(`UPDATE quotes SET status = 'superseded' WHERE job_id = $1 AND status IN ('sent','approved')`, [jobId]);
    await tx.query('INSERT INTO quotes (job_id, version, labour, materials, within_band) VALUES ($1,$2,$3,$4,$5)',
      [jobId, version, summary.labour, summary.materials, summary.withinBand]);
    for (const it of items) {
      await tx.query('INSERT INTO quote_items (job_id, version, kind, description, qty, unit_price) VALUES ($1,$2,$3,$4,$5,$6)',
        [jobId, version, it.kind, it.description.trim(), it.qty, it.unitPrice]);
    }
    return { version, ...summary };
  });
}

/** Client approves a specific quote version, so they never approve a quote that changed under them. */
export async function approveQuote(db: Db, jobId: string, user: AuthUser, version: number) {
  return withTx(db, async (tx) => {
    const job = await lockJob(tx, jobId);
    if (roleOn(job, user) !== 'client') throw notFound('Job not found');
    const q = await tx.query(`SELECT 1 FROM quotes WHERE job_id = $1 AND version = $2 AND status = 'sent'`, [jobId, version]);
    if (!q.rowCount) throw conflict('quote_changed', 'This quote has been replaced. Review the latest one.');
    await applyEvent(tx, job, 'APPROVE_QUOTE', 'client', user.sub, { version });
    await tx.query(`UPDATE quotes SET status = 'approved' WHERE job_id = $1 AND version = $2`, [jobId, version]);
    await tx.query('UPDATE jobs SET approved_quote_version = $2 WHERE id = $1', [jobId, version]);
    return { state: job.state, version };
  });
}

async function settleJob(tx: Tx, job: JobRow, takeRateBps: number) {
  const q = await tx.query<{ labour: number; materials: number }>(
    'SELECT labour, materials FROM quotes WHERE job_id = $1 AND version = $2', [job.id, job.approved_quote_version]);
  if (!q.rows[0]) throw new HttpError(500, 'no_quote', 'Completed job has no approved quote');
  const s = settleApprovedJob({ callout: job.callout_fee, labour: q.rows[0].labour, materials: q.rows[0].materials, takeRateBps, method: job.payment_method });
  await tx.query(
    `INSERT INTO payments (job_id, kind, method, amount, status, provider, idempotency_key)
     VALUES ($1,'balance',$2,$3,$4,$5,$6) ON CONFLICT (idempotency_key) DO NOTHING`,
    [job.id, job.payment_method, s.balanceDue, job.payment_method === 'cash' ? 'succeeded' : 'pending',
      job.payment_method === 'cash' ? 'cash' : 'pending_provider', `balance:${job.id}`]);
  await postSettlement(tx, job, s, 'Job settled');
}

/**
 * Double-entry postings. Digital: clearing → artisan wallet and platform revenue.
 * Cash: artisan already holds the money, so the fee is posted as debt owed by the artisan.
 */
async function postSettlement(tx: Tx, job: JobRow, s: ReturnType<typeof settleCalloutOnly>, memo: string) {
  if (!job.artisan_id) return;
  const entry = randomUUID();
  const a = job.artisan_id;
  const rows: [string, number][] = job.payment_method === 'cash' && s.balanceDue > 0
    ? [
        // The call-out was paid digitally at booking; the balance was paid in cash to the artisan.
        [`clearing:provider`, s.calloutPaid], [`artisan:${a}`, -s.calloutPaid],
        [`artisan_debt:${a}`, s.platformFee], [`platform:revenue`, -s.platformFee],
      ]
    : [[`clearing:provider`, s.clientTotal], [`artisan:${a}`, -s.artisanEarnings], [`platform:revenue`, -s.platformFee]];
  for (const [account, amount] of rows) {
    if (amount === 0) continue;
    await tx.query('INSERT INTO ledger_entries (entry_id, job_id, account, amount, memo) VALUES ($1,$2,$3,$4,$5)', [entry, job.id, account, amount, memo]);
  }
  const walletCredit = job.payment_method === 'cash' && s.balanceDue > 0 ? s.calloutPaid : s.artisanEarnings;
  await tx.query('UPDATE artisan_profiles SET wallet_balance = wallet_balance + $2, debt = debt + $3 WHERE user_id = $1',
    [a, walletCredit, s.artisanDebt]);
}

export async function rateJob(db: Db, jobId: string, user: AuthUser, stars: number, tags: string[], comment?: string) {
  return withTx(db, async (tx) => {
    const job = await lockJob(tx, jobId);
    const role = roleOn(job, user);
    if (role !== 'client' && role !== 'artisan') throw notFound('Job not found');
    if (job.state !== 'paid') throw conflict('not_rateable', 'You can rate once the job is paid');
    const direction = role === 'client' ? 'client_to_artisan' : 'artisan_to_client';
    try { validateRating(stars, tags, role === 'client' ? CLIENT_TAGS : ARTISAN_TAGS); } catch (e) { throw badRequest('invalid_rating', (e as Error).message); }
    const ratee = role === 'client' ? job.artisan_id! : job.client_id;
    const ins = await tx.query(
      `INSERT INTO ratings (job_id, rater_id, ratee_id, direction, stars, tags, comment) VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (job_id, direction) DO NOTHING`, [jobId, user.sub, ratee, direction, stars, tags, comment ?? null]);
    if (!ins.rowCount) throw conflict('already_rated', 'You have already rated this job');
    if (role === 'client') {
      await tx.query('UPDATE artisan_profiles SET rating_sum = rating_sum + $2, rating_count = rating_count + 1 WHERE user_id = $1', [ratee, stars]);
    }
    const n = await tx.query<{ n: number }>('SELECT count(*)::int AS n FROM ratings WHERE job_id = $1', [jobId]);
    if (n.rows[0]!.n === 2) await applyEvent(tx, job, 'BOTH_RATED', 'system', null);
    return { state: job.state };
  });
}

/** Ratings on a job, hidden from each side until both have rated or 72 hours have passed. */
export async function getRatings(db: Db, jobId: string, user: AuthUser, now = new Date()) {
  const { rows } = await db.query<JobRow>(`SELECT ${JOB_COLS} FROM jobs j WHERE j.id = $1`, [jobId]);
  const job = rows[0];
  if (!job || !roleOn(job, user)) throw notFound('Job not found');
  const r = await db.query<{ direction: string; stars: number; tags: string[]; comment: string | null; rater_id: string }>(
    'SELECT direction, stars, tags, comment, rater_id FROM ratings WHERE job_id = $1', [jobId]);
  const revealed = ratingsRevealed({
    clientRated: r.rows.some((x) => x.direction === 'client_to_artisan'),
    artisanRated: r.rows.some((x) => x.direction === 'artisan_to_client'),
    completedAt: job.completed_at ?? now, now,
  });
  // Ops always see everything; participants always see their own rating.
  return r.rows.filter((x) => revealed || user.ops || x.rater_id === user.sub)
    .map(({ direction, stars, tags, comment }) => ({ direction, stars, tags, comment }));
}
