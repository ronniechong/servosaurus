import { ChevronDown, Info, List, SlidersHorizontal, TrendingUp, X } from 'lucide-react';
import { useState, type RefObject } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '../lib/utils';
import { Button } from './Button';
import { Filters, type FiltersProps } from './Filters';

interface ControlPanelProps {
  open: boolean;
  onClose: () => void;
  listOpen: boolean;
  onToggleList: () => void;
  onOpenInfo: () => void;
  onOpenTrends: () => void;
  trendsEnabled: boolean;
  infoButtonRef: RefObject<HTMLButtonElement | null>;
  trendsButtonRef: RefObject<HTMLButtonElement | null>;
  filters: Omit<FiltersProps, 'filtersOpen'>;
  viewDrifted: boolean;
  onSearchMapArea: () => void;
  locationError: string | null;
  mixesBorderSources: boolean;
}

export function ControlPanel({
  open,
  onClose,
  listOpen,
  onToggleList,
  onOpenInfo,
  onOpenTrends,
  trendsEnabled,
  infoButtonRef,
  trendsButtonRef,
  filters,
  viewDrifted,
  onSearchMapArea,
  locationError,
  mixesBorderSources,
}: ControlPanelProps) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  return (
    <>
      {open ? (
        <div className="fixed inset-0 z-40 bg-slate-950/30 lg:hidden" onClick={onClose} />
      ) : null}

      <div
        className={cn(
          'absolute inset-y-0 left-0 z-50 w-[86vw] max-w-sm -translate-x-full overflow-y-auto transition-transform duration-200 lg:inset-x-auto lg:bottom-auto lg:left-4 lg:top-4 lg:z-40 lg:w-[390px] lg:translate-x-0 lg:overflow-visible',
          open && 'translate-x-0',
          listOpen && 'lg:left-[440px]',
        )}
      >
        <div className="min-h-full border-b border-slate-200 bg-white/95 shadow-xl backdrop-blur lg:min-h-0 lg:rounded-xl lg:border">
          <div className="flex h-12 items-center gap-2 px-2 pt-1">
            <Link
              to="/"
              onClick={onClose}
              aria-label="Servosaurus home"
              data-goatcounter-click="cta-home"
              className="flex min-w-0 flex-1 items-center gap-2"
            >
              <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" className="h-6 w-6" />
              <div className="min-w-0 flex-1">
                <h1 className="truncate text-base font-black tracking-tight text-emerald-800">
                  Servosaurus
                </h1>
                <p className="truncate text-[11px] font-medium text-slate-500">
                  Making high fuel prices extinct
                </p>
              </div>
            </Link>
            <Button
              variant="outline"
              size="icon"
              className="hidden h-8 w-8 lg:inline-flex"
              onClick={onToggleList}
              title="Toggle station list"
              aria-label="Toggle station list"
              aria-expanded={listOpen}
              data-goatcounter-click="cta-list"
              data-goatcounter-query={`open=${!listOpen}`}
            >
              <List className="h-4 w-4" />
            </Button>
            {trendsEnabled ? (
              <Button
                ref={trendsButtonRef}
                variant="outline"
                size="icon"
                className="hidden h-8 w-8 lg:inline-flex"
                onClick={onOpenTrends}
                title="Price trends"
                aria-label="Open price trends"
                data-goatcounter-click="cta-trends"
              >
                <TrendingUp className="h-4 w-4" />
              </Button>
            ) : null}
            <Button
              ref={infoButtonRef}
              variant="outline"
              size="icon"
              className="hidden h-8 w-8 lg:inline-flex"
              onClick={onOpenInfo}
              title="Data attribution and licences"
              aria-label="Open data attribution and licences"
              data-goatcounter-click="cta-info"
            >
              <Info className="h-4 w-4" />
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="h-8 w-8 lg:hidden"
              onClick={onClose}
              title="Close"
              aria-label="Close search and filters"
              data-goatcounter-click="cta-panel-close"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
          <Filters {...filters} filtersOpen={filtersOpen} />
          <div className="hidden items-center gap-2 px-2 pb-2 lg:flex">
            <Button
              variant="outline"
              size="sm"
              aria-expanded={filtersOpen}
              onClick={() => setFiltersOpen((open) => !open)}
              data-goatcounter-click="cta-filters"
              data-goatcounter-query={`open=${!filtersOpen}`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Filters
              <ChevronDown
                className={cn('h-3.5 w-3.5 transition-transform', filtersOpen && 'rotate-180')}
              />
            </Button>
            {viewDrifted ? (
              <button
                type="button"
                onClick={onSearchMapArea}
                data-goatcounter-click="cta-map-area"
                className="flex-1 rounded-md bg-emerald-700 px-2 py-1.5 text-xs font-medium text-white hover:bg-emerald-600"
              >
                Show stations around here
              </button>
            ) : null}
          </div>
          {locationError ? (
            <p className="px-3 pb-2 text-xs text-red-700">{locationError}</p>
          ) : null}
          {mixesBorderSources ? (
            <p className="px-3 pb-2 text-xs text-blue-800">
              NSW/ACT and VIC sources update at different times.
            </p>
          ) : null}
        </div>
      </div>
    </>
  );
}
