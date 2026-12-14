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
    <div className="flex flex-nowrap gap-x-3 overflow-x-auto whitespace-nowrap text-[10px] text-slate-700">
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
