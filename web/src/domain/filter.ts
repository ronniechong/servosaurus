import type { Price, StateCode, Station } from '../data/types';
import { distanceKm, type Coordinates } from './distance';
import { matchesSearch, normaliseSearchText } from './search';

export interface FilterCriteria {
  fuelType: string;
  brands?: string[];
  states?: StateCode[];
  query?: string;
  hideFlagged?: boolean;
  origin?: Coordinates | null;
  radiusKm?: number | null;
  favouriteIds?: ReadonlySet<string>;
}

export function priceForFuel(station: Station, fuelType: string): Price | undefined {
  return station.prices.find((price) => price.fuel_type === fuelType);
}

export function isUnavailable(price: Price | undefined): boolean {
  return price?.extras?.is_available === false || price?.price_cpl == null;
}

export function isFlagged(price: Price | undefined): boolean {
  return Boolean(price && price.flags.length > 0);
}

export function filterStations(stations: Station[], criteria: FilterCriteria): Station[] {
  const brands = new Set(criteria.brands ?? []);
  const states = new Set(criteria.states ?? ['NSW', 'ACT', 'VIC']);

  return stations.filter((station) => {
    if (!states.has(station.state)) return false;
    if (brands.size > 0 && (!station.brand || !brands.has(station.brand))) return false;

    const price = priceForFuel(station, criteria.fuelType);
    if (!price) return false;
    if (criteria.hideFlagged && isFlagged(price)) return false;
    if (!matchesSearch(station, criteria.query ?? '')) return false;

    if (criteria.origin && criteria.radiusKm != null) {
      if (distanceKm(criteria.origin, station) <= criteria.radiusKm) return true;
      if (criteria.favouriteIds?.has(station.station_id)) return true;
      return normaliseSearchText(station.name) === normaliseSearchText(criteria.query ?? '');
    }
    return true;
  });
}
