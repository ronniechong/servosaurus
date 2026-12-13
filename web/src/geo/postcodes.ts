import type { StateCode } from '../data/types';
import type { Coordinates } from '../domain/distance';
import { normaliseSearchText } from '../domain/search';

export interface PostcodeRow extends Coordinates {
  postcode: string;
  locality: string;
  state: StateCode;
}

let postcodeRowsPromise: Promise<PostcodeRow[]> | null = null;

function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quoted && char === '"' && line[index + 1] === '"') {
      field += '"';
      index += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === ',' && !quoted) {
      fields.push(field);
      field = '';
    } else {
      field += char;
    }
  }
  fields.push(field);
  return fields;
}

export function parsePostcodesCsv(csv: string): PostcodeRow[] {
  return csv
    .trim()
    .split('\n')
    .slice(1)
    .map((line) => parseCsvLine(line))
    .flatMap(([postcode, locality, state, lat, lon]) => {
      const parsedLat = Number(lat);
      const parsedLon = Number(lon);
      if (!postcode || !locality || !Number.isFinite(parsedLat) || !Number.isFinite(parsedLon))
        return [];
      if (state !== 'NSW' && state !== 'ACT' && state !== 'VIC') return [];
      return [{ postcode, locality, state, lat: parsedLat, lon: parsedLon }];
    });
}

export function loadPostcodeRows(): Promise<PostcodeRow[]> {
  postcodeRowsPromise ??= fetch('/postcodes.csv')
    .then((response) => {
      if (!response.ok) throw new Error(`Could not load postcodes: ${response.status}`);
      return response.text();
    })
    .then(parsePostcodesCsv);
  return postcodeRowsPromise;
}

export function findPostcode(rows: PostcodeRow[], postcode: string): PostcodeRow | null {
  return rows.find((row) => row.postcode === postcode.trim()) ?? null;
}

export function findLocality(rows: PostcodeRow[], query: string): PostcodeRow | null {
  const normalised = normaliseSearchText(query);
  if (!normalised) return null;
  return (
    rows.find((row) => normaliseSearchText(row.locality) === normalised) ??
    rows.find((row) => normaliseSearchText(row.locality).startsWith(normalised)) ??
    null
  );
}
