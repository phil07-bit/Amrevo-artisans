import { bayesianAverage } from './ratings';

export interface CandidateFeatures {
  artisanId: string;
  etaMin: number;
  ratingSum: number;
  ratingCount: number;
  completionRate30d: number; // 0..1
  acceptanceRate30d: number; // 0..1
  idleMinutesToday: number;
  hasWorkedForClient: boolean;
}

export interface MatchWeights {
  eta: number; rating: number; completion: number; acceptance: number; fairness: number; repeat: number;
  /** ETA at or beyond this scores zero. */
  maxEtaMin: number;
  /** Idle time at or beyond this earns the full fairness boost. */
  fairnessCapMin: number;
}

/** Starting hypothesis. Tune from logged offers after a few hundred jobs, not before. */
export const DEFAULT_WEIGHTS: MatchWeights = {
  eta: 0.35, rating: 0.25, completion: 0.15, acceptance: 0.10, fairness: 0.10, repeat: 0.05,
  maxEtaMin: 45, fairnessCapMin: 240,
};

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

export function scoreCandidate(c: CandidateFeatures, w: MatchWeights = DEFAULT_WEIGHTS) {
  const parts = {
    eta: w.eta * (1 - clamp01(c.etaMin / w.maxEtaMin)),
    rating: w.rating * clamp01((bayesianAverage(c.ratingSum, c.ratingCount) - 1) / 4),
    completion: w.completion * clamp01(c.completionRate30d),
    acceptance: w.acceptance * clamp01(c.acceptanceRate30d),
    fairness: w.fairness * clamp01(c.idleMinutesToday / w.fairnessCapMin),
    repeat: w.repeat * (c.hasWorkedForClient ? 1 : 0),
  };
  const score = Object.values(parts).reduce((a, b) => a + b, 0);
  return { artisanId: c.artisanId, score: Math.round(score * 10_000) / 10_000, parts };
}

export type Scored = ReturnType<typeof scoreCandidate>;

/** Rank candidates, best first. Ties break on ETA, then id, so ranking is deterministic. */
export function rankCandidates(cs: CandidateFeatures[], w: MatchWeights = DEFAULT_WEIGHTS): Scored[] {
  const eta = new Map(cs.map((c) => [c.artisanId, c.etaMin]));
  return cs.map((c) => scoreCandidate(c, w)).sort((a, b) =>
    b.score - a.score || (eta.get(a.artisanId)! - eta.get(b.artisanId)!) || a.artisanId.localeCompare(b.artisanId));
}

export const OFFER_TTL_MS = 30_000;
export const RADIUS_STEPS_KM = [5, 8, 12] as const;
export const MAX_MATCH_MS = 5 * 60_000;

/** Pick the next artisan to offer, skipping anyone already offered for this job. */
export function nextOffer(ranked: Scored[], alreadyOffered: ReadonlySet<string>): Scored | null {
  return ranked.find((r) => !alreadyOffered.has(r.artisanId)) ?? null;
}
