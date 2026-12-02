import type { FastifyReply, FastifyRequest } from 'fastify';
import { forbidden } from './errors';

export interface AuthUser { sub: string; artisan: boolean; ops: boolean }

declare module '@fastify/jwt' {
  interface FastifyJWT { payload: AuthUser; user: AuthUser }
}

export async function requireUser(req: FastifyRequest, reply: FastifyReply) {
  try { await req.jwtVerify(); } catch { return reply.code(401).send({ error: 'unauthorised', message: 'Sign in again' }); }
}
export const assertArtisan = (u: AuthUser) => { if (!u.artisan) throw forbidden('Artisan account required'); };
export const assertOps = (u: AuthUser) => { if (!u.ops) throw forbidden('Ops access required'); };
