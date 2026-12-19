import { describe, expect, it } from 'vitest';
import type { Station } from '../data/types';
import {
  buildStationSlugs,
  parseOverlayPath,
  slugify,
  stationPath,
} from '../domain/routes';

describe('parseOverlayPath', () => {
  it('maps / to the base route', () => {
    expect(parseOverlayPath('/')).toEqual({
      listOpen: false,
      infoOpen: false,
      trendsOpen: false,
      stationKey: null,
      known: true,
    });
  });

  it('maps /list to an open list with no selection', () => {
    expect(parseOverlayPath('/list')).toEqual({
      listOpen: true,
      infoOpen: false,
      trendsOpen: false,
      stationKey: null,
      known: true,
    });
  });

  it('maps /list/<key> to an open list with a selection', () => {
    expect(parseOverlayPath('/list/some-station')).toEqual({
      listOpen: true,
      infoOpen: false,
      trendsOpen: false,
      stationKey: 'some-station',
      known: true,
    });
  });

  it('maps /station/<key> to a selection without the list', () => {
    expect(parseOverlayPath('/station/xyz')).toEqual({
      listOpen: false,
      infoOpen: false,
      trendsOpen: false,
      stationKey: 'xyz',
      known: true,
    });
  });

  it('maps /info to the attribution modal', () => {
    expect(parseOverlayPath('/info')).toEqual({
      listOpen: false,
      infoOpen: true,
      trendsOpen: false,
      stationKey: null,
      known: true,
    });
  });

  it('maps /trends to the trends view', () => {
    expect(parseOverlayPath('/trends')).toEqual({
      listOpen: false,
      infoOpen: false,
      trendsOpen: true,
      stationKey: null,
      known: true,
    });
  });

  it('decodes percent-encoded station keys', () => {
    expect(parseOverlayPath('/station/a%20b').stationKey).toBe('a b');
    expect(parseOverlayPath('/list/a%2Fb').stationKey).toBe('a/b');
  });

  it.each([
    '/bogus',
    '/station',
    '/list/a/b',
    '/station/a/b',
    '/info/x',
    '/trends/x',
    '/%',
    '/station/%',
  ])('treats %s as unknown', (path) => {
    expect(parseOverlayPath(path).known).toBe(false);
  });
});

describe('stationPath', () => {
  it('builds an encoded station route', () => {
    expect(stationPath('abc-123')).toBe('/station/abc-123');
    expect(stationPath('a b')).toBe('/station/a%20b');
  });
});

function station(id: string, name: string, suburb: string | null): Station {
  return {
    station_id: id,
    name,
    brand: null,
    address: '1 Test St',
    suburb,
    postcode: null,
    state: 'NSW',
    lat: 0,
    lon: 0,
    prices: [],
  };
}

describe('slugify', () => {
  it('lowercases, hyphenates and strips punctuation', () => {
    expect(slugify('Shell Reddy Express Coffs Harbour')).toBe(
      'shell-reddy-express-coffs-harbour',
    );
    expect(slugify("7-Eleven St Mary's")).toBe('7-eleven-st-mary-s');
    expect(slugify('')).toBe('');
  });
});

describe('buildStationSlugs', () => {
  it('slugs stations by name and suburb', () => {
    const index = buildStationSlugs([
      station('nsw:1', 'Shell Reddy Express Coffs Harbour', 'Coffs Harbour'),
    ]);
    expect(index.slugOf('nsw:1')).toBe('shell-reddy-express-coffs-harbour');
  });

  it('appends the suburb when the name does not already end with it', () => {
    const index = buildStationSlugs([station('nsw:1', 'Coles Express', 'Bondi')]);
    expect(index.slugOf('nsw:1')).toBe('coles-express-bondi');
  });

  it('suffixes colliding slugs deterministically by station id', () => {
    const index = buildStationSlugs([
      station('nsw:2', 'BP Sampletown', 'Sampletown'),
      station('nsw:1', 'BP Sampletown', 'Sampletown'),
    ]);
    expect(index.slugOf('nsw:1')).toBe('bp-sampletown');
    expect(index.slugOf('nsw:2')).toBe('bp-sampletown-2');
  });

  it('falls back to the station id when the name produces no slug', () => {
    const index = buildStationSlugs([station('vic:abc', '!!!', null)]);
    expect(index.slugOf('vic:abc')).toBe('vic:abc');
  });

  it('resolves both slugs and raw station ids', () => {
    const index = buildStationSlugs([
      station('nsw:1', 'Shell Reddy Express Coffs Harbour', 'Coffs Harbour'),
    ]);
    expect(index.byKey('shell-reddy-express-coffs-harbour')?.station_id).toBe('nsw:1');
    expect(index.byKey('nsw:1')?.name).toBe('Shell Reddy Express Coffs Harbour');
    expect(index.byKey('no-such-station')).toBeUndefined();
  });
});
