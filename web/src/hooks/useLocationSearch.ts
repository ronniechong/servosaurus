import { useEffect, useMemo, useRef, useState } from 'react';
import type { StateCode, Station } from '../data/types';
import type { Coordinates } from '../domain/distance';
import { searchStations } from '../domain/search';
import type { SortMode } from '../domain/sort';
import { createGeocoder } from '../geo/geocoder';
import { findLocality, findPostcode, loadPostcodeRows } from '../geo/postcodes';
import { jsonCodec, usePersistedState } from './usePersistedState';
import { trackEvent } from '../lib/analytics';
import { sameLocationQuery, type ActiveLocation } from '../lib/location';

interface UseLocationSearchOptions {
  stations: Station[];
  selectedStates: StateCode[];
  onSortChange: (mode: SortMode) => void;
}

interface LocationSearch {
  query: string;
  onQueryChange: (value: string) => void;
  activeLocation: ActiveLocation | null;
  locationLabel: string | null;
  effectiveQuery: string;
  locationError: string | null;
  clearLocation: () => void;
  useMyLocation: () => void;
  searchMapArea: (center: Coordinates) => void;
}

export function useLocationSearch({
  stations,
  selectedStates,
  onSortChange,
}: UseLocationSearchOptions): LocationSearch {
  const [query, setQuery] = useState('');
  const [locationQuery, setLocationQuery] = useState<string | null>(null);
  const [activeLocation, setActiveLocation] = usePersistedState<ActiveLocation | null>(
    'servosaurus.location',
    null,
    jsonCodec<ActiveLocation>(),
  );
  const [locationError, setLocationError] = useState<string | null>(null);
  const searchVersionRef = useRef(0);
  const geocoder = useMemo(() => createGeocoder(), []);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 3 || !stations.length) return;
    const version = (searchVersionRef.current += 1);
    const controller = new AbortController();

    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const postcodeRows = await loadPostcodeRows();
          if (version !== searchVersionRef.current) return;
          const allowedPostcodeRows = postcodeRows.filter((row) =>
            selectedStates.includes(row.state),
          );

          const postcodeMatch = /^\d{4}$/.test(trimmed)
            ? findPostcode(allowedPostcodeRows, trimmed)
            : null;
          const localityMatch = postcodeMatch ?? findLocality(allowedPostcodeRows, trimmed);
          const locationAlreadyActive = sameLocationQuery(trimmed, locationQuery);
          if (localityMatch) {
            setActiveLocation({
              lat: localityMatch.lat,
              lon: localityMatch.lon,
              label: `${localityMatch.locality} ${localityMatch.postcode}`,
            });
            setLocationQuery(trimmed);
            if (!locationAlreadyActive) onSortChange('distance');
            setLocationError(null);
            trackEvent(
              'cta-location-search',
              'Location search',
              `type=locality&query=${encodeURIComponent(trimmed)}`,
            );
            return;
          }

          if (searchStations(stations, trimmed).length > 0) {
            trackEvent(
              'cta-location-search',
              'Location search',
              `type=station&query=${encodeURIComponent(trimmed)}`,
            );
            return;
          }
          const result = await geocoder.geocode(trimmed, controller.signal);
          if (version !== searchVersionRef.current) return;
          if (result) {
            setActiveLocation({ lat: result.lat, lon: result.lon, label: result.label });
            setLocationQuery(trimmed);
            if (!locationAlreadyActive) onSortChange('distance');
            setLocationError(null);
            trackEvent(
              'cta-location-search',
              'Location search',
              `type=geocode&query=${encodeURIComponent(trimmed)}`,
            );
          } else {
            trackEvent(
              'cta-location-search',
              'Location search',
              `type=none&query=${encodeURIComponent(trimmed)}`,
            );
          }
        } catch (error) {
          if (!controller.signal.aborted && version === searchVersionRef.current) {
            setLocationError(error instanceof Error ? error.message : 'Location search failed');
            trackEvent(
              'cta-location-error',
              'Location search failed',
              `type=geocode&query=${encodeURIComponent(trimmed)}`,
            );
          }
        }
      })();
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, stations, geocoder, selectedStates, locationQuery, setActiveLocation, onSortChange]);

  function handleQueryChange(value: string) {
    setQuery(value);
    searchVersionRef.current += 1;
    if (
      locationQuery &&
      value.trim().toLocaleLowerCase() !== locationQuery.trim().toLocaleLowerCase()
    ) {
      setLocationQuery(null);
      setActiveLocation(null);
      onSortChange('price');
    }
  }

  function clearLocation() {
    setActiveLocation(null);
    setLocationQuery(null);
    setQuery('');
    onSortChange('price');
  }

  function searchMapArea(center: Coordinates) {
    setActiveLocation({ lat: center.lat, lon: center.lon, label: 'this map area' });
    setLocationQuery(null);
    onSortChange('distance');
  }

  function useMyLocation() {
    setLocationError(null);
    if (!navigator.geolocation) {
      setLocationError('Geolocation is not available in this browser');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setActiveLocation({
          lat: position.coords.latitude,
          lon: position.coords.longitude,
          label: 'your location',
        });
        setLocationQuery(null);
        setQuery('');
        onSortChange('distance');
        trackEvent('cta-location-search', 'Location search', 'type=gps');
      },
      () => {
        setLocationError('Could not get your location');
        trackEvent('cta-location-error', 'Location search failed', 'type=gps');
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }

  return {
    query,
    onQueryChange: handleQueryChange,
    activeLocation,
    locationLabel: activeLocation?.label ?? null,
    effectiveQuery: sameLocationQuery(query, locationQuery) ? '' : query,
    locationError,
    clearLocation,
    useMyLocation,
    searchMapArea,
  };
}
