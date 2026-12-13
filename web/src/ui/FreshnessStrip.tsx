import type { MetaFile, SourceCode, StateCode } from '../data/types';

const stateSource: Record<StateCode, SourceCode> = {
  NSW: 'fuelcheck',
  ACT: 'fuelcheck',
  VIC: 'servosaver',
};

function localTime(iso: string): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    day: 'numeric',
    month: 'short',
  }).format(new Date(iso));
}

export function FreshnessStrip({ meta }: { meta: MetaFile }) {
  return (
    <div className="flex flex-nowrap gap-x-4 overflow-x-auto whitespace-nowrap border-t border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700 lg:flex-wrap lg:gap-y-1 lg:py-2">
      {(['NSW', 'ACT', 'VIC'] as StateCode[]).map((state) => {
        const source = meta.sources[stateSource[state]];
        const failed = source.status !== 'ok';
        return (
          <span key={state} title={`${state} last successful update: ${source.last_success_at}`}>
            {state} {failed ? 'last update failed — showing prices as at' : 'prices as at'}{' '}
            {localTime(source.last_success_at)}
            {state === 'VIC' ? ' (prices ≥24 h old)' : ''}
          </span>
        );
      })}
    </div>
  );
}
