import { config } from '../config';
import type { Coordinates } from '../domain/distance';

export interface ActiveLocation extends Coordinates {
  label: string;
}

export const defaultLocation: ActiveLocation = { ...config.defaultCenter, label: 'Melbourne' };

// Timezone gives a rough region without a geolocation prompt; only zones that resolve to an
// in-scope city are mapped, everything else keeps the Melbourne default. Australia/Canberra
// is a legacy alias for Australia/Sydney still emitted by some systems; zones that
// canonicalize it report Sydney instead, which is the ACT fallback anyway.
const sydneyAnchor: ActiveLocation = { lat: -33.8688, lon: 151.2093, label: 'Sydney' };
export const timezoneAnchors: Record<string, ActiveLocation> = {
  'Australia/Canberra': { lat: -35.2809, lon: 149.13, label: 'Canberra' },
  'Australia/Melbourne': defaultLocation,
  'Australia/Sydney': sydneyAnchor,
  'Australia/Broken_Hill': sydneyAnchor,
  'Australia/Lord_Howe': sydneyAnchor,
};

export function detectedAnchor(): ActiveLocation | null {
  return timezoneAnchors[Intl.DateTimeFormat().resolvedOptions().timeZone] ?? null;
}

export function sameLocationQuery(query: string, locationQuery: string | null): boolean {
  return Boolean(
    locationQuery && query.trim().toLocaleLowerCase() === locationQuery.trim().toLocaleLowerCase(),
  );
}
