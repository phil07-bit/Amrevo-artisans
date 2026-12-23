import type { JobEvent, QuoteItem } from '@amrevo/domain';
import type { FastifyInstance } from 'fastify';
import { requireUser } from '../lib/auth';
import { badRequest, forbidden, notFound } from '../lib/errors';
import { approveQuote, createJob, type CreateJobInput, getJobFor, getRatings, listClientJobs, rateJob, sendQuote, userEvent } from '../services/jobs';
import { startMatching } from '../services/matching';

const uuidParam = { type: 'object', required: ['id'], properties: { id: { type: 'string', format: 'uuid' } } } as const;

export async function jobRoutes(app: FastifyInstance) {
  const { db, config } = app.deps;
  app.addHook('preHandler', requireUser);

  app.post<{ Body: CreateJobInput }>('/jobs', {
    schema: { body: { type: 'object', required: ['serviceId', 'lat', 'lng', 'addressText', 'description'], additionalProperties: false, properties: {
      serviceId: { type: 'integer' }, lat: { type: 'number' }, lng: { type: 'number' },
      addressText: { type: 'string', minLength: 3, maxLength: 300 }, ghanaPostGps: { type: 'string', pattern: '^[A-Z]{2}-?\\d{3,4}-?\\d{4}$' },
      landmark: { type: 'string', maxLength: 200 }, description: { type: 'string', minLength: 5, maxLength: 1000 },
      scheduledFor: { type: 'string', format: 'date-time' }, paymentMethod: { enum: ['momo', 'card', 'cash'] },
    } } },
  }, async (req, reply) => reply.code(201).send(await createJob(db, req.user.sub, req.body)));

  app.get('/jobs', async (req) => listClientJobs(db, req.user.sub));

  app.get<{ Params: { id: string } }>('/jobs/:id', { schema: { params: uuidParam } }, async (req) => getJobFor(db, req.params.id, req.user));

  /**
   * Development payment stub: marks the call-out as paid and starts matching.
   * TODO(M2): replace with a Paystack/Hubtel charge + webhook that calls startMatching.
   */
  app.post<{ Params: { id: string } }>('/jobs/:id/callout/pay', { schema: { params: uuidParam } }, async (req) => {
    if (config.paymentsProvider !== 'fake') throw notFound('Use the payment link sent to your phone');
    const job = await getJobFor(db, req.params.id, req.user);
    if (job.viewerRole !== 'client') throw forbidden();
    await db.query(`INSERT INTO payments (job_id, kind, method, amount, status, provider, idempotency_key)
      VALUES ($1,'callout',$2,$3,'succeeded','fake',$4) ON CONFLICT (idempotency_key) DO NOTHING`,
      [job.id, job.paymentMethod === 'cash' ? 'momo' : job.paymentMethod, job.calloutFee, `callout:${job.id}`]);
    return startMatching(db, job.id, app.deps.now());
  });

  app.post<{ Params: { id: string }; Body: { type: JobEvent; startCode?: string; scheduledFor?: string; clientTs?: string; reason?: string } }>('/jobs/:id/events', {
    schema: { params: uuidParam, body: { type: 'object', required: ['type'], additionalProperties: false, properties: {
      type: { enum: ['SCHEDULE', 'DEPART', 'ARRIVE', 'DECLINE_QUOTE', 'PAUSE', 'RESUME', 'COMPLETE', 'CONFIRM', 'DISPUTE', 'CANCEL'] },
      startCode: { type: 'string', pattern: '^\\d{4}$' }, scheduledFor: { type: 'string', format: 'date-time' },
      clientTs: { type: 'string', format: 'date-time' }, reason: { type: 'string', maxLength: 500 },
    } } },
  }, async (req) => userEvent(db, req.params.id, req.user, req.body.type, req.body, config.takeRateBps));

  app.post<{ Params: { id: string }; Body: { items: QuoteItem[] } }>('/jobs/:id/quotes', {
    schema: { params: uuidParam, body: { type: 'object', required: ['items'], properties: { items: { type: 'array', minItems: 1, maxItems: 30, items: {
      type: 'object', required: ['kind', 'description', 'qty', 'unitPrice'], additionalProperties: false, properties: {
        kind: { enum: ['labour', 'material'] }, description: { type: 'string', minLength: 1, maxLength: 200 },
        qty: { type: 'integer', minimum: 1, maximum: 1000 }, unitPrice: { type: 'integer', minimum: 0 },
      } } } } } },
  }, async (req, reply) => reply.code(201).send(await sendQuote(db, req.params.id, req.user, req.body.items)));

  app.post<{ Params: { id: string; version: string } }>('/jobs/:id/quotes/:version/approve', async (req) => {
    const v = Number(req.params.version);
    if (!Number.isInteger(v) || v < 1) throw badRequest('invalid_version', 'Quote version must be a positive integer');
    return approveQuote(db, req.params.id, req.user, v);
  });

  app.post<{ Params: { id: string }; Body: { stars: number; tags?: string[]; comment?: string } }>('/jobs/:id/ratings', {
    schema: { params: uuidParam, body: { type: 'object', required: ['stars'], properties: {
      stars: { type: 'integer' }, tags: { type: 'array', items: { type: 'string' }, maxItems: 6 }, comment: { type: 'string', maxLength: 500 },
    } } },
  }, async (req, reply) => reply.code(201).send(await rateJob(db, req.params.id, req.user, req.body.stars, req.body.tags ?? [], req.body.comment)));

  app.get<{ Params: { id: string } }>('/jobs/:id/ratings', { schema: { params: uuidParam } }, async (req) => getRatings(db, req.params.id, req.user, app.deps.now()));

  app.get<{ Params: { id: string } }>('/jobs/:id/events', { schema: { params: uuidParam } }, async (req) => {
    await getJobFor(db, req.params.id, req.user); // access check
    const { rows } = await db.query('SELECT event, from_state AS "from", to_state AS "to", actor_role AS actor, at FROM job_events WHERE job_id = $1 ORDER BY id', [req.params.id]);
    return rows;
  });
}
