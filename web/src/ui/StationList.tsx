import { Star } from 'lucide-react';
import type { Station } from '../data/types';
import { distanceKm, type Coordinates } from '../domain/distance';
import { isUnavailable, priceForFuel } from '../domain/filter';
import { FlagBadges } from './flagBadges';
import { cn } from './utils';

function formatUpdated(iso: string | null): string {
  if (!iso) return 'unknown update time';
  const elapsedMs = Date.now() - new Date(iso).getTime();
  const hours = Math.floor(elapsedMs / 3_600_000);
  if (hours < 1) return '<1 h ago';
  if (hours < 48) return `${hours} h ago`;
  return `${Math.floor(hours / 24)} d ago`;
}

interface StationListProps {
  stations: Station[];
  totalCount: number;
  fuelType: string;
  origin: Coordinates | null;
  favourites: Set<string>;
  selectedId: string | null;
  collapsed?: boolean;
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
  collapsed = false,
  onSelect,
  onToggleFavourite,
}: StationListProps) {
  const visibleRows = collapsed ? stations.slice(0, 3) : stations.slice(0, 200);
  return (
    <div className={cn('flex min-h-0 flex-col', collapsed ? 'flex-none' : 'flex-1')}>
      <div className="px-3 py-1 text-xs font-medium text-slate-700 lg:py-2 lg:text-sm">
        {totalCount} stations · {origin ? 'nearest' : 'cheapest'}
        {!collapsed && totalCount > visibleRows.length ? ` · first ${visibleRows.length}` : ''}
      </div>
      <div
        className={cn(
          'px-2 pb-2',
          collapsed ? 'overflow-hidden' : 'min-h-0 flex-1 overflow-y-auto',
        )}
      >
        {visibleRows.map((station) => {
          const price = priceForFuel(station, fuelType);
          const favourite = favourites.has(station.station_id);
          return (
            <div
              key={station.station_id}
              className={cn(
                'relative mb-1.5 w-full rounded-lg border bg-white p-2 text-left shadow-sm lg:mb-2 lg:p-3',
                selectedId === station.station_id
                  ? 'border-emerald-600 ring-2 ring-emerald-100'
                  : 'border-slate-200',
              )}
            >
              <button
                type="button"
                onClick={() => onSelect(station)}
                className="flex w-full gap-2 pr-7 text-left lg:gap-3"
              >
                <div className="w-16 shrink-0">
                  {isUnavailable(price) ? (
                    <span className="text-xs font-medium text-slate-500">Unavailable</span>
                  ) : (
                    <>
                      <span className="text-lg font-bold text-slate-950 lg:text-xl">
                        {price?.price_cpl?.toFixed(1)}
                      </span>
                      <span className="ml-0.5 text-xs text-slate-500">c/L</span>
                    </>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900">{station.name}</p>
                      <p className="truncate text-xs text-slate-500">
                        {station.brand ?? 'Unknown brand'} · {station.suburb ?? station.state}
                      </p>
                    </div>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
                    {origin ? <span>{distanceKm(origin, station).toFixed(1)} km</span> : null}
                    <span>{formatUpdated(price?.price_updated_at ?? null)}</span>
                    <FlagBadges flags={price?.flags ?? []} />
                  </div>
                </div>
              </button>
              <button
                type="button"
                aria-label={favourite ? 'Remove favourite' : 'Add favourite'}
                onClick={() => onToggleFavourite(station.station_id)}
                className="absolute right-2 top-2 rounded p-1 text-amber-500 hover:bg-amber-50"
              >
                <Star className={cn('h-5 w-5', favourite && 'fill-amber-400')} />
              </button>
            </div>
          );
        })}
        {visibleRows.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500">
            No stations match these filters.
          </p>
        ) : null}
      </div>
    </div>
  );
}
