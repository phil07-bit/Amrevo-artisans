import { assertLatLng } from '@amrevo/domain';
import type { FastifyInstance } from 'fastify';
import { assertArtisan, requireUser } from '../lib/auth';
import { badRequest } from '../lib/errors';
import { respondToOffer } from '../services/matching';

export async function artisanRoutes(app: FastifyInstance) {
  const { db } = app.deps;
  app.addHook('preHandler', requireUser);
  app.addHook('preHandler', async (req) => assertArtisan(req.user));

  /** Go online/offline and report position. The app calls this every ~10 s while online. */
  app.post<{ Body: { online: boolean; lat?: number; lng?: number } }>('/artisan/status', {
    schema: { body: { type: 'object', required: ['online'], properties: { online: { type: 'boolean' }, lat: { type: 'number' }, lng: { type: 'number' } } } },
  }, async (req) => {
    const { online, lat, lng } = req.body;
    if (online) {
      if (lat === undefined || lng === undefined) throw badRequest('location_required', 'Turn on location to go online');
      try { assertLatLng({ lat, lng }); } catch (e) { throw badRequest('invalid_location', (e as Error).message); }
    }
    const r = await db.query(
      `UPDATE artisan_profiles SET online = $2, last_seen_at = $5,
         last_location = CASE WHEN $3::float8 IS NULL THEN last_location ELSE ST_SetSRID(ST_MakePoint($4,$3),4326)::geography END
       WHERE user_id = $1 RETURNING debt, debt_limit`, [req.user.sub, online, lat ?? null, lng ?? null, app.deps.now()]);
    const p = r.rows[0] as { debt: number; debt_limit: number };
    return { online, blockedByDebt: p.debt >= p.debt_limit, debt: p.debt, debtLimit: p.debt_limit };
  });

  app.get('/artisan/offers', async (req) => {
    const { rows } = await db.query(`
      SELECT o.id, o.job_id AS "jobId", o.expires_at AS "expiresAt", s.tier, s.category_id AS category,
             j.callout_fee AS "calloutFee", s.band_min AS "bandMin", s.band_max AS "bandMax", j.description,
             (o.features->>'etaMin')::int AS "etaMin"
      FROM job_offers o JOIN jobs j ON j.id = o.job_id JOIN services s ON s.id = j.service_id
      WHERE o.artisan_id = $1 AND o.status = 'pending' AND o.expires_at > $2`, [req.user.sub, app.deps.now()]);
    return rows;
  });

  app.post<{ Params: { id: string } }>('/offers/:id/accept', async (req) => respondToOffer(db, req.params.id, req.user.sub, true, app.deps.now()));
  app.post<{ Params: { id: string } }>('/offers/:id/decline', async (req) => respondToOffer(db, req.params.id, req.user.sub, false, app.deps.now()));

  app.get('/artisan/wallet', async (req) => {
    const { rows } = await db.query('SELECT wallet_balance AS balance, debt, debt_limit AS "debtLimit", level, rating_sum AS "ratingSum", rating_count AS "ratingCount" FROM artisan_profiles WHERE user_id = $1', [req.user.sub]);
    return rows[0];
  });
}
