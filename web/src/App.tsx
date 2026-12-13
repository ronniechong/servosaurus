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
import { Filters } from './ui/Filters';
import { Footer } from './ui/Footer';
import { FreshnessStrip } from './ui/FreshnessStrip';
import { StationDetail } from './ui/StationDetail';
import { StationList } from './ui/StationList';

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
  const [sheetExpanded, setSheetExpanded] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const searchVersionRef = useRef(0);
  const touchStartYRef = useRef<number | null>(null);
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
          if (localityMatch) {
            setActiveLocation({
              lat: localityMatch.lat,
              lon: localityMatch.lon,
              label: `${localityMatch.locality} ${localityMatch.postcode}`,
            });
            setLocationQuery(trimmed);
            setSortMode('distance');
            setLocationError(null);
            return;
          }

          if (searchStations(stations, trimmed).length > 0) return;
          const result = await geocoder.geocode(trimmed, controller.signal);
          if (version !== searchVersionRef.current) return;
          if (result) {
            setActiveLocation({ lat: result.lat, lon: result.lon, label: result.label });
            setLocationQuery(trimmed);
            setSortMode('distance');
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
  }, [query, stations, geocoder, selectedStates]);

  const effectiveQuery = sameLocationQuery(query, locationQuery) ? '' : query;
  const effectiveLocation = activeLocation ?? defaultLocation;
  const filteredStations = useMemo(
    () =>
      filterStations(stations, {
        fuelType: activeFuelType,
        brands: selectedBrands,
        states: selectedStates,
        query: effectiveQuery,
        hideFlagged,
        origin: effectiveLocation,
        radiusKm,
      }),
    [
      stations,
      activeFuelType,
      selectedBrands,
      selectedStates,
      effectiveQuery,
      hideFlagged,
      effectiveLocation,
      radiusKm,
    ],
  );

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
    onSelect: (station: Station) => setSelectedStationId(station.station_id),
    onToggleFavourite: toggleFavourite,
  };

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-slate-100 text-slate-900">
      <div className="absolute inset-x-0 top-0 z-40 shadow-lg lg:static lg:shadow-none">
        <header className="border-b border-slate-200 bg-white px-3 py-1.5 lg:py-2">
          <h1 className="text-lg font-black tracking-tight text-emerald-800 lg:text-xl">
            Servosaurus
          </h1>
        </header>
        <Filters
          query={query}
          onQueryChange={handleQueryChange}
          onUseLocation={useMyLocation}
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
          sortMode={sortMode}
          onSortModeChange={setSortMode}
          hideFlagged={hideFlagged}
          onHideFlaggedChange={setHideFlagged}
        />
        {locationError ? (
          <p className="bg-red-50 px-3 py-1 text-xs text-red-700">{locationError}</p>
        ) : null}
        {mixesBorderSources ? (
          <p className="bg-blue-50 px-3 py-1 text-xs text-blue-800">
            NSW/ACT and VIC sources update at different times.
          </p>
        ) : null}
      </div>

      <main className="relative flex min-h-0 flex-1">
        <aside className="hidden min-h-0 w-[420px] shrink-0 flex-col border-r border-slate-200 bg-slate-50 lg:flex">
          <StationList {...listProps} />
        </aside>

        <section className="relative min-w-0 flex-1">
          <FuelMap
            stations={filteredStations}
            fuelType={activeFuelType}
            center={center}
            zoom={activeLocation ? 12 : config.defaultZoom}
            userLocation={activeLocation}
            onSelect={setSelectedStationId}
          />
          {selectedStation ? (
            <StationDetail station={selectedStation} onClose={() => setSelectedStationId(null)} />
          ) : null}
        </section>

        <section
          className="absolute inset-x-0 bottom-0 z-30 flex max-h-[72dvh] flex-col rounded-t-2xl border-t border-slate-200 bg-slate-50 shadow-2xl lg:hidden"
          onTouchStart={(event) => {
            touchStartYRef.current = event.touches[0].clientY;
          }}
          onTouchEnd={(event) => {
            const start = touchStartYRef.current;
            if (start == null) return;
            const delta = start - event.changedTouches[0].clientY;
            if (delta > 45) setSheetExpanded(true);
            if (delta < -45) setSheetExpanded(false);
            touchStartYRef.current = null;
          }}
        >
          <button
            type="button"
            className="mx-auto my-2 h-1.5 w-12 rounded-full bg-slate-300"
            aria-label={sheetExpanded ? 'Collapse station list' : 'Expand station list'}
            onClick={() => setSheetExpanded((expanded) => !expanded)}
          />
          <div className={sheetExpanded ? 'flex min-h-0 flex-1 flex-col' : 'flex flex-col'}>
            <StationList {...listProps} collapsed={!sheetExpanded} />
          </div>
          <FreshnessStrip meta={siteData.meta} />
          {sheetExpanded ? <Footer /> : null}
        </section>
      </main>

      <div className="hidden lg:block">
        <FreshnessStrip meta={siteData.meta} />
        <Footer />
      </div>
    </div>
  );
}
