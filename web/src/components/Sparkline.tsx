import { contiguousRuns, type PricePoint } from '../domain/trends';

// Bare polyline: no axes or labels — just the shape of the price over time.
// Gaps in snapshot history stay gaps (separate runs) rather than fake segments.
export function Sparkline({
  points,
  width = 88,
  height = 26,
}: {
  points: PricePoint[];
  width?: number;
  height?: number;
}) {
  if (points.length === 0) return null;
  const pad = 2;
  const times = points.map((point) => point.date.getTime());
  const prices = points.map((point) => point.cpl);
  const [minT, maxT] = [Math.min(...times), Math.max(...times)];
  const [minP, maxP] = [Math.min(...prices), Math.max(...prices)];
  const x = (t: number) =>
    pad + (maxT === minT ? 0.5 : (t - minT) / (maxT - minT)) * (width - pad * 2);
  const y = (cpl: number) =>
    height - pad - (maxP === minP ? 0.5 : (cpl - minP) / (maxP - minP)) * (height - pad * 2);

  return (
    <svg
      width={width}
      height={height}
      role="img"
      aria-label={`Price history: ${points.length} daily snapshots`}
      className="text-emerald-700"
    >
      {contiguousRuns(points).map((run, index) =>
        run.length === 1 ? (
          <circle key={index} cx={x(run[0].date.getTime())} cy={y(run[0].cpl)} r={1.5} fill="currentColor" />
        ) : (
          <polyline
            key={index}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.5}
            strokeLinejoin="round"
            strokeLinecap="round"
            points={run.map((point) => `${x(point.date.getTime())},${y(point.cpl)}`).join(' ')}
          />
        ),
      )}
    </svg>
  );
}
