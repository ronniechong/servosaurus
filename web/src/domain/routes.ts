import type { Station } from '../data/types';

export interface OverlayRoute {
  listOpen: boolean;
  infoOpen: boolean;
  trendsOpen: boolean;
  stationKey: string | null;
  known: boolean;
}

const BASE: OverlayRoute = {
  listOpen: false,
  infoOpen: false,
  trendsOpen: false,
  stationKey: null,
  known: true,
};
const UNKNOWN: OverlayRoute = { ...BASE, known: false };

function decode(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

export function parseOverlayPath(pathname: string): OverlayRoute {
  const segments = pathname.split('/').filter(Boolean);
  if (segments.length === 0) return BASE;
  const [head, param] = segments;
  if (head === 'list' && segments.length <= 2) {
    const stationKey = param === undefined ? null : decode(param);
    return stationKey === null && param !== undefined
      ? UNKNOWN
      : { ...BASE, listOpen: true, stationKey };
  }
  if (head === 'station' && segments.length === 2) {
    const stationKey = decode(param);
    return stationKey === null ? UNKNOWN : { ...BASE, stationKey };
  }
  if (head === 'info' && segments.length === 1) {
    return { ...BASE, infoOpen: true };
  }
  if (head === 'trends' && segments.length === 1) {
    return { ...BASE, trendsOpen: true };
  }
  return UNKNOWN;
}

export function stationPath(stationKey: string): string {
  return `/station/${encodeURIComponent(stationKey)}`;
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export interface StationSlugIndex {
  /** URL-safe slug for a station id, or null when the id is unknown. */
  slugOf(stationId: string): string | null;
  /** Resolve a URL station key (slug or raw station id) back to the station. */
  byKey(key: string): Station | undefined;
}

// Slugs come from name+suburb so URLs stay readable (source ids like VIC's
// base64 hashes are not); collisions get a deterministic "-N" suffix ordered
// by station_id. Names that already end with the suburb skip the suffix
// ("Shell Reddy Express Coffs Harbour" stays "…-coffs-harbour").
export function buildStationSlugs(stations: Station[]): StationSlugIndex {
  const groups = new Map<string, Station[]>();
  for (const station of stations) {
    const nameSlug = slugify(station.name);
    const areaSlug = slugify(station.suburb ?? station.state);
    const base = !nameSlug
      ? station.station_id
      : areaSlug && nameSlug.endsWith(areaSlug)
        ? nameSlug
        : slugify(`${nameSlug}-${areaSlug}`);
    const group = groups.get(base) ?? [];
    group.push(station);
    groups.set(base, group);
  }
  const idToSlug = new Map<string, string>();
  const keyToStation = new Map<string, Station>();
  for (const [base, group] of groups) {
    group.sort((a, b) => a.station_id.localeCompare(b.station_id));
    group.forEach((station, index) => {
      const slug = base ? (index === 0 ? base : `${base}-${index + 1}`) : station.station_id;
      idToSlug.set(station.station_id, slug);
      keyToStation.set(slug, station);
      keyToStation.set(station.station_id, station);
    });
  }
  return {
    slugOf: (stationId) => idToSlug.get(stationId) ?? null,
    byKey: (key) => keyToStation.get(key),
  };
}
