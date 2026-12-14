import type { PriceFlag } from '../data/types';
import { flagCopy } from './flagCopy';

export function FlagBadges({ flags }: { flags: PriceFlag[] }) {
  if (flags.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-1">
      {flags.map((flag) => (
        <span
          key={flag}
          title={flagCopy[flag].tooltip}
          className="rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-900"
        >
          {flagCopy[flag].label}
        </span>
      ))}
    </span>
  );
}
