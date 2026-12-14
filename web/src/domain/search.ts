import type { Station } from '../data/types';

export function normaliseSearchText(value: string): string {
  return value.trim().toLocaleLowerCase().replace(/\s+/g, ' ');
}

export function matchesSearch(station: Station, rawQuery: string): boolean {
  const query = normaliseSearchText(rawQuery);
  if (!query) return true;
  return [station.name, station.brand ?? '', station.suburb ?? '', station.postcode ?? '']
    .map(normaliseSearchText)
    .some((field) => field.includes(query));
}

export function searchStations(stations: Station[], query: string): Station[] {
  return stations.filter((station) => matchesSearch(station, query));
}
