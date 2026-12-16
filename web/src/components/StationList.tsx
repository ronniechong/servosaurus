import { Star } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Station } from '../data/types';
import { distanceKm, type Coordinates } from '../domain/distance';
import { isUnavailable, priceForFuel } from '../domain/filter';
import type { SortMode } from '../domain/sort';
import { brandLogoFileFor } from '../lib/brandLogos';
import { FlagBadges } from './FlagBadges';
import { cn } from '../lib/utils';

function formatUpdated(iso: string | null): string {
  if (!iso) return 'unknown update time';
  const elapsedMs = Date.now() - new Date(iso).getTime();
  const hours = Math.floor(elapsedMs / 3_600_000);
  if (hours < 1) return '<1 h ago';
  if (hours < 48) return `${hours} h ago`;
  return `${Math.floor(hours / 24)} d ago`;
}

export interface StationListProps {
  stations: Station[];
  totalCount: number;
  fuelType: string;
  origin: Coordinates | null;
  favourites: Set<string>;
  selectedId: string | null;
  sortMode: SortMode;
  collapsed?: boolean;
  onSortModeChange: (mode: SortMode) => void;
  onSelect: (station: Station) => void;
  onToggleFavourite: (stationId: string) => void;
}

export function StationList({
  stations,
  totalCount,
  fuelType,
  origin,
  favourites,
  selectedId,
  sortMode,
  collapsed = false,
  onSortModeChange,
  onSelect,
  onToggleFavourite,
}: StationListProps) {
  const cap = collapsed ? 3 : 200;
  const pinnedRows = stations.filter((station) => favourites.has(station.station_id));
  const visiblePinned = pinnedRows.slice(0, cap);
  const visibleRest = stations
    .filter((station) => !favourites.has(station.station_id))
    .slice(0, Math.max(0, cap - visiblePinned.length));

  function groupHeader(label: string): ReactNode {
    return (
      <div className="bg-slate-100 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
        {label}
      </div>
    );
  }

  function renderRow(station: Station) {
    const price = priceForFuel(station, fuelType);
    const favourite = favourites.has(station.station_id);
    const secondary = [
      station.brand ?? 'Unknown brand',
      station.suburb ?? station.state,
      origin ? `${distanceKm(origin, station).toFixed(1)} km` : null,
      formatUpdated(price?.price_updated_at ?? null),
    ]
      .filter(Boolean)
      .join(' · ');
    return (
      <div
        key={station.station_id}
        className={cn('relative', selectedId === station.station_id ? 'bg-emerald-50' : 'bg-white')}
      >
        <button
          type="button"
          onClick={() => onSelect(station)}
          className="flex w-full items-center gap-3 px-2.5 py-1.5 pr-9 text-left"
        >
          <div className="w-[4.5rem] shrink-0 whitespace-nowrap leading-6">
            {isUnavailable(price) ? (
              <span className="text-xs font-medium text-slate-500">Unavailable</span>
            ) : (
              <>
                <span className="text-lg font-bold text-slate-950">
                  {price?.price_cpl?.toFixed(1)}
                </span>
                <span className="ml-0.5 text-[10px] text-slate-500">c/L</span>
              </>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-sm font-semibold leading-5 text-slate-900">
              {brandLogoFileFor(station.brand ?? '') && (
                <img
                  src={`${import.meta.env.BASE_URL}brands/${brandLogoFileFor(station.brand ?? '')}`}
                  alt=""
                  className="h-5 w-5 shrink-0"
                />
              )}
              <span className="truncate">{station.name}</span>
            </p>
            <div className="flex min-w-0 items-center gap-1 text-xs leading-4 text-slate-600">
              <span className="min-w-0 truncate">{secondary}</span>
              <FlagBadges flags={price?.flags ?? []} />
            </div>
          </div>
        </button>
        <button
          type="button"
          aria-label={favourite ? 'Remove favourite' : 'Add favourite'}
          onClick={() => onToggleFavourite(station.station_id)}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-amber-500 hover:bg-amber-50"
        >
          <Star className={cn('h-4 w-4', favourite && 'fill-amber-400')} />
        </button>
      </div>
    );
  }

  return (
    <div className={cn('flex min-h-0 flex-col', collapsed ? 'flex-none' : 'flex-1')}>
      <div className="flex items-center gap-2 border-b border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700">
        <span className="whitespace-nowrap">
          {totalCount} stations · {sortMode === 'distance' ? 'nearest' : 'cheapest'}
          {!collapsed && totalCount > visiblePinned.length + visibleRest.length
            ? ` · first ${visiblePinned.length + visibleRest.length}`
            : ''}
        </span>
        <div className="ml-auto flex overflow-hidden rounded-md border border-slate-300 text-[11px] font-semibold">
          {(['price', 'distance'] as SortMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => onSortModeChange(mode)}
              className={cn(
                'px-2 py-1 capitalize',
                sortMode === mode ? 'bg-emerald-700 text-white' : 'bg-white text-slate-600',
              )}
            >
              {mode}
            </button>
          ))}
        </div>
      </div>
      <div
        className={cn(
          collapsed ? 'overflow-hidden' : 'min-h-0 flex-1 overflow-y-auto',
          'divide-y divide-slate-200',
        )}
      >
        {visiblePinned.length > 0 ? (
          <>
            {groupHeader('Favourites')}
            {visiblePinned.map(renderRow)}
            {visibleRest.length > 0 ? groupHeader('Other stations') : null}
          </>
        ) : null}
        {visibleRest.map(renderRow)}
        {visiblePinned.length + visibleRest.length === 0 ? (
          <p className="m-2 rounded-lg border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500">
            No stations match these filters.
          </p>
        ) : null}
      </div>
    </div>
  );
}
