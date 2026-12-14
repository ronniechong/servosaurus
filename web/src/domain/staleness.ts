import type { Price } from '../data/types';
import type { PriceColour } from './colour';

export const FRESHNESS_FRESH_HOURS = 24;
export const FRESHNESS_AGING_HOURS = 48;

// Buckets are relative to the pipeline cadence (NSW ~2x/day, VIC ~1x/day):
// under a day is a normal refresh, past two days means a source has likely
// stopped reporting that price.
export function freshnessColour(price: Price | undefined, nowMs: number): PriceColour {
  if (!price || price.price_cpl == null || price.extras?.is_available === false) {
    return 'grey';
  }
  if (price.flags.includes('stale')) return 'red';
  if (price.flags.includes('placeholder')) return 'grey';

  const updatedAt = price.price_updated_at ? Date.parse(price.price_updated_at) : NaN;
  if (Number.isNaN(updatedAt)) return 'amber';

  const ageHours = Math.max(0, (nowMs - updatedAt) / 3_600_000);
  if (ageHours < FRESHNESS_FRESH_HOURS) return 'green';
  if (ageHours < FRESHNESS_AGING_HOURS) return 'amber';
  return 'red';
}
