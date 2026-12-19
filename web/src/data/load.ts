import type { LatestFile, MetaFile, StateCode, Station, StationGeoJson } from './types';

export async function fetchJson<T>(path: string): Promise<T> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Could not load ${path}: ${response.status}`);
  return (await response.json()) as T;
}

export interface SiteData {
  meta: MetaFile;
  stationsGeoJson: StationGeoJson;
  latest: LatestFile[];
  stations: Station[];
}

const dataBase = `${import.meta.env.BASE_URL}data`;

export async function loadMeta(): Promise<MetaFile> {
  return fetchJson<MetaFile>(`${dataBase}/meta.json`);
}

export async function loadStationsGeoJson(): Promise<StationGeoJson> {
  return fetchJson<StationGeoJson>(`${dataBase}/stations.geojson`);
}

export async function loadLatest(
  states: StateCode[] = ['NSW', 'ACT', 'VIC'],
): Promise<LatestFile[]> {
  return Promise.all(
    states.map((state) =>
      fetchJson<LatestFile>(`${dataBase}/latest/${state.toLowerCase()}.json`),
    ),
  );
}

export async function loadSiteData(): Promise<SiteData> {
  const meta = await loadMeta();
  const [stationsGeoJson, latest] = await Promise.all([loadStationsGeoJson(), loadLatest()]);
  const geometryById = new Map(
    stationsGeoJson.features.map(
      (feature) => [feature.properties.id, feature.geometry.coordinates] as const,
    ),
  );
  const stations = latest.flatMap((file) =>
    file.stations.map((station) => {
      const coordinates = geometryById.get(station.station_id);
      return {
        ...station,
        state: file.state,
        lon: station.lon ?? coordinates?.[0],
        lat: station.lat ?? coordinates?.[1],
      };
    }),
  );
  return { meta, stationsGeoJson, latest, stations };
}
