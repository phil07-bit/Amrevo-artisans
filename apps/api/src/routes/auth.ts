import type { FastifyInstance } from 'fastify';
import { requireUser } from '../lib/auth';
import { requestOtp, verifyOtp } from '../services/otp';

export async function authRoutes(app: FastifyInstance) {
  const { db, sms, config } = app.deps;

  app.post<{ Body: { phone: string } }>('/auth/otp/request', {
    schema: { body: { type: 'object', required: ['phone'], properties: { phone: { type: 'string', maxLength: 20 } } } },
  }, async (req) => {
    const { phone } = await requestOtp(db, sms, config.otpPepper, req.body.phone, app.deps.now());
    return { sent: true, phone };
  });

  app.post<{ Body: { phone: string; code: string } }>('/auth/otp/verify', {
    schema: { body: { type: 'object', required: ['phone', 'code'], properties: { phone: { type: 'string' }, code: { type: 'string' } } } },
  }, async (req) => {
    const u = await verifyOtp(db, config.otpPepper, req.body.phone, req.body.code, app.deps.now());
    const token = app.jwt.sign({ sub: u.id, artisan: u.is_artisan, ops: u.is_ops });
    return { token, user: { id: u.id, phone: u.phone, name: u.name, isArtisan: u.is_artisan } };
  });

  app.get('/me', { preHandler: requireUser }, async (req) => {
    const { rows } = await db.query('SELECT id, phone, name, is_artisan AS "isArtisan" FROM users WHERE id = $1', [req.user.sub]);
    return rows[0];
  });

  app.patch<{ Body: { name: string } }>('/me', {
    preHandler: requireUser,
    schema: { body: { type: 'object', required: ['name'], properties: { name: { type: 'string', minLength: 1, maxLength: 80 } } } },
  }, async (req) => {
    await db.query('UPDATE users SET name = $2 WHERE id = $1', [req.user.sub, req.body.name.trim()]);
    return { ok: true };
  });
}
