import { describe, expect, it } from 'vitest';
import {
  contiguousRuns,
  decodePairs,
  seriesFor,
  shardFile,
  shardIndexFor,
  type DailyRow,
} from '../domain/trends';

describe('shardIndexFor', () => {
  // Must match the pipeline's sha256-first-byte mod 128 (contract §9).
  it.each([
    ['nsw:1', 19],
    ['vic:J8jaMtYBh8JtJJNu+PljbSeRXRwBGf/G3JhxgWdCChE=', 24],
    ['act:42', 86],
  ])('places %s in shard %i', async (stationId, expected) => {
    expect(await shardIndexFor(stationId)).toBe(expected);
  });
});

describe('shardFile', () => {
  it('zero-pads to three digits', () => {
    expect(shardFile(0)).toBe('shard-000.json');
    expect(shardFile(19)).toBe('shard-019.json');
    expect(shardFile(127)).toBe('shard-127.json');
  });
});

describe('decodePairs', () => {
  it('decodes day offsets and tenths-of-cents prices', () => {
    expect(
      decodePairs('2026-12-09', [
        [0, 2078],
        [3, 2054],
      ]),
    ).toEqual([
      { date: new Date('2026-12-09T00:00:00Z'), cpl: 207.8 },
      { date: new Date('2026-12-12T00:00:00Z'), cpl: 205.4 },
    ]);
  });
});

function row(d: string, s: 'NSW' | 'ACT' | 'VIC', f: string, m: number): DailyRow {
  return { d, s, f, m, p10: m - 5, p90: m + 5, n: 10 };
}

describe('seriesFor', () => {
  const rows: DailyRow[] = [
    row('2026-12-09', 'NSW', 'U91', 199.9),
    row('2026-12-10', 'NSW', 'U91', 198.9),
    // 2026-12-11 missing for NSW → gap marker
    row('2026-12-12', 'NSW', 'U91', 197.5),
    row('2026-12-10', 'VIC', 'U91', 189.9),
    row('2026-12-09', 'NSW', 'DL', 219.9),
  ];

  it('groups rows into a series per state, day-ordered', () => {
    const series = seriesFor(rows, 'U91', ['NSW', 'VIC'], 'all');
    expect(series.map((item) => item.state)).toEqual(['NSW', 'VIC']);
    const nsw = series[0].points.filter((point) => !Number.isNaN(point.m));
    expect(nsw.map((point) => point.date.toISOString().slice(0, 10))).toEqual([
      '2026-12-09',
      '2026-12-10',
      '2026-12-12',
    ]);
    expect(nsw[0].m).toBe(199.9);
  });

  it('drops other fuels and untoggled states', () => {
    const series = seriesFor(rows, 'U91', ['NSW'], 'all');
    expect(series).toHaveLength(1);
    expect(series[0].state).toBe('NSW');
  });

  it('inserts a NaN gap marker on the missing day itself', () => {
    const [nsw] = seriesFor(rows, 'U91', ['NSW'], 'all');
    const gapIndex = nsw.points.findIndex((point) => Number.isNaN(point.m));
    const gap = nsw.points[gapIndex];
    expect(gap.date.toISOString().slice(0, 10)).toBe('2026-12-11');
    expect(nsw.points[gapIndex - 1].date.toISOString().slice(0, 10)).toBe('2026-12-10');
    expect(nsw.points[gapIndex + 1].date.toISOString().slice(0, 10)).toBe('2026-12-12');
  });

  it('trims to the range window counted back from the latest data date', () => {
    const older = [
      row('2026-10-01', 'NSW', 'U91', 200),
      row('2026-11-20', 'NSW', 'U91', 195),
      row('2026-12-19', 'NSW', 'U91', 197.9),
    ];
    const [series] = seriesFor(older, 'U91', ['NSW'], '30d');
    const dates = series.points
      .filter((point) => !Number.isNaN(point.m))
      .map((point) => point.date.toISOString().slice(0, 10));
    expect(dates).toEqual(['2026-11-20', '2026-12-19']);
  });

  it('returns no series when the fuel never appears', () => {
    expect(seriesFor(rows, 'H2', ['NSW'], 'all')).toEqual([]);
  });
});

describe('contiguousRuns', () => {
  it('splits a series where days are missing', () => {
    const points = decodePairs('2026-12-09', [
      [0, 1000],
      [1, 1100],
      [3, 1200],
      [4, 1300],
    ]);
    const runs = contiguousRuns(points);
    expect(runs).toHaveLength(2);
    expect(runs[0].map((point) => point.cpl)).toEqual([100, 110]);
    expect(runs[1].map((point) => point.cpl)).toEqual([120, 130]);
  });
});
