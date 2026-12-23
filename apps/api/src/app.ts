import fastifyCors from '@fastify/cors';
import fastifyJwt from '@fastify/jwt';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Config } from './config';
import type { Db } from './db';
import { HttpError } from './lib/errors';
import { createGeoProvider, type GeoProvider } from './lib/geo';
import type { SmsSender } from './lib/sms';
import { artisanRoutes } from './routes/artisan';
import { authRoutes } from './routes/auth';
import { catalogRoutes } from './routes/catalog';
import { geoRoutes } from './routes/geo';
import { jobRoutes } from './routes/jobs';
import { opsRoutes } from './routes/ops';

export interface Deps { db: Db; sms: SmsSender; config: Config; now?: () => Date; geo?: GeoProvider }

declare module 'fastify' {
  interface FastifyInstance { deps: Required<Deps> }
}

export async function buildApp(deps: Deps): Promise<FastifyInstance> {
  const app = Fastify({ logger: deps.config.nodeEnv !== 'test' && { level: 'info', redact: ['req.headers.authorization'] } });
  app.decorate('deps', { now: () => new Date(), ...deps, geo: deps.geo ?? createGeoProvider(deps.config) } as Required<Deps>);
  if (deps.config.corsOrigins?.length) await app.register(fastifyCors, { origin: deps.config.corsOrigins });
  await app.register(fastifyJwt, { secret: deps.config.jwtSecret, sign: { expiresIn: '30d' } });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof HttpError) return reply.code(err.status).send({ error: err.code, message: err.message });
    const e = err as { validation?: unknown; statusCode?: number; message: string };
    if (e.validation) return reply.code(400).send({ error: 'invalid_request', message: e.message });
    app.log.error(err);
    return reply.code(500).send({ error: 'internal', message: 'Something went wrong on our side. Try again.' });
  });

  app.get('/health', async () => {
    await deps.db.query('SELECT 1');
    return { ok: true };
  });
  await app.register(authRoutes);
  await app.register(catalogRoutes);
  await app.register(geoRoutes);
  await app.register(jobRoutes);
  await app.register(artisanRoutes);
  await app.register(opsRoutes);
  return app;
}
