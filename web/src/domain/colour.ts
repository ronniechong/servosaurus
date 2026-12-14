export type PriceColour = 'green' | 'amber' | 'red' | 'grey';

export const priceColourHex: Record<PriceColour, string> = {
  green: '#15803d',
  amber: '#d97706',
  red: '#dc2626',
  grey: '#6b7280',
};

function cheaperCount(sortedPrices: number[], price: number): number {
  let low = 0;
  let high = sortedPrices.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (sortedPrices[middle] < price) low = middle + 1;
    else high = middle;
  }
  return low;
}

export function createPriceColourScale(
  visiblePrices: number[],
): (price: number | null) => PriceColour {
  const sorted = [...visiblePrices].sort((a, b) => a - b);
  return (price) => {
    if (price == null || sorted.length === 0) return 'grey';
    const percentile = cheaperCount(sorted, price) / sorted.length;
    if (percentile < 1 / 3) return 'green';
    if (percentile < 2 / 3) return 'amber';
    return 'red';
  };
}

export function colourForPrice(price: number | null, visiblePrices: number[]): PriceColour {
  return createPriceColourScale(visiblePrices)(price);
}

export function coloursForStations<T extends { price: number | null }>(
  rows: T[],
): Map<T, PriceColour> {
  const visiblePrices = rows.flatMap((row) => (row.price == null ? [] : [row.price]));
  return new Map(rows.map((row) => [row, colourForPrice(row.price, visiblePrices)]));
}
