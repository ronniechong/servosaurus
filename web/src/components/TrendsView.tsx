import * as Plot from '@observablehq/plot';
import { ChevronDown, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { StateCode } from '../data/types';
import {
  loadTrendsDaily,
  loadTrendsMeta,
  loadTrendsWeekly,
} from '../data/trends';
import {
  seriesFor,
  type DailyRow,
  type TrendRange,
  type TrendsMeta,
  type WeeklyRow,
} from '../domain/trends';
import { cn } from '../lib/utils';
import { Button } from './Button';

const STATE_COLOURS: Record<StateCode, string> = {
  NSW: '#2563eb',
  ACT: '#7c3aed',
  VIC: '#059669',
};

// Fixed categorical palette for brand series — assigned by sorted brand
// position, so toggling a brand never recolours the others.
const BRAND_COLOURS = [
  '#2563eb', '#059669', '#d97706', '#dc2626', '#7c3aed',
  '#0891b2', '#db2777', '#65a30d', '#ea580c', '#4f46e5',
  '#0d9488', '#ca8a04', '#9333ea', '#475569', '#be123c',
];

// Pad a value range into a chart domain: 10% headroom (min 4 ¢/L), then out to
// 5-unit boundaries so the extreme gridlines sit outside the data — otherwise a
// series touching the domain edge looks clipped against the plot frame.
function paddedDomain(lo: number, hi: number): [number, number] {
  const pad = Math.max((hi - lo) * 0.1, 4);
  return [Math.floor((lo - pad) / 5) * 5, Math.ceil((hi + pad) / 5) * 5];
}

const RANGES: { id: TrendRange; label: string }[] = [
  { id: '30d', label: '30d' },
  { id: '90d', label: '90d' },
  { id: '1y', label: '1y' },
  { id: 'all', label: 'All' },
];

interface TrendsData {
  meta: TrendsMeta;
  daily: DailyRow[];
  weekly: WeeklyRow[];
}

function PlotFigure({ options }: { options: Plot.PlotOptions }) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const figure = Plot.plot(options);
    node.replaceChildren(figure);
    return () => figure.remove();
  }, [options]);
  return <div ref={ref} className="[&_svg]:max-w-full" />;
}

export function TrendsView({
  open,
  defaultFuel,
  onClose,
  returnFocusRef,
}: {
  open: boolean;
  defaultFuel: string;
  onClose: () => void;
  returnFocusRef: RefObject<HTMLButtonElement | null>;
}) {
  const [data, setData] = useState<TrendsData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [fuel, setFuel] = useState(defaultFuel);
  const [range, setRange] = useState<TrendRange>('all');
  const [states, setStates] = useState<StateCode[]>(['NSW', 'ACT', 'VIC']);
  const [hiddenBrands, setHiddenBrands] = useState<Set<string>>(new Set());

  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onCloseRef.current();
    }
    document.addEventListener('keydown', handleKeyDown);
    const returnFocus = returnFocusRef.current;
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      returnFocus?.focus();
    };
  }, [open, returnFocusRef]);

  useEffect(() => {
    if (!open || data) return;
    Promise.all([loadTrendsMeta(), loadTrendsDaily(), loadTrendsWeekly()])
      .then(([meta, daily, weekly]) => setData({ meta, daily, weekly }))
      .catch((error: unknown) =>
        setLoadError(error instanceof Error ? error.message : 'Could not load trends'),
      );
  }, [open, data]);

  const series = useMemo(
    () => (data ? seriesFor(data.daily, fuel, states, range) : []),
    [data, fuel, states, range],
  );

  const dailyPlot = useMemo<Plot.PlotOptions | null>(() => {
    if (series.length === 0) return null;
    const rows = series.flatMap(({ state, points }) =>
      points.map((point) => ({ state, ...point })),
    );
    const bandLows = rows.map((row) => row.p10).filter((v) => !Number.isNaN(v));
    const bandHighs = rows.map((row) => row.p90).filter((v) => !Number.isNaN(v));
    return {
      height: 300,
      marginLeft: 48,
      x: { type: 'time', label: null },
      y: { label: '¢/L', grid: true, domain: paddedDomain(Math.min(...bandLows), Math.max(...bandHighs)) },
      color: {
        legend: true,
        domain: ['NSW', 'ACT', 'VIC'],
        range: [STATE_COLOURS.NSW, STATE_COLOURS.ACT, STATE_COLOURS.VIC],
      },
      marks: [
        Plot.areaY(rows, {
          x: 'date',
          y1: 'p10',
          y2: 'p90',
          fill: 'state',
          fillOpacity: 0.12,
        }),
        Plot.lineY(rows, { x: 'date', y: 'm', stroke: 'state', strokeWidth: 2 }),
        Plot.tip(
          rows.filter((row) => !Number.isNaN(row.m)),
          Plot.pointerX({ x: 'date', y: 'm', stroke: 'state', format: { y: '.1f' } }),
        ),
      ],
    };
  }, [series]);

  const brands = useMemo(
    () =>
      data
        ? [...new Set(data.weekly.filter((row) => row.f === fuel).map((row) => row.b))].sort()
        : [],
    [data, fuel],
  );
  const brandColour = useMemo(
    () => new Map(brands.map((brand, i) => [brand, BRAND_COLOURS[i % BRAND_COLOURS.length]])),
    [brands],
  );

  const weeklyPlot = useMemo<Plot.PlotOptions | null>(() => {
    if (!data) return null;
    const rows = data.weekly
      .filter((row) => row.f === fuel && !hiddenBrands.has(row.b))
      .map((row) => ({ ...row, date: new Date(`${row.w}T00:00:00Z`) }));
    if (rows.length === 0) return null;
    const prices = rows.map((row) => row.m);
    return {
      height: 260,
      marginLeft: 48,
      x: { type: 'time', label: null },
      y: {
        label: '¢/L (weekly median)',
        grid: true,
        domain: paddedDomain(Math.min(...prices), Math.max(...prices)),
      },
      color: {
        domain: brands,
        range: brands.map((brand) => brandColour.get(brand)!),
      },
      marks: [
        Plot.lineY(rows, { x: 'date', y: 'm', stroke: 'b', strokeWidth: 1.5 }),
        Plot.dot(rows, { x: 'date', y: 'm', fill: 'b', r: 2 }),
      ],
    };
  }, [data, fuel, brands, brandColour, hiddenBrands]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 sm:p-4"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="trends-title"
        className="flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-y-auto rounded-xl bg-white p-4 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <h2 id="trends-title" className="text-lg font-bold text-slate-950">
              Price trends
            </h2>
            <p className="text-xs text-slate-500">
              Daily medians across all stations
              {data ? `, ${data.meta.epoch} – ${data.meta.through}` : ''}
            </p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label="Close price trends"
            data-goatcounter-click="cta-trends-close"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="mb-3 flex flex-wrap items-center gap-2">
          <label className="text-xs font-medium text-slate-600" htmlFor="trends-fuel">
            Fuel
          </label>
          <span className="relative">
            <select
              id="trends-fuel"
              value={fuel}
              onChange={(event) => setFuel(event.target.value)}
              className="h-8 appearance-none rounded-md border border-slate-300 bg-white pl-2 pr-8 text-sm"
            >
              {(data?.meta.fuels ?? [fuel]).map((fuelCode) => (
                <option key={fuelCode} value={fuelCode}>
                  {fuelCode}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          </span>
          <div className="ml-auto flex items-center gap-1">
            {RANGES.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                onClick={() => setRange(id)}
                className={cn(
                  'rounded-md px-2 py-1 text-xs font-medium',
                  range === id
                    ? 'bg-emerald-700 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200',
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="mb-2 flex items-center gap-2">
          {(['NSW', 'ACT', 'VIC'] as StateCode[]).map((state) => {
            const on = states.includes(state);
            return (
              <button
                key={state}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  setStates((current) =>
                    on
                      ? current.filter((candidate) => candidate !== state)
                      : [...current, state],
                  )
                }
                className={cn(
                  'rounded-full border px-2.5 py-0.5 text-xs font-semibold',
                  on ? 'border-transparent text-white' : 'border-slate-300 text-slate-400',
                )}
                style={on ? { backgroundColor: STATE_COLOURS[state] } : undefined}
              >
                {state}
              </button>
            );
          })}
          <span className="ml-auto flex items-center gap-1 text-[11px] text-slate-500">
            <span className="inline-block h-2.5 w-4 rounded-sm bg-slate-300/60" aria-hidden />
            shaded band = middle 80% of station prices (p10–p90); line = median
          </span>
        </div>

        {loadError ? (
          <p className="py-8 text-center text-sm text-red-700">{loadError}</p>
        ) : !data ? (
          <p className="py-8 text-center text-sm text-slate-500">Loading trends…</p>
        ) : (
          <>
            {dailyPlot ? (
              <PlotFigure options={dailyPlot} />
            ) : (
              <p className="py-8 text-center text-sm text-slate-500">
                No {fuel} history for the selected states yet.
              </p>
            )}

            <h3 className="mb-1 mt-5 text-sm font-semibold text-slate-900">
              Brands · weekly median · {fuel}
            </h3>
            {weeklyPlot ? (
              <PlotFigure options={weeklyPlot} />
            ) : (
              <p className="py-4 text-center text-sm text-slate-500">
                {brands.length > 0
                  ? 'All brands toggled off.'
                  : `No brand history for ${fuel} yet.`}
              </p>
            )}
            {brands.length > 0 ? (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {brands.map((brand) => {
                  const on = !hiddenBrands.has(brand);
                  return (
                    <button
                      key={brand}
                      type="button"
                      aria-pressed={on}
                      title={brand}
                      onClick={() =>
                        setHiddenBrands((current) => {
                          const next = new Set(current);
                          if (on) next.add(brand);
                          else next.delete(brand);
                          return next;
                        })
                      }
                      className={cn(
                        'flex w-32 items-center gap-1.5 rounded-md border px-2 py-1 text-left text-[11px] font-medium',
                        on
                          ? 'border-slate-200 bg-slate-50 text-slate-800'
                          : 'border-slate-200 bg-white text-slate-400',
                      )}
                    >
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{
                          backgroundColor: on ? brandColour.get(brand) : '#cbd5e1',
                        }}
                        aria-hidden
                      />
                      <span className="truncate">{brand}</span>
                    </button>
                  );
                })}
              </div>
            ) : null}
          </>
        )}

        <footer className="mt-4 space-y-1 border-t border-slate-100 pt-3 text-[11px] leading-4 text-slate-500">
          <p>
            One snapshot per day (~12:30pm Sydney); days without a snapshot show as gaps.
            Prices flagged outlier or placeholder are excluded.
          </p>
          <p>
            Derived from FuelCheck (NSW Fair Trading, CC BY-SA) and © State of Victoria via
            the Service Victoria Platform (CC BY 4.0). These aggregates are licensed CC
            BY-SA 4.0. Not affiliated with or endorsed by any government.
          </p>
        </footer>
      </div>
    </div>
  );
}
