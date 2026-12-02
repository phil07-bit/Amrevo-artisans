/** Bayesian average: new artisans start near the platform mean instead of at a lucky 5.0. */
export function bayesianAverage(sumStars: number, count: number, priorMean = 4.5, priorWeight = 10): number {
  if (count < 0 || sumStars < 0) throw new RangeError('Negative rating totals');
  return (priorMean * priorWeight + sumStars) / (priorWeight + count);
}

export const REVEAL_AFTER_MS = 72 * 3_600_000;

/**
 * Blind ratings: neither side sees the other's rating until both have submitted
 * or 72 hours have passed since the job was completed.
 */
export function ratingsRevealed(p: { clientRated: boolean; artisanRated: boolean; completedAt: Date; now: Date }): boolean {
  if (p.clientRated && p.artisanRated) return true;
  return p.now.getTime() - p.completedAt.getTime() >= REVEAL_AFTER_MS;
}

export const CLIENT_TAGS = ['quality', 'on_time', 'clean', 'fair_price', 'explained'] as const;
export const ARTISAN_TAGS = ['accurate_description', 'on_time', 'paid_promptly', 'respectful'] as const;

export function validateRating(stars: number, tags: string[], allowed: readonly string[]): void {
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw new RangeError('Stars must be 1 to 5');
  for (const t of tags) if (!allowed.includes(t)) throw new RangeError(`Unknown tag ${t}`);
}
