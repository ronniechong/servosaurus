import { Star, X } from 'lucide-react';
import { useState } from 'react';
import type { Station } from '../data/types';
import { isUnavailable } from '../domain/filter';
import { useStationHistory } from '../hooks/useStationHistory';
import { brandLogoFileFor } from '../lib/brandLogos';
import { cn } from '../lib/utils';
import { Button } from './Button';
import { FlagBadges } from './FlagBadges';
import { Sparkline } from './Sparkline';

const dayLabels: Record<string, string> = {
  mon: 'Mon',
  tue: 'Tue',
  wed: 'Wed',
  thu: 'Thu',
  fri: 'Fri',
  sat: 'Sat',
  sun: 'Sun',
};

function formatUpdated(iso: string | null): string {
  if (!iso) return 'unknown';
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(iso));
}

export function StationDetail({
  station,
  favourites,
  trendsEnabled,
  onToggleFavourite,
  onClose,
}: {
  station: Station | null;
  favourites: Set<string>;
  trendsEnabled: boolean;
  onToggleFavourite: (stationId: string) => void;
  onClose: () => void;
}) {
  // `shown` keeps the last station while the exit animation plays, so a null `station`
  // slides the card out instead of unmounting it mid-frame.
  const [shown, setShown] = useState<Station | null>(station);
  if (station && station !== shown) setShown(station);
  const history = useStationHistory(shown?.station_id, trendsEnabled);
  if (!shown) return null;

  const directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${shown.lat},${shown.lon}`;
  const logoFile = brandLogoFileFor(shown.brand ?? '');
  const favourite = favourites.has(shown.station_id);
  return (
    <aside
      className={cn(
        'absolute bottom-4 left-4 right-4 z-40 max-h-[75vh] overflow-y-auto rounded-xl border border-slate-200 bg-white p-4 shadow-2xl lg:bottom-auto lg:left-auto lg:right-4 lg:top-4 lg:w-96',
        station ? 'detail-enter' : 'detail-exit',
        !station && 'pointer-events-none',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          {logoFile && (
            <img
              src={`${import.meta.env.BASE_URL}brands/${logoFile}`}
              alt=""
              className="mt-0.5 h-9 w-9 shrink-0"
            />
          )}
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-slate-950">{shown.name}</h2>
            <p className="text-sm text-slate-600">{shown.brand ?? 'Unknown brand'}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onToggleFavourite(shown.station_id)}
            aria-label={favourite ? 'Remove favourite' : 'Add favourite'}
            className="text-amber-500 hover:bg-amber-50"
          >
            <Star className={cn('h-4 w-4', favourite && 'fill-amber-400')} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label="Close station detail"
            data-goatcounter-click="cta-detail-close"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>
      <p className="mt-2 text-sm text-slate-700">{shown.address}</p>

      <h3 className="mt-4 text-sm font-semibold text-slate-900">Prices</h3>
      <div className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
        {[...shown.prices]
          .sort((a, b) => a.fuel_type.localeCompare(b.fuel_type))
          .map((price) => (
            <div
              key={price.fuel_type}
              className="flex items-start justify-between gap-3 p-2 text-sm"
            >
              <div>
                <p className="font-semibold">{price.fuel_type}</p>
                <p className="text-xs text-slate-500">
                  updated {formatUpdated(price.price_updated_at)}
                </p>
                <FlagBadges flags={price.flags} />
              </div>
              <div className="text-right">
                {isUnavailable(price) ? (
                  <span className="text-xs font-medium text-slate-500">Unavailable</span>
                ) : (
                  <>
                    <span className="font-bold">{price.price_cpl?.toFixed(1)}</span>
                    <span className="text-xs text-slate-500"> c/L</span>
                  </>
                )}
                {history?.[price.fuel_type] && history[price.fuel_type].length > 0 ? (
                  <div className="mt-0.5 flex justify-end">
                    <Sparkline points={history[price.fuel_type]} />
                  </div>
                ) : null}
              </div>
            </div>
          ))}
      </div>

      {shown.extras?.opening_hours ? (
        <div className="mt-3">
          <h3 className="text-sm font-semibold text-slate-900">Opening hours</h3>
          <dl className="mt-1 grid grid-cols-2 gap-x-3 text-xs text-slate-600">
            {Object.entries(dayLabels).map(([day, label]) => {
              const hours = shown.extras?.opening_hours?.[day];
              if (!hours) return null;
              const value =
                hours.state === 'open24Hours'
                  ? '24 hours'
                  : [hours.from, hours.to].filter(Boolean).join('–') || 'Hours vary';
              return (
                <div key={day} className="flex justify-between gap-2 py-0.5">
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              );
            })}
          </dl>
        </div>
      ) : null}

      <a
        href={directionsUrl}
        target="_blank"
        rel="noreferrer"
        data-goatcounter-click="cta-directions"
        data-goatcounter-query={`station=${encodeURIComponent(shown.station_id)}`}
        className="mt-4 inline-flex rounded-md bg-emerald-700 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-600"
      >
        Directions
      </a>
    </aside>
  );
}
