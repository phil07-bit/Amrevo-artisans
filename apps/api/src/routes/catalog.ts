import type { FastifyInstance } from 'fastify';

export async function catalogRoutes(app: FastifyInstance) {
  app.get('/catalog', async () => {
    const { rows } = await app.deps.db.query(`
      SELECT c.id, c.name,
        json_agg(json_build_object('serviceId', s.id, 'tier', s.tier, 'calloutFee', s.callout_fee,
          'bandMin', s.band_min, 'bandMax', s.band_max) ORDER BY s.callout_fee) AS tiers
      FROM categories c JOIN services s ON s.category_id = c.id AND s.active
      GROUP BY c.id, c.name ORDER BY c.name`);
    return { currency: 'GHS', minorUnit: 'pesewas', categories: rows };
  });
}
