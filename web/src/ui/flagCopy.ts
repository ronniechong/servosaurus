import type { PriceFlag } from '../data/types';

export const flagCopy: Record<PriceFlag, { label: string; tooltip: string }> = {
  stale: { label: '⚠ stale', tooltip: 'Not updated for over 30 days' },
  in_doubt: { label: '? check', tooltip: "More than 40% from this run's median for this fuel" },
  outlier: { label: '! unusual', tooltip: 'Outside 80–400 c/L' },
  placeholder: { label: '? placeholder', tooltip: 'Exactly 400.0 — often a placeholder' },
};
