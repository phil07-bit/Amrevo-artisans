import type { FastifyInstance } from 'fastify';
import { withTx } from '../db';
import { assertOps, requireUser } from '../lib/auth';
import { notFound } from '../lib/errors';
import { sweep } from '../services/matching';

/** Ops console endpoints. Onboarding is done in person; ops records the outcome here. */
export async function opsRoutes(app: FastifyInstance) {
  const { db } = app.deps;
  app.addHook('preHandler', requireUser);
  app.addHook('preHandler', async (req) => assertOps(req.user));

  app.post<{ Params: { userId: string }; Body: { level: 'probation' | 'verified' | 'pro'; categories: string[]; payoutMomo?: string } }>('/ops/artisans/:userId', {
    schema: { body: { type: 'object', required: ['level', 'categories'], properties: {
      level: { enum: ['probation', 'verified', 'pro'] }, categories: { type: 'array', items: { type: 'string' }, minItems: 1 },
      payoutMomo: { type: 'string' },
    } } },
  }, async (req) => withTx(db, async (tx) => {
    const u = await tx.query('UPDATE users SET is_artisan = true WHERE id = $1', [req.params.userId]);
    if (!u.rowCount) throw notFound('User not found');
    await tx.query(`INSERT INTO artisan_profiles (user_id, level, payout_momo) VALUES ($1,$2,$3)
      ON CONFLICT (user_id) DO UPDATE SET level = EXCLUDED.level, payout_momo = coalesce(EXCLUDED.payout_momo, artisan_profiles.payout_momo)`,
      [req.params.userId, req.body.level, req.body.payoutMomo ?? null]);
    await tx.query('DELETE FROM artisan_skills WHERE artisan_id = $1', [req.params.userId]);
    for (const c of req.body.categories) {
      await tx.query('INSERT INTO artisan_skills (artisan_id, category_id, verified) VALUES ($1,$2,true)', [req.params.userId, c]);
    }
    return { ok: true, note: 'The artisan must sign in again to pick up artisan access.' };
  }));

  app.post('/ops/sweep', async () => sweep(db, app.deps.now()));
}
