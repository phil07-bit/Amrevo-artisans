/**
 * Money is always an integer number of pesewas (1 GHS = 100 pesewas).
 * Floats never touch stored amounts; percentages are basis points (1% = 100 bps).
 */
export type Pesewas = number;

export function assertPesewas(value: number, label = 'amount'): Pesewas {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative integer number of pesewas, got ${value}`);
  }
  return value;
}

/** Convert a cedi amount typed by a human (e.g. 12.5) to pesewas. */
export function ghs(cedis: number): Pesewas {
  return assertPesewas(Math.round(cedis * 100), 'cedis');
}

/** Apply basis points with round-half-up, which is what customers expect on receipts. */
export function applyBps(amount: Pesewas, bps: number): Pesewas {
  assertPesewas(amount);
  if (!Number.isInteger(bps) || bps < 0 || bps > 10_000) throw new RangeError(`bps out of range: ${bps}`);
  return Math.floor((amount * bps + 5_000) / 10_000);
}

export function formatGhs(amount: Pesewas): string {
  const sign = amount < 0 ? '−' : '';
  const abs = Math.abs(amount);
  return `${sign}GHS ${Math.floor(abs / 100).toLocaleString('en-GH')}.${String(abs % 100).padStart(2, '0')}`;
}
