import { describe, expect, it } from 'vitest';
import type { Price, Station } from '../data/types';
import { colourForPrice, createPriceColourScale } from '../domain/colour';
import { distanceKm } from '../domain/distance';
import { filterStations, isFlagged, isUnavailable, priceForFuel } from '../domain/filter';
import { fuelTypesFor } from '../domain/fuels';
import { matchesSearch, normaliseSearchText, searchStations } from '../domain/search';
import { sortStations } from '../domain/sort';
import { freshnessColour } from '../domain/staleness';
import { findLocality, findPostcode, parsePostcodesCsv } from '../geo/postcodes';
import { config } from '../config';
import fixtureStationsJson from './fixtures/stations.json';

function price(fuelType: string, priceCpl: number | null, flags: Price['flags'] = []): Price {
  return {
    fuel_type: fuelType,
    price_cpl: priceCpl,
    price_updated_at: '2026-12-13T08:00:00Z',
    outlier: false,
    flags,
    extras: { is_available: priceCpl != null },
  };
}

function station(overrides: Partial<Station>): Station {
  return {
    station_id: 'vic:1',
    name: 'Test Station',
    brand: 'Test Brand',
    address: '1 Test Street, Melbourne, 3000',
    suburb: 'Melbourne',
    postcode: '3000',
    state: 'VIC',
    lat: -37.8136,
    lon: 144.9631,
    extras: {},
    prices: [price('U91', 189.9)],
    ...overrides,
  };
}

const stations = [
  station({
    station_id: 'vic:cheap',
    name: 'Ampol Melbourne',
    brand: 'Ampol',
    prices: [price('U91', 181.9)],
  }),
  station({
    station_id: 'vic:mid',
    name: 'BP Brunswick',
    brand: 'BP',
    suburb: 'Brunswick',
    postcode: '3056',
    lat: -37.7667,
    lon: 144.96,
    prices: [price('U91', 189.9), price('P95', 205.5, ['stale'])],
  }),
  station({
    station_id: 'nsw:far',
    name: 'Shell Albury',
    brand: 'Shell',
    suburb: 'Albury',
    postcode: '2640',
    state: 'NSW',
    lat: -36.0805,
    lon: 146.9165,
    prices: [price('U91', 199.9)],
  }),
  station({
    station_id: 'vic:unavailable',
    name: 'Unavailable Fuel Co',
    lat: -37.82,
    lon: 144.97,
    prices: [price('U91', null)],
  }),
  station({
    station_id: 'vic:no-u91',
    name: 'Diesel Only',
    lat: -37.82,
    lon: 144.98,
    prices: [price('DL', 210)],
  }),
];

describe('search', () => {
  const fixtureStations = fixtureStationsJson as Station[];

  it('matches fixture station name, suburb and postcode case-insensitively', () => {
    expect(searchStations(fixtureStations, 'coffs harbour').map((row) => row.station_id)).toEqual([
      'nsw:1',
    ]);
    expect(searchStations(fixtureStations, 'NICHOLLS').map((row) => row.station_id)).toEqual([
      'nsw:18711',
    ]);
    expect(searchStations(fixtureStations, '3228').map((row) => row.station_id)).toEqual([
      'vic:++fMKY2eTmgs88nqZqGFNU7JOzT/GNyA6vLpZKMcPgM=',
    ]);
    expect(matchesSearch(fixtureStations[0], '  REDDY EXPRESS  ')).toBe(true);
  });
});

describe('distance', () => {
  it('calculates approximate haversine distance', () => {
    const distance = distanceKm({ lat: -37.8136, lon: 144.9631 }, { lat: -38.0, lon: 145.0 });
    expect(distance).toBeGreaterThan(20);
    expect(distance).toBeLessThan(24);
  });
});

describe('filter', () => {
  it('hides stations without the chosen fuel', () => {
    const rows = filterStations(stations, { fuelType: 'U91' });
    expect(rows.map((row) => row.station_id)).not.toContain('vic:no-u91');
  });

  it('filters state, brand, search text and flagged prices', () => {
    expect(
      filterStations(stations, {
        fuelType: 'U91',
        states: ['VIC'],
        brands: ['BP'],
        query: 'brunswick',
      }).map((row) => row.station_id),
    ).toEqual(['vic:mid']);
    expect(
      filterStations(stations, { fuelType: 'P95', hideFlagged: true }).map((row) => row.station_id),
    ).toEqual([]);
  });

  it('filters to a radius around an origin', () => {
    const rows = filterStations(stations, {
      fuelType: 'U91',
      origin: { lat: -37.8136, lon: 144.9631 },
      radiusKm: 10,
    });
    expect(rows.map((row) => row.station_id)).toContain('vic:cheap');
    expect(rows.map((row) => row.station_id)).not.toContain('nsw:far');
  });

  it('keeps exact station-name matches findable outside the radius', () => {
    const rows = filterStations(stations, {
      fuelType: 'U91',
      query: 'shell albury',
      origin: config.defaultCenter,
      radiusKm: 5,
    });
    expect(rows.map((row) => row.station_id)).toEqual(['nsw:far']);
    expect(
      filterStations(stations, {
        fuelType: 'U91',
        query: 'shell',
        origin: config.defaultCenter,
        radiusKm: 5,
      }),
    ).toEqual([]);
  });

  it('applies the 5 km default Melbourne radius', () => {
    const rows = filterStations(stations, {
      fuelType: 'U91',
      origin: config.defaultCenter,
      radiusKm: 5,
    });
    expect(rows.map((row) => row.station_id)).toEqual(['vic:cheap', 'vic:unavailable']);
  });

  it('keeps favourites outside the radius but respects other filters', () => {
    const rows = filterStations(stations, {
      fuelType: 'U91',
      origin: config.defaultCenter,
      radiusKm: 5,
      favouriteIds: new Set(['nsw:far']),
    });
    expect(rows.map((row) => row.station_id)).toEqual([
      'vic:cheap',
      'nsw:far',
      'vic:unavailable',
    ]);
    expect(
      filterStations(stations, {
        fuelType: 'U91',
        brands: ['BP'],
        favouriteIds: new Set(['nsw:far']),
      }).map((row) => row.station_id),
    ).toEqual(['vic:mid']);
  });
});

describe('sort', () => {
  it('sorts by price and puts unavailable prices last', () => {
    const rows = sortStations(
      stations.filter((row) => row.station_id !== 'vic:no-u91'),
      'U91',
      'price',
    );
    expect(rows[0].station_id).toBe('vic:cheap');
    expect(rows.at(-1)?.station_id).toBe('vic:unavailable');
  });

  it('sorts by distance when an origin is supplied', () => {
    const rows = sortStations(stations, 'U91', 'distance', { lat: -37.8136, lon: 144.9631 });
    expect(rows[0].station_id).toBe('vic:cheap');
    expect(rows.at(-1)?.station_id).toBe('nsw:far');
  });
});

describe('colour', () => {
  it('uses cheapest, middle and top thirds plus grey for missing prices', () => {
    const visible = [170, 180, 190, 200, 210, 220];
    expect(colourForPrice(170, visible)).toBe('green');
    expect(colourForPrice(190, visible)).toBe('amber');
    expect(colourForPrice(220, visible)).toBe('red');
    expect(colourForPrice(null, visible)).toBe('grey');
  });

  it('returns grey for an empty scale and green when all prices are equal', () => {
    const empty = createPriceColourScale([]);
    expect(empty(180)).toBe('grey');
    const uniform = createPriceColourScale([190, 190, 190]);
    expect(uniform(190)).toBe('green');
  });
});

describe('fuels', () => {
  it('orders preferred fuels first, then unknown codes alphabetically', () => {
    const rows = fuelTypesFor([
      station({ prices: [price('DL', 210), price('U91', 180)] }),
      station({ prices: [price('P98', 220), price('XX1', 150), price('AA9', 140)] }),
    ]);
    expect(rows).toEqual(['U91', 'P98', 'DL', 'AA9', 'XX1']);
  });

  it('returns an empty list when no stations are loaded', () => {
    expect(fuelTypesFor([])).toEqual([]);
  });
});

describe('availability flags', () => {
  it('treats null price or is_available=false as unavailable', () => {
    expect(isUnavailable(undefined)).toBe(true);
    expect(isUnavailable(price('U91', null))).toBe(true);
    expect(
      isUnavailable({ ...price('U91', 189.9), extras: { is_available: false } }),
    ).toBe(true);
    expect(isUnavailable(price('U91', 189.9))).toBe(false);
  });

  it('flags only prices carrying flags', () => {
    expect(isFlagged(price('U91', 189.9))).toBe(false);
    expect(isFlagged(price('U91', 189.9, ['stale']))).toBe(true);
    expect(isFlagged(undefined)).toBe(false);
  });
});

describe('sort tiebreaks', () => {
  it('falls back to name then station id for equal prices', () => {
    const rows = sortStations(
      [
        station({ station_id: 'vic:b', name: 'Bravo', prices: [price('U91', 180)] }),
        station({ station_id: 'vic:a', name: 'Alpha', prices: [price('U91', 180)] }),
      ],
      'U91',
      'price',
    );
    expect(rows.map((row) => row.station_id)).toEqual(['vic:a', 'vic:b']);
  });

  it('uses distance as the tiebreak in price mode when an origin is given', () => {
    const origin = { lat: -37.8136, lon: 144.9631 };
    const rows = sortStations(
      [
        station({
          station_id: 'vic:far',
          name: 'A far',
          lat: -37.85,
          lon: 145.05,
          prices: [price('U91', 180)],
        }),
        station({
          station_id: 'vic:near',
          name: 'B near',
          prices: [price('U91', 180)],
        }),
      ],
      'U91',
      'price',
      origin,
    );
    expect(rows.map((row) => row.station_id)).toEqual(['vic:near', 'vic:far']);
  });
});

describe('search normalisation', () => {
  it('collapses whitespace and ignores case', () => {
    expect(normaliseSearchText('  Coffs   Harbour ')).toBe('coffs harbour');
    expect(matchesSearch(station({ suburb: 'Coffs Harbour' }), 'coffs   HARBOUR')).toBe(true);
  });
});

describe('data shape helpers', () => {
  it('finds a price by fuel type', () => {
    expect(priceForFuel(stations[1], 'P95')?.price_cpl).toBe(205.5);
    expect(priceForFuel(stations[1], 'DL')).toBeUndefined();
  });

  it('parses the slim postcode CSV', () => {
    const rows = parsePostcodesCsv(
      'postcode,locality,state,lat,lon\n3000,Melbourne,VIC,-37.8136,144.9631\n2640,Albury,NSW,-36.0805,146.9165\n',
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ postcode: '3000', locality: 'Melbourne', state: 'VIC' });
    expect(findLocality(rows, 'Mel')).toBeNull();
  });

  it('finds an exact postcode and returns null otherwise', () => {
    const rows = parsePostcodesCsv(
      'postcode,locality,state,lat,lon\n3000,Melbourne,VIC,-37.8136,144.9631\n',
    );
    expect(findPostcode(rows, '3000')).toMatchObject({ locality: 'Melbourne' });
    expect(findPostcode(rows, '3001')).toBeNull();
  });
});

describe('freshnessColour', () => {
  const now = Date.parse('2026-12-15T08:00:00Z');
  const priced = (
    updatedAt: string | null,
    flags: Price['flags'] = [],
    isAvailable = true,
  ): Price => ({
    fuel_type: 'U91',
    price_cpl: 199.9,
    price_updated_at: updatedAt,
    outlier: false,
    flags,
    extras: { is_available: isAvailable },
  });

  it('is green under 24h, amber 24-48h, red beyond', () => {
    expect(freshnessColour(priced('2026-12-15T01:00:00Z'), now)).toBe('green');
    expect(freshnessColour(priced('2026-12-14T00:00:00Z'), now)).toBe('amber');
    expect(freshnessColour(priced('2026-12-12T00:00:00Z'), now)).toBe('red');
  });

  it('treats future timestamps as fresh', () => {
    expect(freshnessColour(priced('2026-12-16T00:00:00Z'), now)).toBe('green');
  });

  it('is red on the stale flag regardless of age', () => {
    expect(freshnessColour(priced('2026-12-15T07:00:00Z', ['stale']), now)).toBe('red');
  });

  it('is grey when unavailable, placeholder, or undefined', () => {
    expect(freshnessColour(priced('2026-12-15T07:00:00Z', [], false), now)).toBe('grey');
    expect(freshnessColour(priced('2026-12-15T07:00:00Z', ['placeholder']), now)).toBe(
      'grey',
    );
    expect(freshnessColour(undefined, now)).toBe('grey');
  });

  it('is amber when the timestamp is missing or unparseable', () => {
    expect(freshnessColour(priced(null), now)).toBe('amber');
  });
});
