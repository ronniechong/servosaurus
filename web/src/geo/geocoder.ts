import { config } from '../config';
import type { Coordinates } from '../domain/distance';

export interface GeocodeResult extends Coordinates {
  label: string;
  postcode?: string;
  suburb?: string;
}

export interface Geocoder {
  geocode(query: string, signal?: AbortSignal): Promise<GeocodeResult | null>;
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    name?: string;
    street?: string;
    housenumber?: string;
    postcode?: string;
    city?: string;
    district?: string;
    state?: string;
    countrycode?: string;
  };
}

function photonLabel(properties: PhotonFeature['properties']): string {
  return [
    [properties?.housenumber, properties?.street].filter(Boolean).join(' '),
    properties?.city ?? properties?.district,
    properties?.state,
    properties?.postcode,
  ]
    .filter(Boolean)
    .join(', ');
}

export class PhotonGeocoder implements Geocoder {
  constructor(private readonly endpoint = config.photonEndpoint) {}

  async geocode(query: string, signal?: AbortSignal): Promise<GeocodeResult | null> {
    if (query.trim().length < 3) return null;
    const url = new URL(this.endpoint);
    url.searchParams.set('q', query);
    url.searchParams.set('limit', '1');
    url.searchParams.set('bbox', '140.5,-39.5,154.5,-28.0');
    const response = await fetch(url, { signal });
    if (!response.ok) return null;
    const body = (await response.json()) as { features?: PhotonFeature[] };
    const feature = body.features?.[0];
    const coordinates = feature?.geometry?.coordinates;
    if (!coordinates || feature?.properties?.countrycode !== 'AU') return null;
    return {
      lon: coordinates[0],
      lat: coordinates[1],
      label: photonLabel(feature?.properties) || query,
      postcode: feature?.properties?.postcode,
      suburb: feature?.properties?.city ?? feature?.properties?.district,
    };
  }
}

export class GeoapifyGeocoder implements Geocoder {
  constructor(
    private readonly endpoint = config.geoapifyEndpoint,
    private readonly apiKey = config.geoapifyApiKey,
  ) {}

  async geocode(query: string, signal?: AbortSignal): Promise<GeocodeResult | null> {
    if (!this.apiKey || query.trim().length < 3) return null;
    const url = new URL(this.endpoint);
    url.searchParams.set('text', query);
    url.searchParams.set('filter', 'countrycode:au');
    url.searchParams.set('limit', '1');
    url.searchParams.set('apiKey', this.apiKey);
    const response = await fetch(url, { signal });
    if (!response.ok) return null;
    const body = (await response.json()) as {
      features?: Array<{
        properties?: {
          lat?: number;
          lon?: number;
          formatted?: string;
          postcode?: string;
          suburb?: string;
        };
      }>;
    };
    const properties = body.features?.[0]?.properties;
    if (properties?.lat == null || properties.lon == null) return null;
    return {
      lat: properties.lat,
      lon: properties.lon,
      label: properties.formatted ?? query,
      postcode: properties.postcode,
      suburb: properties.suburb,
    };
  }
}

export function createGeocoder(): Geocoder {
  if (config.geocoderProvider === 'geoapify') return new GeoapifyGeocoder();
  return new PhotonGeocoder();
}
