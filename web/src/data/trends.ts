import type { DailyRow, StationShard, TrendsMeta, WeeklyRow } from '../domain/trends';
import { shardFile } from '../domain/trends';
import { fetchJson } from './load';

const trendsBase = `${import.meta.env.BASE_URL}data/trends`;

export async function loadTrendsMeta(): Promise<TrendsMeta> {
  return fetchJson<TrendsMeta>(`${trendsBase}/meta.json`);
}

export async function loadTrendsDaily(): Promise<DailyRow[]> {
  return fetchJson<DailyRow[]>(`${trendsBase}/state-fuel-daily.json`);
}

export async function loadTrendsWeekly(): Promise<WeeklyRow[]> {
  return fetchJson<WeeklyRow[]>(`${trendsBase}/brand-fuel-weekly.json`);
}

export async function loadStationShard(index: number): Promise<StationShard> {
  return fetchJson<StationShard>(`${trendsBase}/stations/${shardFile(index)}`);
}
