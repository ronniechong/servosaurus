export type PriceColour = 'green' | 'amber' | 'red' | 'grey';

export const priceColourHex: Record<PriceColour, string> = {
  green: '#15803d',
  amber: '#d97706',
  red: '#dc2626',
  grey: '#6b7280',
};

export function colourForPrice(price: number | null, visiblePrices: number[]): PriceColour {
  if (price == null || visiblePrices.length === 0) return 'grey';
  const sorted = [...visiblePrices].sort((a, b) => a - b);
  const cheaperCount = sorted.filter((candidate) => candidate < price).length;
  const percentile = cheaperCount / sorted.length;
  if (percentile < 1 / 3) return 'green';
  if (percentile < 2 / 3) return 'amber';
  return 'red';
}

export function coloursForStations<T extends { price: number | null }>(
  rows: T[],
): Map<T, PriceColour> {
  const visiblePrices = rows.flatMap((row) => (row.price == null ? [] : [row.price]));
  return new Map(rows.map((row) => [row, colourForPrice(row.price, visiblePrices)]));
}
