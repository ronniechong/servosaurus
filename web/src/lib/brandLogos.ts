import brandsCsv from '../../../config/mappings/brands.csv?raw';

// The CSV can carry quoted fields with embedded commas (e.g. a source_key like
// "Charlton Tyre, Battery & Fuel"), so a naive split(',') is not safe here.
function splitCsvLine(line: string): string[] {
  const cols: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQuotes) {
      if (c === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      cols.push(cur);
      cur = '';
    } else {
      cur += c;
    }
  }
  cols.push(cur);
  return cols;
}

// canonical_brand -> logo filename, e.g. "Reddy Express" -> "reddy.svg"
const canonicalToLogo = new Map<string, string>();
for (const line of brandsCsv.trim().split('\n').slice(1)) {
  const cols = splitCsvLine(line);
  const canonical = cols[2];
  const logo = cols[4];
  if (canonical && logo) canonicalToLogo.set(canonical, logo);
}

export const BRAND_LOGO_FILES: string[] = [...new Set(canonicalToLogo.values())];

export function brandLogoImageId(file: string): string {
  return `brand-${file.replace(/\.svg$/, '')}`;
}

// Logo file for a station's canonical brand, or '' when unmapped.
export function brandLogoFileFor(brand: string): string {
  return canonicalToLogo.get(brand) ?? '';
}

// Map image id for a station's canonical brand, or '' when unmapped.
export function brandImageIdFor(brand: string): string {
  const file = brandLogoFileFor(brand);
  return file ? brandLogoImageId(file) : '';
}
