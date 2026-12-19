import { useEffect, useState } from 'react';
import { loadStationShard } from '../data/trends';
import {
  decodePairs,
  shardIndexFor,
  type PricePoint,
} from '../domain/trends';

// Per-fuel daily series for one station, lazy-fetched from its sha256 shard.
// Null = not loaded yet or no history; {} = loaded, station absent from data.
export function useStationHistory(
  stationId: string | undefined,
  enabled: boolean,
): Record<string, PricePoint[]> | null {
  const [history, setHistory] = useState<Record<string, PricePoint[]> | null>(null);
  // Reset during render when the station changes so a stale series can't bleed
  // into the next detail view (setState-in-effect is lint-banned here).
  const [historyFor, setHistoryFor] = useState(stationId);
  if (stationId !== historyFor) {
    setHistoryFor(stationId);
    setHistory(null);
  }

  useEffect(() => {
    if (!stationId || !enabled) return;
    let stale = false;
    (async () => {
      const index = await shardIndexFor(stationId);
      const shard = await loadStationShard(index);
      const fuels = shard.s[stationId];
      if (stale) return;
      setHistory(
        fuels
          ? Object.fromEntries(
              Object.entries(fuels).map(([fuel, pairs]) => [fuel, decodePairs(shard.e, pairs)]),
            )
          : {},
      );
    })().catch(() => {
      if (!stale) setHistory({});
    });
    return () => {
      stale = true;
    };
  }, [stationId, enabled]);

  return enabled ? history : null;
}
