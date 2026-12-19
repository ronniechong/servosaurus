import { useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { config } from './config';
import { ControlPanel } from './components/ControlPanel';
import { FreshnessStrip } from './components/FreshnessStrip';
import { InfoModal } from './components/InfoModal';
import { MobileToolbar } from './components/MobileToolbar';
import { StationDetail } from './components/StationDetail';
import { StationListOverlay } from './components/StationListOverlay';
import { TrendsView } from './components/TrendsView';
import { cn } from './lib/utils';
import type { StateCode, Station } from './data/types';
import { distanceKm, type Coordinates } from './domain/distance';
import { filterStations } from './domain/filter';
import { fuelTypesFor } from './domain/fuels';
import { buildStationSlugs, parseOverlayPath, stationPath } from './domain/routes';
import { sortStations, type SortMode } from './domain/sort';
import { useLocationSearch } from './hooks/useLocationSearch';
import { useMediaQuery } from './hooks/useMediaQuery';
import {
  stringSetCodec,
  usePersistedState,
  usePersistedValue,
} from './hooks/usePersistedState';
import { useSiteData } from './hooks/useSiteData';
import { trackEvent } from './lib/analytics';
import { trendsEnabled as loadTrendsFlag } from './lib/flags';
import { defaultLocation, detectedAnchor } from './lib/location';
import { readStringStorage } from './lib/storage';
import { FuelMap } from './map/FuelMap';

export default function App() {
  const { siteData, loadError } = useSiteData();
  const [fuelType, setFuelType] = useState(
    () => readStringStorage('servosaurus.fuel') ?? config.defaultFuelType,
  );
  const [selectedBrands, setSelectedBrands] = useState<string[]>([]);
  const [selectedStates, setSelectedStates] = useState<StateCode[]>(['NSW', 'ACT', 'VIC']);
  const [radiusKm, setRadiusKm] = useState(5);
  const [sortMode, setSortMode] = useState<SortMode>('price');
  const [hideFlagged, setHideFlagged] = useState(false);
  const [favourites, setFavourites] = usePersistedState(
    'servosaurus.favourites',
    new Set<string>(),
    stringSetCodec,
  );
  const [mapCenter, setMapCenter] = useState<Coordinates | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const infoButtonRef = useRef<HTMLButtonElement | null>(null);
  const trendsButtonRef = useRef<HTMLButtonElement | null>(null);
  const isDesktop = useMediaQuery('(min-width: 1024px)');

  // null while the Flagsmith flag resolves — the route stays put until we know
  // whether to open the view or bounce the deep link home.
  const [trendsFlag, setTrendsFlag] = useState<boolean | null>(null);
  useEffect(() => {
    loadTrendsFlag().then(setTrendsFlag);
  }, []);
  const trendsOn = trendsFlag === true;

  // Overlay states live in the hash route so they are deep-linkable and the
  // browser back/forward buttons move between them:
  //   /            map only
  //   /list        station list
  //   /list/:id    list + selected station (desktop; mobile redirects to /station/:id)
  //   /station/:id station detail
  //   /info        attribution modal
  //   /trends      price trends (feature-flagged)
  const location = useLocation();
  const navigate = useNavigate();
  const { listOpen, infoOpen, trendsOpen, stationKey, known: routeKnown } =
    parseOverlayPath(location.pathname);

  const stations = useMemo(() => siteData?.stations ?? [], [siteData]);
  const {
    query,
    onQueryChange,
    activeLocation,
    locationLabel,
    effectiveQuery,
    locationError,
    clearLocation,
    useMyLocation,
    searchMapArea,
  } = useLocationSearch({ stations, selectedStates, onSortChange: setSortMode });

  const fuelTypes = useMemo(() => fuelTypesFor(stations), [stations]);
  const activeFuelType = fuelTypes.includes(fuelType) ? fuelType : config.defaultFuelType;
  usePersistedValue('servosaurus.fuel', activeFuelType);

  const detectedLocation = useMemo(() => detectedAnchor(), []);
  const effectiveLocation = activeLocation ?? detectedLocation ?? defaultLocation;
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
      favouriteIds: favourites,
    });
    return nearby;
  }, [
    stations,
    activeFuelType,
    selectedBrands,
    selectedStates,
    effectiveQuery,
    hideFlagged,
    effectiveLocation,
    radiusKm,
    favourites,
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
  const viewDrifted =
    mapCenter !== null &&
    distanceKm(mapCenter, effectiveLocation) > Math.max(0.5, radiusKm * 0.2);
  const slugIndex = useMemo(() => buildStationSlugs(stations), [stations]);
  const selectedStation = (stationKey ? slugIndex.byKey(stationKey) : undefined) ?? null;
  const mixesBorderSources =
    filteredStations.some((station) => station.state === 'VIC') &&
    filteredStations.some((station) => station.state === 'NSW' || station.state === 'ACT');

  // `nav` marks history entries pushed from inside the app, so a close action
  // can go back (restoring the exact prior route) only when there is one.
  const cameFromApp = (location.state as { nav?: boolean } | null)?.nav === true;

  function go(path: string, replace = false) {
    navigate(path, { replace, state: { nav: replace ? cameFromApp : true } });
  }

  function closeTo(path: string) {
    if (cameFromApp) navigate(-1);
    // Deep links have no in-app entry to return to — replacing keeps a
    // just-closed overlay out of the back stack.
    else navigate(path, { replace: true });
  }

  function stationPathFor(station: Station) {
    return stationPath(slugIndex.slugOf(station.station_id) ?? station.station_id);
  }

  function toggleList() {
    if (listOpen) go(selectedStation ? stationPathFor(selectedStation) : '/');
    else go('/list');
  }

  function selectStation(stationId: string, source: 'map' | 'list') {
    trackEvent(
      'cta-station-select',
      'Station selected',
      `station=${encodeURIComponent(stationId)}&source=${source}`,
    );
    const key = slugIndex.slugOf(stationId) ?? stationId;
    const path =
      isDesktop && listOpen ? `/list/${encodeURIComponent(key)}` : stationPath(key);
    // Switching stations replaces rather than stacks, so closing the card does
    // not walk back through every previously viewed station.
    go(path, selectedStation !== null);
  }

  function toggleFavourite(stationId: string, source: 'list' | 'detail') {
    const on = !favourites.has(stationId);
    setFavourites((current) => {
      const next = new Set(current);
      if (next.has(stationId)) next.delete(stationId);
      else next.add(stationId);
      return next;
    });
    trackEvent(
      'cta-favourite',
      'Favourite toggled',
      `station=${encodeURIComponent(stationId)}&on=${on}&source=${source}`,
    );
  }

  function toggleBrand(brand: string) {
    const on = !selectedBrands.includes(brand);
    setSelectedBrands((current) =>
      current.includes(brand)
        ? current.filter((candidate) => candidate !== brand)
        : [...current, brand],
    );
    trackEvent('cta-brand', 'Brand toggled', `brand=${encodeURIComponent(brand)}&on=${on}`);
  }

  function openTrends() {
    trackEvent('cta-trends', 'Trends opened');
    go('/trends');
  }

  function toggleState(state: StateCode) {
    setSelectedStates((current) =>
      current.includes(state)
        ? current.filter((candidate) => candidate !== state)
        : [...current, state],
    );
  }

  // The detail card and list sheet share the bottom edge on mobile, so a
  // list+station URL is only meaningful on desktop.
  if (!isDesktop && listOpen && stationKey) {
    return <Navigate to={stationPath(stationKey)} replace />;
  }
  if (!routeKnown || (trendsOpen && trendsFlag === false)) {
    return <Navigate to="/" replace />;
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

  return (
    <div className="relative h-dvh overflow-hidden bg-slate-100 text-slate-900">
      <FuelMap
        stations={filteredStations}
        fuelType={activeFuelType}
        center={center}
        zoom={activeLocation ? 12 : config.defaultZoom}
        selectedId={selectedStation?.station_id ?? null}
        userLocation={activeLocation}
        onSelect={(stationId) => selectStation(stationId, 'map')}
        onViewChange={setMapCenter}
      />

      <MobileToolbar
        panelOpen={panelOpen}
        listOpen={listOpen}
        onOpenPanel={() => setPanelOpen(true)}
        onToggleList={toggleList}
        onOpenInfo={() => go('/info')}
        onOpenTrends={openTrends}
        trendsEnabled={trendsOn}
      />

      <ControlPanel
        open={panelOpen}
        onClose={() => setPanelOpen(false)}
        listOpen={listOpen}
        onToggleList={toggleList}
        onOpenInfo={() => go('/info')}
        onOpenTrends={openTrends}
        trendsEnabled={trendsOn}
        infoButtonRef={infoButtonRef}
        trendsButtonRef={trendsButtonRef}
        filters={{
          query,
          onQueryChange,
          onUseLocation: useMyLocation,
          onClearLocation: clearLocation,
          locationLabel,
          defaultLocationLabel: (detectedLocation ?? defaultLocation).label,
          fuelType: activeFuelType,
          fuelTypes: fuelTypes.length ? fuelTypes : [config.defaultFuelType],
          onFuelTypeChange: setFuelType,
          brands,
          selectedBrands,
          onToggleBrand: toggleBrand,
          states: selectedStates,
          onToggleState: toggleState,
          radiusKm,
          onRadiusChange: setRadiusKm,
          hideFlagged,
          onHideFlaggedChange: setHideFlagged,
        }}
        viewDrifted={viewDrifted}
        onSearchMapArea={() => mapCenter && searchMapArea(mapCenter)}
        locationError={locationError}
        mixesBorderSources={mixesBorderSources}
      />

      {viewDrifted ? (
        <button
          type="button"
          onClick={() => mapCenter && searchMapArea(mapCenter)}
          data-goatcounter-click="cta-map-area"
          className="fixed bottom-14 left-1/2 z-30 -translate-x-1/2 whitespace-nowrap rounded-full bg-emerald-700 px-4 py-2 text-sm font-medium text-white shadow-lg lg:hidden"
        >
          Show stations around here
        </button>
      ) : null}

      <StationListOverlay
        open={listOpen}
        onClose={() => closeTo(selectedStation ? stationPathFor(selectedStation) : '/')}
        listProps={{
          stations: sortedStations,
          totalCount: sortedStations.length,
          fuelType: activeFuelType,
          origin: effectiveLocation,
          favourites,
          selectedId: selectedStation?.station_id ?? null,
          sortMode,
          onSortModeChange: (mode: SortMode) => {
            setSortMode(mode);
            trackEvent('cta-sort', 'Sort changed', `mode=${mode}`);
          },
          onSelect: (station: Station) => selectStation(station.station_id, 'list'),
          onToggleFavourite: (stationId: string) => toggleFavourite(stationId, 'list'),
        }}
      />

      <div
        className={cn(
          'absolute left-3 z-20 max-w-[calc(100vw-7rem)] rounded-full border border-slate-200 bg-white/95 px-3 py-1.5 shadow-lg backdrop-blur',
          listOpen ? 'bottom-[73dvh] lg:bottom-3 lg:left-[424px]' : 'bottom-3',
        )}
      >
        <FreshnessStrip meta={siteData.meta} />
      </div>

      {/* On mobile the detail card and the list sheet occupy the same space; hide the
          card while the sheet is open. It returns (with the same station) when it closes. */}
      <StationDetail
        station={isDesktop || !listOpen ? selectedStation : null}
        favourites={favourites}
        trendsEnabled={trendsOn}
        onToggleFavourite={(stationId) => toggleFavourite(stationId, 'detail')}
        onClose={() => closeTo(listOpen ? '/list' : '/')}
      />

      <InfoModal
        open={infoOpen}
        onClose={() => closeTo('/')}
        returnFocusRef={infoButtonRef}
      />

      <TrendsView
        open={trendsOpen && trendsOn}
        defaultFuel={activeFuelType}
        onClose={() => closeTo('/')}
        returnFocusRef={trendsButtonRef}
      />
    </div>
  );
}
