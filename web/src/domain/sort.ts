import type { Station } from '../data/types';
import { distanceKm, type Coordinates } from './distance';
import { priceForFuel } from './filter';

export type SortMode = 'price' | 'distance';

function compareNullableNumbers(
  a: number | null | undefined,
  b: number | null | undefined,
): number {
  const aValue = a ?? Number.POSITIVE_INFINITY;
  const bValue = b ?? Number.POSITIVE_INFINITY;
  return aValue - bValue;
}

function compareNames(a: Station, b: Station): number {
  return a.name.localeCompare(b.name) || a.station_id.localeCompare(b.station_id);
}

export function sortStations(
  stations: Station[],
  fuelType: string,
  mode: SortMode,
  origin?: Coordinates | null,
): Station[] {
  return [...stations].sort((a, b) => {
    if (mode === 'distance' && origin) {
      const distanceCompare = distanceKm(origin, a) - distanceKm(origin, b);
      if (distanceCompare !== 0) return distanceCompare;
    }

    const priceCompare = compareNullableNumbers(
      priceForFuel(a, fuelType)?.price_cpl,
      priceForFuel(b, fuelType)?.price_cpl,
    );
    if (priceCompare !== 0) return priceCompare;

    if (mode === 'price' && origin) {
      const distanceCompare = distanceKm(origin, a) - distanceKm(origin, b);
      if (distanceCompare !== 0) return distanceCompare;
    }

    return compareNames(a, b);
  });
}
