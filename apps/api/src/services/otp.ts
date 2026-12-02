import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import { normaliseGhPhone } from '@amrevo/domain';
import type { Db } from '../db';
import { badRequest, tooMany } from '../lib/errors';
import type { SmsSender } from '../lib/sms';

const TTL_MS = 5 * 60_000;
const MAX_REQUESTS_PER_15_MIN = 3;
const MAX_ATTEMPTS = 5;

const hash = (pepper: string, phone: string, code: string) =>
  createHash('sha256').update(`${pepper}:${phone}:${code}`).digest('hex');

export async function requestOtp(db: Db, sms: SmsSender, pepper: string, rawPhone: string, now = new Date()) {
  let phone: string;
  try { phone = normaliseGhPhone(rawPhone); } catch (e) { throw badRequest('invalid_phone', (e as Error).message); }
  const { rows } = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM otp_codes WHERE phone = $1 AND created_at > $2::timestamptz - interval '15 minutes'`, [phone, now]);
  if (rows[0]!.n >= MAX_REQUESTS_PER_15_MIN) throw tooMany('Too many codes requested. Try again in 15 minutes.');
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  await db.query('INSERT INTO otp_codes (phone, code_hash, expires_at, created_at) VALUES ($1, $2, $3, $4)',
    [phone, hash(pepper, phone, code), new Date(now.getTime() + TTL_MS), now]);
  await sms.send(phone, `Your Amrevo code is ${code}. It expires in 5 minutes. Never share it.`);
  return { phone };
}

export async function verifyOtp(db: Db, pepper: string, rawPhone: string, code: string, now = new Date()) {
  let phone: string;
  try { phone = normaliseGhPhone(rawPhone); } catch (e) { throw badRequest('invalid_phone', (e as Error).message); }
  const { rows } = await db.query<{ id: number; code_hash: string; attempts: number; expires_at: Date }>(
    `SELECT id, code_hash, attempts, expires_at FROM otp_codes WHERE phone = $1 AND used_at IS NULL ORDER BY id DESC LIMIT 1`, [phone]);
  const row = rows[0];
  if (!row || row.expires_at < now) throw badRequest('code_expired', 'That code has expired. Request a new one.');
  if (row.attempts >= MAX_ATTEMPTS) throw tooMany('Too many wrong attempts. Request a new code.');
  const ok = /^\d{6}$/.test(code) && timingSafeEqual(Buffer.from(row.code_hash), Buffer.from(hash(pepper, phone, code)));
  if (!ok) {
    await db.query('UPDATE otp_codes SET attempts = attempts + 1 WHERE id = $1', [row.id]);
    throw badRequest('wrong_code', 'That code is not right. Check the SMS and try again.');
  }
  await db.query('UPDATE otp_codes SET used_at = $2 WHERE id = $1', [row.id, now]);
  const user = await db.query<{ id: string; phone: string; name: string | null; is_artisan: boolean; is_ops: boolean }>(
    `INSERT INTO users (phone) VALUES ($1) ON CONFLICT (phone) DO UPDATE SET phone = EXCLUDED.phone
     RETURNING id, phone, name, is_artisan, is_ops`, [phone]);
  return user.rows[0]!;
}
