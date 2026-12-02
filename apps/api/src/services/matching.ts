import {
  type CandidateFeatures, DEFAULT_WEIGHTS, levelAtLeast, type ArtisanLevel, MAX_MATCH_MS, nextOffer, OFFER_TTL_MS,
  RADIUS_STEPS_KM, rankCandidates, roughEtaMin,
} from '@amrevo/domain';
import { type Db, type Tx, withTx } from '../db';
import { conflict, notFound } from '../lib/errors';
import { applyEvent, lockJob, type JobRow } from './jobs';

interface CandidateRow {
  artisan_id: string; distance_m: number; level: ArtisanLevel; rating_sum: number; rating_count: number;
  offers_30d: number; accepted_30d: number; assigned_30d: number; completed_30d: number;
  idle_min: number; worked_for_client: boolean;
}

/**
 * Find eligible artisans near the job: online, skilled in the category, level allowed for the tier,
 * not on an active job, under their cash-debt limit, seen in the last 10 minutes.
 */
async function findCandidates(tx: Tx, job: JobRow, radiusKm: number, now: Date): Promise<CandidateRow[]> {
  const { rows } = await tx.query<CandidateRow>(`
    WITH svc AS (SELECT category_id, min_level FROM services WHERE id = $2)
    SELECT p.user_id AS artisan_id,
           ST_Distance(p.last_location, j.location) AS distance_m,
           p.level, p.rating_sum, p.rating_count,
           (SELECT count(*) FROM job_offers o WHERE o.artisan_id = p.user_id AND o.sent_at > $4::timestamptz - interval '30 days' AND o.status <> 'withdrawn')::int AS offers_30d,
           (SELECT count(*) FROM job_offers o WHERE o.artisan_id = p.user_id AND o.sent_at > $4::timestamptz - interval '30 days' AND o.status = 'accepted')::int AS accepted_30d,
           (SELECT count(*) FROM jobs x WHERE x.artisan_id = p.user_id AND x.created_at > $4::timestamptz - interval '30 days')::int AS assigned_30d,
           (SELECT count(*) FROM jobs x WHERE x.artisan_id = p.user_id AND x.created_at > $4::timestamptz - interval '30 days'
              AND x.state IN ('completed','paid','rated'))::int AS completed_30d,
           coalesce(extract(epoch FROM ($4::timestamptz - p.last_assigned_at)) / 60, 240)::float AS idle_min,
           EXISTS (SELECT 1 FROM jobs x WHERE x.artisan_id = p.user_id AND x.client_id = j.client_id AND x.state IN ('paid','rated')) AS worked_for_client
    FROM jobs j, svc, artisan_profiles p
    JOIN users u ON u.id = p.user_id AND u.status = 'active'
    JOIN artisan_skills s ON s.artisan_id = p.user_id AND s.category_id = (SELECT category_id FROM svc)
    WHERE j.id = $1
      AND p.online AND p.last_seen_at > $4::timestamptz - interval '10 minutes'
      AND p.debt < p.debt_limit
      AND p.user_id <> j.client_id
      AND ST_DWithin(p.last_location, j.location, $3 * 1000)
      AND NOT EXISTS (SELECT 1 FROM jobs a WHERE a.artisan_id = p.user_id
                      AND a.state IN ('assigned','en_route','arrived','quoted','in_progress'))`,
    [job.id, job.service_id, radiusKm, now]);
  const minLevel = (await tx.query<{ min_level: ArtisanLevel }>('SELECT min_level FROM services WHERE id = $1', [job.service_id])).rows[0]!.min_level;
  return rows.filter((r) => levelAtLeast(r.level, minLevel));
}

const toFeatures = (r: CandidateRow): CandidateFeatures => ({
  artisanId: r.artisan_id,
  etaMin: roughEtaMin(r.distance_m),
  ratingSum: r.rating_sum,
  ratingCount: r.rating_count,
  // New artisans get neutral defaults rather than being punished for having no history.
  completionRate30d: r.assigned_30d ? r.completed_30d / r.assigned_30d : 0.8,
  acceptanceRate30d: r.offers_30d ? r.accepted_30d / r.offers_30d : 0.8,
  idleMinutesToday: r.idle_min,
  hasWorkedForClient: r.worked_for_client,
});

/**
 * Offer the job to the best artisan not yet offered, widening the radius when needed.
 * Returns the artisan offered, or null if nobody is available (job stays in "matching"
 * until the sweep times it out).
 */
export async function offerNext(tx: Tx, job: JobRow, now: Date): Promise<string | null> {
  const prior = await tx.query<{ artisan_id: string }>('SELECT artisan_id FROM job_offers WHERE job_id = $1', [job.id]);
  const offered = new Set(prior.rows.map((r) => r.artisan_id));
  for (const radius of RADIUS_STEPS_KM) {
    const cands = await findCandidates(tx, job, radius, now);
    const ranked = rankCandidates(cands.map(toFeatures), DEFAULT_WEIGHTS);
    const pick = nextOffer(ranked, offered);
    if (!pick) continue;
    const features = cands.find((c) => c.artisan_id === pick.artisanId)!;
    await tx.query(
      `INSERT INTO job_offers (job_id, artisan_id, rank, score, features, sent_at, expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [job.id, pick.artisanId, offered.size + 1, pick.score, JSON.stringify({ ...toFeatures(features), parts: pick.parts, radiusKm: radius }),
        now, new Date(now.getTime() + OFFER_TTL_MS)]);
    return pick.artisanId;
  }
  return null;
}

/** Called once the call-out payment succeeds: move the job to matching and send the first offer. */
export async function startMatching(db: Db, jobId: string, now = new Date()) {
  return withTx(db, async (tx) => {
    const job = await lockJob(tx, jobId);
    await applyEvent(tx, job, 'AUTHORISE_CALLOUT', 'system', null);
    await tx.query('UPDATE jobs SET matching_started_at = $2 WHERE id = $1', [jobId, now]);
    const offeredTo = await offerNext(tx, job, now);
    return { state: job.state, offeredTo };
  });
}

export async function respondToOffer(db: Db, offerId: string, artisanId: string, accept: boolean, now = new Date()) {
  return withTx(db, async (tx) => {
    const { rows } = await tx.query<{ job_id: string; status: string; expires_at: Date }>(
      'SELECT job_id, status, expires_at FROM job_offers WHERE id = $1 AND artisan_id = $2 FOR UPDATE', [offerId, artisanId]);
    const offer = rows[0];
    if (!offer) throw notFound('Offer not found');
    if (offer.status !== 'pending') throw conflict('offer_closed', 'This job is no longer available');
    if (offer.expires_at <= now) {
      await tx.query(`UPDATE job_offers SET status = 'expired' WHERE id = $1`, [offerId]);
      throw conflict('offer_expired', 'This offer timed out');
    }
    const job = await lockJob(tx, offer.job_id);
    if (!accept) {
      await tx.query(`UPDATE job_offers SET status = 'declined', responded_at = $2 WHERE id = $1`, [offerId, now]);
      const next = job.state === 'matching' ? await offerNext(tx, job, now) : null;
      return { status: 'declined' as const, nextOfferedTo: next };
    }
    await applyEvent(tx, job, 'ACCEPT', 'artisan', artisanId, { offerId });
    await tx.query('UPDATE jobs SET artisan_id = $2 WHERE id = $1', [job.id, artisanId]);
    await tx.query('UPDATE artisan_profiles SET last_assigned_at = $2 WHERE user_id = $1', [artisanId, now]);
    await tx.query(`UPDATE job_offers SET status = 'accepted', responded_at = $2 WHERE id = $1`, [offerId, now]);
    await tx.query(`UPDATE job_offers SET status = 'withdrawn' WHERE job_id = $1 AND status = 'pending'`, [job.id]);
    return { status: 'accepted' as const, jobId: job.id };
  });
}

/**
 * Periodic sweep (run every ~5 s by a worker): expire stale offers and offer onward;
 * time out jobs that have been matching for too long so the client can schedule instead.
 */
export async function sweep(db: Db, now = new Date()) {
  const expired = await db.query<{ id: string; job_id: string }>(
    `SELECT id, job_id FROM job_offers WHERE status = 'pending' AND expires_at <= $1`, [now]);
  let reoffered = 0, timedOut = 0;
  for (const o of expired.rows) {
    await withTx(db, async (tx) => {
      const job = await lockJob(tx, o.job_id);
      const upd = await tx.query(`UPDATE job_offers SET status = 'expired' WHERE id = $1 AND status = 'pending'`, [o.id]);
      if (upd.rowCount && job.state === 'matching' && await offerNext(tx, job, now)) reoffered++;
    });
  }
  const stale = await db.query<{ id: string }>(
    `SELECT id FROM jobs WHERE state = 'matching' AND matching_started_at <= $1`, [new Date(now.getTime() - MAX_MATCH_MS)]);
  for (const j of stale.rows) {
    await withTx(db, async (tx) => {
      const job = await lockJob(tx, j.id);
      if (job.state !== 'matching') return;
      await tx.query(`UPDATE job_offers SET status = 'withdrawn' WHERE job_id = $1 AND status = 'pending'`, [j.id]);
      await applyEvent(tx, job, 'MATCH_TIMEOUT', 'system', null);
      timedOut++;
    });
  }
  return { expired: expired.rowCount ?? 0, reoffered, timedOut };
}
