export interface OverlayRoute {
  listOpen: boolean;
  infoOpen: boolean;
  stationId: string | null;
  known: boolean;
}

const BASE: OverlayRoute = { listOpen: false, infoOpen: false, stationId: null, known: true };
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
    const stationId = param === undefined ? null : decode(param);
    return stationId === null && param !== undefined
      ? UNKNOWN
      : { listOpen: true, infoOpen: false, stationId, known: true };
  }
  if (head === 'station' && segments.length === 2) {
    const stationId = decode(param);
    return stationId === null ? UNKNOWN : { listOpen: false, infoOpen: false, stationId, known: true };
  }
  if (head === 'info' && segments.length === 1) {
    return { listOpen: false, infoOpen: true, stationId: null, known: true };
  }
  return UNKNOWN;
}

export function stationPath(stationId: string): string {
  return `/station/${encodeURIComponent(stationId)}`;
}
