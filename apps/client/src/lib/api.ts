import type { JobState, QuoteItem, Tier } from '@amrevo/domain';
import { demoCall } from '../demo/server';
import { API_URL, DEMO } from './config';

export class ApiError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) { super(message); }
  get offline() { return this.status === 0; }
}

let token: string | null = null;
let onUnauthorized: (() => void) | null = null;
export const setToken = (t: string | null) => { token = t; };
export const setOnUnauthorized = (fn: () => void) => { onUnauthorized = fn; };

/**
 * Small fetch wrapper: JSON in and out, bearer token, a timeout so a dead 2G connection fails
 * fast instead of hanging, and the API's { error, message } turned into an ApiError whose
 * message is safe to show the user.
 */
export async function api<T>(method: 'GET' | 'POST' | 'PATCH', path: string, body?: unknown, timeoutMs = 15000): Promise<T> {
  if (DEMO) {
    const r = await demoCall(method, path, body, token);
    if (r.status >= 400) {
      if (r.status === 401 && token) onUnauthorized?.();
      const e = r.json as { error: string; message: string };
      throw new ApiError(r.status, e.error, e.message);
    }
    return r.json as T;
  }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(API_URL + path, {
      method,
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: ctl.signal,
    });
  } catch {
    throw new ApiError(0, 'offline', ctl.signal.aborted ? 'The connection is slow. Check your data and try again.' : 'No connection. Check your data and try again.');
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  const json = text ? safeJson(text) : undefined;
  if (!res.ok) {
    if (res.status === 401 && token) onUnauthorized?.();
    const e = (json ?? {}) as { error?: string; message?: string };
    throw new ApiError(res.status, e.error ?? 'error', e.message ?? 'Something went wrong. Try again.');
  }
  return json as T;
}
const safeJson = (t: string) => { try { return JSON.parse(t); } catch { return undefined; } };

// ---- Response shapes (mirror apps/api) ----

export interface CatalogTier { serviceId: number; tier: Tier; calloutFee: number; bandMin: number; bandMax: number | null }
export interface Category { id: string; name: string; tiers: CatalogTier[] }
export interface Catalog { currency: 'GHS'; categories: Category[] }

export interface ArtisanCard {
  id: string; name: string; level: string; rating: number; ratingCount: number; jobsDone: number;
  location: { lat: number; lng: number } | null;
}
export interface Job {
  id: string; state: JobState; serviceId: number; calloutFee: number; description: string;
  scheduledFor: string | null; paymentMethod: 'momo' | 'card' | 'cash';
  location: { lat: number; lng: number }; addressText: string | null; ghanaPostGps: string | null; landmark: string | null;
  startCode?: string; createdAt: string;
  latestQuote: { version: number; labour: number; materials: number; within_band: boolean; status: string; items: QuoteItem[] } | null;
  service: { categoryId: string; category: string; tier: Tier; bandMin: number; bandMax: number | null };
  artisan: ArtisanCard | null;
}
export interface JobSummary { id: string; state: JobState; createdAt: string; addressText: string; category: string; tier: Tier; calloutFee: number; artisanName: string | null }

export interface NewJob {
  serviceId: number; lat: number; lng: number; addressText: string; ghanaPostGps?: string; landmark?: string;
  description: string; scheduledFor?: string; paymentMethod: 'momo' | 'card' | 'cash';
}

export const Api = {
  requestOtp: (phone: string) => api<{ sent: true; phone: string }>('POST', '/auth/otp/request', { phone }),
  verifyOtp: (phone: string, code: string) => api<{ token: string; user: { id: string; phone: string; name: string | null } }>('POST', '/auth/otp/verify', { phone, code }),
  setName: (name: string) => api<{ ok: true }>('PATCH', '/me', { name }),
  catalog: () => api<Catalog>('GET', '/catalog'),
  createJob: (j: NewJob) => api<{ id: string; startCode: string; calloutFee: number }>('POST', '/jobs', j),
  /** Development stub; in M2 this becomes a MoMo/card charge confirmed by webhook. */
  payCallout: (id: string) => api<{ state: JobState; offeredTo: string | null }>('POST', `/jobs/${id}/callout/pay`),
  job: (id: string) => api<Job>('GET', `/jobs/${id}`),
  jobs: () => api<JobSummary[]>('GET', '/jobs'),
  event: (id: string, type: 'SCHEDULE' | 'DECLINE_QUOTE' | 'CONFIRM' | 'DISPUTE' | 'CANCEL', extra: { scheduledFor?: string; reason?: string } = {}) =>
    api<{ from: JobState; state: JobState }>('POST', `/jobs/${id}/events`, { type, clientTs: new Date().toISOString(), ...extra }),
  approveQuote: (id: string, version: number) => api<{ state: JobState }>('POST', `/jobs/${id}/quotes/${version}/approve`),
  ratings: (id: string) => api<Array<{ direction: 'client_to_artisan' | 'artisan_to_client'; stars: number; tags: string[]; comment: string | null }>>('GET', `/jobs/${id}/ratings`),
  rate: (id: string, stars: number, tags: string[], comment?: string) => api<{ state: JobState }>('POST', `/jobs/${id}/ratings`, { stars, tags, ...(comment ? { comment } : {}) }),
};
