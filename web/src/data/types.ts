export type StateCode = 'NSW' | 'ACT' | 'VIC';
export type SourceCode = 'fuelcheck' | 'servosaver';
export type PriceFlag = 'stale' | 'in_doubt' | 'outlier' | 'placeholder';

export interface OpeningHoursDay {
  from?: string;
  to?: string;
  state?: string;
}

export interface StationExtras {
  phone?: string;
  opening_hours?: Record<string, OpeningHoursDay> | null;
  brand_type?: string;
}

export interface Price {
  fuel_type: string;
  price_cpl: number | null;
  price_updated_at: string | null;
  outlier: boolean;
  flags: PriceFlag[];
  extras?: {
    is_available?: boolean;
  };
}

export interface Station {
  station_id: string;
  name: string;
  brand: string | null;
  address: string;
  suburb: string | null;
  postcode: string | null;
  state: StateCode;
  lat: number;
  lon: number;
  extras?: StationExtras;
  prices: Price[];
}

export interface LatestFile {
  state: StateCode;
  source: SourceCode;
  fetched_at: string;
  stations: Station[];
}

export interface SourceMeta {
  last_attempt_at: string;
  last_success_at: string;
  status: string;
  station_count: number;
  price_rows: number;
  flag_counts: Record<PriceFlag, number>;
}

export interface MetaFile {
  generated_at: string;
  sources: Record<SourceCode, SourceMeta>;
}

export interface StationGeoJson {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    geometry: { type: 'Point'; coordinates: [number, number] };
    properties: {
      id: string;
      name: string;
      brand: string | null;
      state: StateCode;
      suburb: string | null;
      postcode: string | null;
    };
  }>;
}
