import type { StateCode } from '../data/types';

// Trends aggregates emitted by pipeline/sql/trends/ (docs/pipeline-contract.md §9),
// served from the data branch under data/trends/.

export interface DailyRow {
  d: string;
  s: StateCode;
  f: string;
  m: number;
  p10: number;
  p90: number;
  n: number;
}

export interface WeeklyRow {
  w: string;
  b: string;
  f: string;
  m: number;
  n: number;
}

export interface TrendsMeta {
  generated_at: string;
  epoch: string;
  through: string;
  fuels: string[];
  states: StateCode[];
  stations: number;
  shards: number;
}

// Packed per-station series: [day offset from epoch, price_cpl * 10] pairs.
export type SeriesPairs = [number, number][];
export interface StationShard {
  e: string;
  s: Record<string, Record<string, SeriesPairs>>;
}

export const TRENDS_SHARDS = 128;

export interface PricePoint {
  date: Date;
  cpl: number;
}

// The pipeline shards on sha256(station_id)'s first byte mod 128 — identical here.
export async function shardIndexFor(stationId: string): Promise<number> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(stationId));
  return new Uint8Array(digest)[0] % TRENDS_SHARDS;
}

export function shardFile(index: number): string {
  return `shard-${String(index).padStart(3, '0')}.json`;
}

export function decodePairs(epoch: string, pairs: SeriesPairs): PricePoint[] {
  const base = Date.parse(`${epoch}T00:00:00Z`);
  return pairs.map(([offset, c10]) => ({ date: new Date(base + offset * 86_400_000), cpl: c10 / 10 }));
}

export interface DailyPoint {
  date: Date;
  m: number;
  p10: number;
  p90: number;
}

export interface DailySeries {
  state: StateCode;
  points: DailyPoint[];
}

export type TrendRange = '30d' | '90d' | '1y' | 'all';

const RANGE_DAYS: Record<Exclude<TrendRange, 'all'>, number> = {
  '30d': 30,
  '90d': 90,
  '1y': 365,
};

function withinRange(date: Date, through: Date, range: TrendRange): boolean {
  if (range === 'all') return true;
  return date.getTime() >= through.getTime() - RANGE_DAYS[range] * 86_400_000;
}

// Rows for one (state, fuel) → dated points. Missing days stay missing — a gap
// marker row is inserted so chart lines break instead of interpolating across
// days we never observed.
export function seriesFor(
  rows: DailyRow[],
  fuel: string,
  states: StateCode[],
  range: TrendRange,
): DailySeries[] {
  const matching = rows.filter((row) => row.f === fuel && states.includes(row.s));
  const through = matching.reduce<Date | null>(
    (latest, row) => {
      const date = new Date(`${row.d}T00:00:00Z`);
      return latest === null || date > latest ? date : latest;
    },
    null,
  );
  if (!through) return [];
  return states
    .map((state) => {
      const days = matching
        .filter((row) => row.s === state)
        .map((row) => ({ date: new Date(`${row.d}T00:00:00Z`), row }))
        .filter(({ date }) => withinRange(date, through, range))
        .sort((a, b) => a.date.getTime() - b.date.getTime());
      const points: DailyPoint[] = [];
      let prev: Date | null = null;
      for (const { date, row } of days) {
        if (prev && date.getTime() - prev.getTime() > 86_400_000) {
          const missing = new Date(prev.getTime() + 86_400_000);
          points.push({ date: missing, m: Number.NaN, p10: Number.NaN, p90: Number.NaN });
        }
        points.push({ date, m: row.m, p10: row.p10, p90: row.p90 });
        prev = date;
      }
      return { state, points };
    })
    .filter((series) => series.points.length > 0);
}

// Split a station's packed series into day-contiguous runs — a gap in snapshots
// becomes a gap in the sparkline rather than a fake straight segment.
export function contiguousRuns(points: PricePoint[]): PricePoint[][] {
  const runs: PricePoint[][] = [];
  for (const point of points) {
    const run = runs[runs.length - 1];
    const last = run?.[run.length - 1];
    if (run && last && point.date.getTime() - last.date.getTime() <= 86_400_000) {
      run.push(point);
    } else {
      runs.push([point]);
    }
  }
  return runs;
}
