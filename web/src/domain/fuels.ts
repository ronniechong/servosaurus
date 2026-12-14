import type { Station } from '../data/types';

export const preferredFuelOrder = ['U91', 'E10', 'P95', 'P98', 'DL', 'PDL', 'LPG'];

export function fuelTypesFor(stations: Station[]): string[] {
  const present = new Set(
    stations.flatMap((station) => station.prices.map((price) => price.fuel_type)),
  );
  return [
    ...preferredFuelOrder.filter((fuel) => present.has(fuel)),
    ...[...present].filter((fuel) => !preferredFuelOrder.includes(fuel)).sort(),
  ];
}
