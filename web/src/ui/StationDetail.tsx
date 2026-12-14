import { X } from 'lucide-react';
import type { Station } from '../data/types';
import { isUnavailable } from '../domain/filter';
import { Button } from './button';
import { FlagBadges } from './flagBadges';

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

export function StationDetail({ station, onClose }: { station: Station; onClose: () => void }) {
  const directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${station.lat},${station.lon}`;
  return (
    <aside className="absolute bottom-4 left-4 right-4 z-40 max-h-[75vh] overflow-y-auto rounded-xl border border-slate-200 bg-white p-4 shadow-2xl lg:bottom-auto lg:left-auto lg:right-4 lg:top-4 lg:w-96">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-950">{station.name}</h2>
          <p className="text-sm text-slate-600">{station.brand ?? 'Unknown brand'}</p>
        </div>
        <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close station detail">
          <X className="h-4 w-4" />
        </Button>
      </div>
      <p className="mt-2 text-sm text-slate-700">{station.address}</p>

      <h3 className="mt-4 text-sm font-semibold text-slate-900">Prices</h3>
      <div className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
        {[...station.prices]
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
              </div>
            </div>
          ))}
      </div>

      {station.extras?.phone ? <p className="mt-3 text-sm">Phone: {station.extras.phone}</p> : null}
      {station.extras?.opening_hours ? (
        <div className="mt-3">
          <h3 className="text-sm font-semibold text-slate-900">Opening hours</h3>
          <dl className="mt-1 grid grid-cols-2 gap-x-3 text-xs text-slate-600">
            {Object.entries(dayLabels).map(([day, label]) => {
              const hours = station.extras?.opening_hours?.[day];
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
        className="mt-4 inline-flex rounded-md bg-emerald-700 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-600"
      >
        Directions
      </a>
    </aside>
  );
}
