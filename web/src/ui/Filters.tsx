import { LocateFixed, X } from 'lucide-react';
import type { StateCode } from '../data/types';
import type { SortMode } from '../domain/sort';
import { Button } from './button';
import { cn } from './utils';

const radiusOptions = [2, 5, 10, 25];

interface FiltersProps {
  query: string;
  onQueryChange: (value: string) => void;
  onUseLocation: () => void;
  onClearLocation: () => void;
  locationLabel: string | null;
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
  sortMode: SortMode;
  onSortModeChange: (mode: SortMode) => void;
  hideFlagged: boolean;
  onHideFlaggedChange: (hide: boolean) => void;
}

export function Filters({
  query,
  onQueryChange,
  onUseLocation,
  onClearLocation,
  locationLabel,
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
  sortMode,
  onSortModeChange,
  hideFlagged,
  onHideFlaggedChange,
}: FiltersProps) {
  return (
    <div className="space-y-2 p-2">
      <div className="flex gap-2">
        <input
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder="Search name / suburb / postcode / address"
          className="h-9 min-w-0 flex-1 rounded-md lg:h-10 border border-slate-300 px-3 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
        />
        <Button variant="outline" size="icon" onClick={onUseLocation} title="Use my location">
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
            className="rounded p-0.5 hover:bg-emerald-50"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <p className="text-xs text-slate-500">Defaulting to U91 over Melbourne.</p>
      )}

      <div className="flex flex-nowrap items-center gap-2 overflow-x-auto pb-1 text-sm lg:flex-wrap lg:overflow-visible lg:pb-0">
        <label className="flex items-center gap-1">
          Fuel
          <select
            value={fuelType}
            onChange={(event) => onFuelTypeChange(event.target.value)}
            className="h-8 rounded-md border border-slate-300 bg-white px-2"
          >
            {fuelTypes.map((fuel) => (
              <option key={fuel} value={fuel}>
                {fuel}
              </option>
            ))}
          </select>
        </label>

        <details className="relative">
          <summary className="h-8 cursor-pointer list-none rounded-md border border-slate-300 bg-white px-2 py-1.5">
            Brand {selectedBrands.length ? `(${selectedBrands.length})` : 'All'}
          </summary>
          <div className="absolute z-30 mt-1 max-h-64 w-52 overflow-auto rounded-md border border-slate-200 bg-white p-2 shadow-lg">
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

        <div
          className="flex overflow-hidden rounded-md border border-slate-300"
          aria-label="State filter"
        >
          {(['NSW', 'ACT', 'VIC'] as StateCode[]).map((state) => (
            <button
              key={state}
              type="button"
              onClick={() => onToggleState(state)}
              className={cn(
                'px-2 py-1.5 text-xs font-semibold',
                states.includes(state) ? 'bg-emerald-700 text-white' : 'bg-white text-slate-600',
              )}
            >
              {state}
            </button>
          ))}
        </div>

        <label className="flex items-center gap-1">
          Radius
          <select
            value={radiusKm}
            onChange={(event) => onRadiusChange(Number(event.target.value))}
            className="h-8 rounded-md border border-slate-300 bg-white px-2"
          >
            {radiusOptions.map((radius) => (
              <option key={radius} value={radius}>
                {radius} km
              </option>
            ))}
          </select>
        </label>

        <label className="flex items-center gap-1">
          Sort
          <select
            value={sortMode}
            onChange={(event) => onSortModeChange(event.target.value as SortMode)}
            className="h-8 rounded-md border border-slate-300 bg-white px-2"
          >
            <option value="price">price</option>
            <option value="distance">distance</option>
          </select>
        </label>

        <label className="flex items-center gap-1 text-xs">
          <input
            type="checkbox"
            checked={hideFlagged}
            onChange={(event) => onHideFlaggedChange(event.target.checked)}
          />
          hide flagged
        </label>
      </div>
    </div>
  );
}
