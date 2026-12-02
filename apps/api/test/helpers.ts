import { expect } from "vitest";
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app';
import type { Config } from '../src/config';
import { createPool, type Db } from '../src/db';
import { ConsoleSms } from '../src/lib/sms';
import { migrate } from '../src/migrate';

export const TEST_DB = process.env.TEST_DATABASE_URL ?? 'postgres://amrevo:amrevo@localhost:5432/amrevo_test';

export interface Harness {
  app: FastifyInstance; db: Db; sms: ConsoleSms; clock: { now: Date };
  login(phone: string): Promise<{ token: string; id: string }>;
  call<T = any>(method: 'GET' | 'POST' | 'PATCH', url: string, token?: string, body?: unknown): Promise<{ status: number; body: T }>;
  close(): Promise<void>;
}

export async function harness(): Promise<Harness> {
  const db = createPool(TEST_DB);
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate(db, undefined, () => {});
  const sms = new ConsoleSms(true);
  const clock = { now: new Date('2026-12-02T09:00:00Z') };
  const config: Config = { databaseUrl: TEST_DB, jwtSecret: 'test-secret-test-secret-test-secret', otpPepper: 'pepper', port: 0, takeRateBps: 1300, paymentsProvider: 'fake', nodeEnv: 'test' };
  const app = await buildApp({ db, sms, config, now: () => clock.now });

  const call: Harness['call'] = async (method, url, token, body) => {
    const res = await app.inject({ method, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(body !== undefined ? { payload: body as object } : {}) });
    return { status: res.statusCode, body: (res.body ? res.json() : undefined) as any };
  };
  const login = async (phone: string) => {
    const req = await call('POST', '/auth/otp/request', undefined, { phone });
    expect(req.status).toBe(200);
    const e164 = req.body.phone as string;
    const code = /(\d{6})/.exec(sms.last.get(e164)!)![1];
    const r = await call('POST', '/auth/otp/verify', undefined, { phone, code });
    expect(r.status).toBe(200);
    return { token: r.body.token as string, id: r.body.user.id as string };
  };
  return { app, db, sms, clock, call, login, close: async () => { await app.close(); await db.end(); } };
}
