import { Info, List, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { config } from './config';
import { loadSiteData, type SiteData } from './data/load';
import type { StateCode, Station } from './data/types';
import type { Coordinates } from './domain/distance';
import { filterStations } from './domain/filter';
import { searchStations } from './domain/search';
import { sortStations, type SortMode } from './domain/sort';
import { createGeocoder } from './geo/geocoder';
import { findLocality, findPostcode, loadPostcodeRows } from './geo/postcodes';
import { FuelMap } from './map/FuelMap';
import { Button } from './ui/button';
import { Filters } from './ui/Filters';
import { Footer } from './ui/Footer';
import { FreshnessStrip } from './ui/FreshnessStrip';
import { StationDetail } from './ui/StationDetail';
import { StationList } from './ui/StationList';
import { cn } from './ui/utils';

interface ActiveLocation extends Coordinates {
  label: string;
}

const preferredFuelOrder = ['U91', 'E10', 'P95', 'P98', 'DL', 'PDL', 'LPG'];
const defaultLocation: ActiveLocation = { ...config.defaultCenter, label: 'Melbourne' };

function readStringStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage can be unavailable in hardened browsing modes.
  }
}

function removeStorage(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Storage can be unavailable in hardened browsing modes.
  }
}

function readJsonStorage<T>(key: string): T | null {
  try {
    const value = readStringStorage(key);
    return value ? (JSON.parse(value) as T) : null;
  } catch {
    return null;
  }
}

function fuelTypesFor(stations: Station[]): string[] {
  const present = new Set(
    stations.flatMap((station) => station.prices.map((price) => price.fuel_type)),
  );
  return [
    ...preferredFuelOrder.filter((fuel) => present.has(fuel)),
    ...[...present].filter((fuel) => !preferredFuelOrder.includes(fuel)).sort(),
  ];
}

function sameLocationQuery(query: string, locationQuery: string | null): boolean {
  return Boolean(
    locationQuery && query.trim().toLocaleLowerCase() === locationQuery.trim().toLocaleLowerCase(),
  );
}

export default function App() {
  const [siteData, setSiteData] = useState<SiteData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [locationQuery, setLocationQuery] = useState<string | null>(null);
  const [activeLocation, setActiveLocation] = useState<ActiveLocation | null>(() =>
    readJsonStorage<ActiveLocation>('servosaurus.location'),
  );
  const [fuelType, setFuelType] = useState(
    () => readStringStorage('servosaurus.fuel') ?? config.defaultFuelType,
  );
  const [selectedBrands, setSelectedBrands] = useState<string[]>([]);
  const [selectedStates, setSelectedStates] = useState<StateCode[]>(['NSW', 'ACT', 'VIC']);
  const [radiusKm, setRadiusKm] = useState(5);
  const [sortMode, setSortMode] = useState<SortMode>('price');
  const [hideFlagged, setHideFlagged] = useState(false);
  const [favourites, setFavourites] = useState<Set<string>>(
    () => new Set(readJsonStorage<string[]>('servosaurus.favourites') ?? []),
  );
  const [selectedStationId, setSelectedStationId] = useState<string | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const searchVersionRef = useRef(0);
  const infoButtonRef = useRef<HTMLButtonElement | null>(null);
  const attributionDialogRef = useRef<HTMLDivElement | null>(null);
  const geocoder = useMemo(() => createGeocoder(), []);

  useEffect(() => {
    loadSiteData()
      .then(setSiteData)
      .catch((error: unknown) =>
        setLoadError(error instanceof Error ? error.message : 'Could not load data'),
      );
  }, []);

  const stations = useMemo(() => siteData?.stations ?? [], [siteData]);
  const fuelTypes = useMemo(() => fuelTypesFor(stations), [stations]);
  const activeFuelType = fuelTypes.includes(fuelType) ? fuelType : config.defaultFuelType;

  useEffect(() => {
    writeStorage('servosaurus.fuel', activeFuelType);
  }, [activeFuelType]);

  useEffect(() => {
    if (activeLocation) writeStorage('servosaurus.location', JSON.stringify(activeLocation));
    else removeStorage('servosaurus.location');
  }, [activeLocation]);

  useEffect(() => {
    writeStorage('servosaurus.favourites', JSON.stringify([...favourites]));
  }, [favourites]);

  useEffect(() => {
    if (!infoOpen) return;
    const dialog = attributionDialogRef.current;
    const infoButton = infoButtonRef.current;
    const focusableElements = () =>
      dialog
        ? [
            ...dialog.querySelectorAll<HTMLElement>('button, [href], input, select, textarea'),
          ].filter((element) => !element.hasAttribute('disabled'))
        : [];
    focusableElements()[0]?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setInfoOpen(false);
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = focusableElements();
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      infoButton?.focus();
    };
  }, [infoOpen]);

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
            if (!locationAlreadyActive) setSortMode('distance');
            setLocationError(null);
            return;
          }

          if (searchStations(stations, trimmed).length > 0) return;
          const result = await geocoder.geocode(trimmed, controller.signal);
          if (version !== searchVersionRef.current) return;
          if (result) {
            setActiveLocation({ lat: result.lat, lon: result.lon, label: result.label });
            setLocationQuery(trimmed);
            if (!locationAlreadyActive) setSortMode('distance');
            setLocationError(null);
          }
        } catch (error) {
          if (!controller.signal.aborted && version === searchVersionRef.current) {
            setLocationError(error instanceof Error ? error.message : 'Location search failed');
          }
        }
      })();
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, stations, geocoder, selectedStates, locationQuery]);

  const effectiveQuery = sameLocationQuery(query, locationQuery) ? '' : query;
  const stationSearchActive = effectiveQuery.trim().length > 0;
  const effectiveLocation = activeLocation ?? defaultLocation;
  const filteredStations = useMemo(() => {
    const criteria = {
      fuelType: activeFuelType,
      brands: selectedBrands,
      states: selectedStates,
      query: effectiveQuery,
      hideFlagged,
    };
    const nearby = filterStations(stations, {
      ...criteria,
      origin: effectiveLocation,
      radiusKm,
    });
    if (!stationSearchActive || nearby.length > 0) return nearby;
    return filterStations(stations, { ...criteria, origin: null, radiusKm: null });
  }, [
    stations,
    activeFuelType,
    selectedBrands,
    selectedStates,
    effectiveQuery,
    stationSearchActive,
    hideFlagged,
    effectiveLocation,
    radiusKm,
  ]);

  const sortedStations = useMemo(
    () => sortStations(filteredStations, activeFuelType, sortMode, effectiveLocation),
    [filteredStations, activeFuelType, sortMode, effectiveLocation],
  );

  const brands = useMemo(
    () =>
      [...new Set(stations.flatMap((station) => (station.brand ? [station.brand] : [])))].sort(
        (a, b) => a.localeCompare(b),
      ),
    [stations],
  );

  const center = effectiveLocation;
  const selectedStation =
    stations.find((station) => station.station_id === selectedStationId) ?? null;
  const mixesBorderSources =
    filteredStations.some((station) => station.state === 'VIC') &&
    filteredStations.some((station) => station.state === 'NSW' || station.state === 'ACT');

  function handleQueryChange(value: string) {
    setQuery(value);
    searchVersionRef.current += 1;
    if (
      locationQuery &&
      value.trim().toLocaleLowerCase() !== locationQuery.trim().toLocaleLowerCase()
    ) {
      setLocationQuery(null);
      setActiveLocation(null);
      setSortMode('price');
    }
  }

  function clearLocation() {
    setActiveLocation(null);
    setLocationQuery(null);
    setQuery('');
    setSortMode('price');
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
        setSortMode('distance');
      },
      () => setLocationError('Could not get your location'),
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }

  function toggleFavourite(stationId: string) {
    setFavourites((current) => {
      const next = new Set(current);
      if (next.has(stationId)) next.delete(stationId);
      else next.add(stationId);
      return next;
    });
  }

  function toggleBrand(brand: string) {
    setSelectedBrands((current) =>
      current.includes(brand)
        ? current.filter((candidate) => candidate !== brand)
        : [...current, brand],
    );
  }

  function toggleState(state: StateCode) {
    setSelectedStates((current) =>
      current.includes(state)
        ? current.filter((candidate) => candidate !== state)
        : [...current, state],
    );
  }

  if (loadError) {
    return (
      <main className="flex h-dvh items-center justify-center bg-slate-50 p-6 text-center">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Servosaurus could not load its data</h1>
          <p className="mt-2 text-sm text-slate-600">{loadError}</p>
          <p className="mt-2 text-sm text-slate-600">
            Run scripts/pull-data.sh, then start the dev server again.
          </p>
        </div>
      </main>
    );
  }

  if (!siteData) {
    return (
      <main className="flex h-dvh items-center justify-center bg-slate-50">
        <p className="text-sm font-medium text-slate-600">Loading fuel prices…</p>
      </main>
    );
  }

  const listProps = {
    stations: sortedStations,
    totalCount: sortedStations.length,
    fuelType: activeFuelType,
    origin: effectiveLocation,
    favourites,
    selectedId: selectedStationId,
    sortMode,
    onSortModeChange: setSortMode,
    onSelect: (station: Station) => setSelectedStationId(station.station_id),
    onToggleFavourite: toggleFavourite,
  };

  return (
    <div className="relative h-dvh overflow-hidden bg-slate-100 text-slate-900">
      <FuelMap
        stations={filteredStations}
        fuelType={activeFuelType}
        center={center}
        zoom={activeLocation ? 12 : config.defaultZoom}
        userLocation={activeLocation}
        onSelect={setSelectedStationId}
      />

      <div
        className={cn(
          'absolute inset-x-0 top-0 z-40 lg:inset-x-auto lg:left-4 lg:top-4 lg:w-[390px]',
          listOpen && 'lg:left-[440px]',
        )}
      >
        <div className="border-b border-slate-200 bg-white/95 shadow-xl backdrop-blur lg:rounded-xl lg:border">
          <div className="flex h-11 items-center gap-2 px-2">
            <img src="/logo.svg" alt="" className="h-7 w-7 rounded-lg" />
            <h1 className="min-w-0 flex-1 truncate text-lg font-black tracking-tight text-emerald-800">
              Servosaurus
            </h1>
            <Button
              variant="outline"
              size="icon"
              onClick={() => setListOpen((open) => !open)}
              title="Toggle station list"
              aria-label="Toggle station list"
              aria-expanded={listOpen}
            >
              <List className="h-4 w-4" />
            </Button>
            <Button
              ref={infoButtonRef}
              variant="outline"
              size="icon"
              onClick={() => setInfoOpen(true)}
              title="Data attribution and licences"
              aria-label="Open data attribution and licences"
            >
              <Info className="h-4 w-4" />
            </Button>
          </div>
          <Filters
            query={query}
            onQueryChange={handleQueryChange}
            onUseLocation={useMyLocation}
            onClearLocation={clearLocation}
            locationLabel={activeLocation?.label ?? null}
            fuelType={activeFuelType}
            fuelTypes={fuelTypes.length ? fuelTypes : [config.defaultFuelType]}
            onFuelTypeChange={setFuelType}
            brands={brands}
            selectedBrands={selectedBrands}
            onToggleBrand={toggleBrand}
            states={selectedStates}
            onToggleState={toggleState}
            radiusKm={radiusKm}
            onRadiusChange={setRadiusKm}
            hideFlagged={hideFlagged}
            onHideFlaggedChange={setHideFlagged}
          />
          {locationError ? <p className="px-3 pb-2 text-xs text-red-700">{locationError}</p> : null}
          {mixesBorderSources ? (
            <p className="px-3 pb-2 text-xs text-blue-800">
              NSW/ACT and VIC sources update at different times.
            </p>
          ) : null}
        </div>
      </div>

      {listOpen ? (
        <>
          <aside className="absolute bottom-4 left-4 top-4 z-30 hidden w-[400px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-50 shadow-2xl lg:flex">
            <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2">
              <h2 className="text-sm font-bold text-slate-900">Stations</h2>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setListOpen(false)}
                aria-label="Close station list"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            <StationList {...listProps} />
          </aside>

          <section className="absolute inset-x-0 bottom-0 z-30 flex h-[72dvh] flex-col rounded-t-2xl border-t border-slate-200 bg-slate-50 shadow-2xl lg:hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2">
              <h2 className="text-sm font-bold text-slate-900">Stations</h2>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setListOpen(false)}
                aria-label="Close station list"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            <StationList {...listProps} />
          </section>
        </>
      ) : null}

      <div
        className={cn(
          'absolute left-3 z-20 max-w-[calc(100vw-7rem)] rounded-full border border-slate-200 bg-white/95 px-3 py-1.5 shadow-lg backdrop-blur',
          listOpen ? 'bottom-[73dvh] lg:bottom-3 lg:left-[424px]' : 'bottom-3',
        )}
      >
        <FreshnessStrip meta={siteData.meta} />
      </div>

      {selectedStation ? (
        <StationDetail station={selectedStation} onClose={() => setSelectedStationId(null)} />
      ) : null}

      {infoOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="presentation"
          onClick={() => setInfoOpen(false)}
        >
          <div
            ref={attributionDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="attribution-title"
            className="max-h-[85dvh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-4 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 id="attribution-title" className="text-lg font-bold text-slate-950">
                Data attribution and licences
              </h2>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setInfoOpen(false)}
                aria-label="Close attribution"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            <Footer />
          </div>
        </div>
      ) : null}
    </div>
  );
}
