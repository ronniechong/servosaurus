import { ChevronDown, LocateFixed, X } from 'lucide-react';
import type { StateCode } from '../data/types';
import { trackEvent } from '../lib/analytics';
import { Button } from './Button';
import { cn } from '../lib/utils';

const radiusOptions = [2, 5, 10, 25];

export interface FiltersProps {
  query: string;
  onQueryChange: (value: string) => void;
  onUseLocation: () => void;
  onClearLocation: () => void;
  locationLabel: string | null;
  defaultLocationLabel: string;
  fuelType: string;
  fuelTypes: string[];
  onFuelTypeChange: (value: string) => void;
  brands: string[];
  selectedBrands: string[];
  onToggleBrand: (brand: string) => void;
  states: StateCode[];
  onToggleState: (state: StateCode) => void;
  radiusKm: number;
  onRadiusChange: (radius: number) => void;
  hideFlagged: boolean;
  onHideFlaggedChange: (hide: boolean) => void;
  filtersOpen: boolean;
}

export function Filters({
  query,
  onQueryChange,
  onUseLocation,
  onClearLocation,
  locationLabel,
  defaultLocationLabel,
  fuelType,
  fuelTypes,
  onFuelTypeChange,
  brands,
  selectedBrands,
  onToggleBrand,
  states,
  onToggleState,
  radiusKm,
  onRadiusChange,
  hideFlagged,
  onHideFlaggedChange,
  filtersOpen,
}: FiltersProps) {
  return (
    <div className="space-y-2 p-2">
      <div className="flex gap-2">
        <input
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder="Search name / suburb / postcode / address"
          className="h-8 min-w-0 flex-1 rounded-md border border-slate-300 px-3 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
        />
        <Button
          variant="outline"
          size="icon"
          className="h-8 w-8"
          onClick={onUseLocation}
          title="Use my location"
          data-goatcounter-click="cta-locate"
        >
          <LocateFixed className="h-4 w-4" />
        </Button>
      </div>
      {locationLabel ? (
        <div className="flex items-center gap-1 text-xs text-emerald-800">
          <p className="min-w-0 flex-1 truncate">Near {locationLabel}</p>
          <button
            type="button"
            onClick={onClearLocation}
            aria-label="Clear location"
            data-goatcounter-click="cta-clear-location"
            className="rounded p-0.5 hover:bg-emerald-50"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <p className="text-xs text-slate-500">Defaulting to U91 over {defaultLocationLabel}.</p>
      )}

      <div
        className={cn(
          'mt-2 flex flex-col items-stretch gap-2 text-sm text-slate-700 lg:flex-row lg:flex-wrap lg:items-center',
          !filtersOpen && 'lg:hidden',
        )}
      >
        <label className="flex items-center justify-between gap-2 lg:justify-start">
          Fuel
          <span className="relative">
            <select
              value={fuelType}
              onChange={(event) => {
                onFuelTypeChange(event.target.value);
                trackEvent('cta-fuel', 'Fuel type changed', `fuel=${event.target.value}`);
              }}
              className="h-8 appearance-none rounded-md border border-slate-300 bg-white pl-2 pr-8"
            >
              {fuelTypes.map((fuel) => (
                <option key={fuel} value={fuel}>
                  {fuel}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          </span>
        </label>

        <div className="flex items-center justify-between gap-2 lg:justify-start">
          Brand
          <details className="relative">
            <summary
              className="flex h-8 cursor-pointer list-none items-center rounded-md border border-slate-300 bg-white px-2"
              data-goatcounter-click="cta-brand-picker"
            >
              {selectedBrands.length ? `${selectedBrands.length} selected` : 'All'}
            </summary>
            <div
              className="fixed inset-0 z-40 bg-slate-950/30 lg:hidden"
              onClick={(event) => event.currentTarget.closest('details')?.removeAttribute('open')}
            />
            <div className="fixed inset-x-0 bottom-0 z-50 max-h-[55dvh] overflow-auto rounded-t-2xl border-t border-slate-200 bg-white p-3 shadow-2xl lg:absolute lg:inset-x-auto lg:bottom-auto lg:top-full lg:z-30 lg:mt-1 lg:max-h-64 lg:w-52 lg:rounded-md lg:border lg:p-2 lg:shadow-lg">
              {brands.map((brand) => (
                <label key={brand} className="flex items-center gap-2 py-1 text-sm">
                  <input
                    type="checkbox"
                    checked={selectedBrands.includes(brand)}
                    onChange={() => onToggleBrand(brand)}
                  />
                  {brand}
                </label>
              ))}
            </div>
          </details>
        </div>

        <div className="flex items-center justify-between gap-2 lg:justify-start">
          State
          <div
            className="flex overflow-hidden rounded-md border border-slate-300"
            aria-label="State filter"
          >
            {(['NSW', 'ACT', 'VIC'] as StateCode[]).map((state) => (
              <button
                key={state}
                type="button"
                onClick={() => onToggleState(state)}
                data-goatcounter-click="cta-state"
                data-goatcounter-query={`state=${state}&on=${!states.includes(state)}`}
                className={cn(
                  'h-8 px-2 font-medium',
                  states.includes(state) ? 'bg-emerald-700 text-white' : 'bg-white text-slate-600',
                )}
              >
                {state}
              </button>
            ))}
          </div>
        </div>

        <label className="flex items-center justify-between gap-2 lg:justify-start">
          Radius
          <span className="relative">
            <select
              value={radiusKm}
              onChange={(event) => {
                onRadiusChange(Number(event.target.value));
                trackEvent('cta-radius', 'Radius changed', `km=${event.target.value}`);
              }}
              className="h-8 appearance-none rounded-md border border-slate-300 bg-white pl-2 pr-8"
            >
              {radiusOptions.map((radius) => (
                <option key={radius} value={radius}>
                  {radius} km
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          </span>
        </label>

        <label className="flex cursor-pointer items-center justify-between gap-2 lg:justify-start">
          Hide flagged
          <span className="relative inline-flex">
            <input
              type="checkbox"
              checked={hideFlagged}
              onChange={(event) => {
                onHideFlaggedChange(event.target.checked);
                trackEvent('cta-flagged', 'Hide flagged toggled', `hide=${event.target.checked}`);
              }}
              className="peer sr-only"
            />
            <span className="h-5 w-9 rounded-full bg-slate-300 transition-colors peer-checked:bg-emerald-600 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-emerald-600" />
            <span className="pointer-events-none absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform peer-checked:translate-x-4" />
          </span>
        </label>

        <p className="text-[11px] leading-4 text-slate-500 lg:w-full">
          Flagged prices look off: stale (&gt;30 days), far from the day's median, out of range,
          or a placeholder value.
        </p>
      </div>
    </div>
  );
}
