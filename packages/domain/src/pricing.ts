import { applyBps, assertPesewas, type Pesewas } from './money';
import type { TierRules } from './catalog';

export interface QuoteItem { kind: 'labour' | 'material'; description: string; qty: number; unitPrice: Pesewas }

export interface QuoteSummary {
  labour: Pesewas;
  materials: Pesewas;
  total: Pesewas;
  withinBand: boolean;
  warnings: string[];
}

export function summariseQuote(items: QuoteItem[], tier: Pick<TierRules, 'bandMin' | 'bandMax'>): QuoteSummary {
  if (items.length === 0) throw new RangeError('A quote needs at least one item');
  let labour = 0, materials = 0;
  for (const it of items) {
    if (!Number.isInteger(it.qty) || it.qty <= 0) throw new RangeError(`Quantity must be a positive integer: ${it.description}`);
    assertPesewas(it.unitPrice, `unit price of ${it.description}`);
    if (!it.description.trim()) throw new RangeError('Every item needs a description');
    const line = it.qty * it.unitPrice;
    if (it.kind === 'labour') labour += line; else materials += line;
  }
  if (labour === 0) throw new RangeError('A quote must include labour');
  const warnings: string[] = [];
  const aboveMax = tier.bandMax !== null && labour > tier.bandMax;
  const belowMin = labour < tier.bandMin;
  if (aboveMax) warnings.push('Labour is above the band for this tier. The client sees a warning and must approve explicitly.');
  if (belowMin) warnings.push('Labour is below the band. Check nothing is missing.');
  return { labour, materials, total: labour + materials, withinBand: !aboveMax && !belowMin, warnings };
}

export type PaymentMethod = 'momo' | 'card' | 'cash';

export interface Settlement {
  /** Already paid at booking. */
  calloutPaid: Pesewas;
  /** Due at completion = labour + materials − call-out credit. */
  balanceDue: Pesewas;
  clientTotal: Pesewas;
  platformFee: Pesewas;
  artisanEarnings: Pesewas;
  /** For cash jobs the artisan holds the money, so the fee becomes a debt on their wallet. */
  artisanDebt: Pesewas;
}

/**
 * Settle a job where the client approved a quote.
 * Rules: the call-out fee is credited against labour; commission applies to labour only,
 * never to materials (materials pass through at cost, backed by receipts).
 */
export function settleApprovedJob(p: { callout: Pesewas; labour: Pesewas; materials: Pesewas; takeRateBps: number; method: PaymentMethod }): Settlement {
  const { callout, labour, materials, takeRateBps, method } = p;
  [callout, labour, materials].forEach((v) => assertPesewas(v));
  // If labour is somehow below the call-out, the call-out still stands as the labour price.
  const effectiveLabour = Math.max(labour, callout);
  const clientTotal = effectiveLabour + materials;
  const platformFee = applyBps(effectiveLabour, takeRateBps);
  return {
    calloutPaid: callout,
    balanceDue: clientTotal - callout,
    clientTotal,
    platformFee,
    artisanEarnings: clientTotal - platformFee,
    artisanDebt: method === 'cash' ? platformFee : 0,
  };
}

/** Client declined the quote: the artisan keeps the whole call-out, no commission. */
export function settleCalloutOnly(callout: Pesewas): Settlement {
  assertPesewas(callout);
  return { calloutPaid: callout, balanceDue: 0, clientTotal: callout, platformFee: 0, artisanEarnings: callout, artisanDebt: 0 };
}
