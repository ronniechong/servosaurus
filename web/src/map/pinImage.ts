import type { Map as MaplibreMap } from 'maplibre-gl';

// Drawn at 2x and registered with pixelRatio: 2, so px here halve on screen.
const FONT = '600 20px system-ui, sans-serif';
const PAD_X = 12;
const DOT_RADIUS = 5;
const DOT_GAP = 8;
const BOX_HEIGHT = 32;
const BOX_RADIUS = 8;
const LOGO_SIZE = 26;
const LOGO_GAP = 6;

export function pillKey(priceLabel: string, freshHex: string, logoId = ''): string {
  return `pill|${priceLabel}|${freshHex}|${logoId}`;
}

function drawPill(priceLabel: string, freshHex: string, logo?: HTMLImageElement): ImageData {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  ctx.font = FONT;
  const textWidth = ctx.measureText(priceLabel).width;
  const logoWidth = logo ? LOGO_SIZE + LOGO_GAP : 0;
  canvas.width = Math.ceil(PAD_X * 2 + logoWidth + textWidth + DOT_GAP + DOT_RADIUS * 2);
  canvas.height = BOX_HEIGHT;

  const ctx2 = canvas.getContext('2d')!;
  ctx2.font = FONT;
  ctx2.shadowColor = 'rgba(0, 0, 0, 0.3)';
  ctx2.shadowBlur = 6;
  ctx2.shadowOffsetY = 2;
  ctx2.fillStyle = '#ffffff';
  ctx2.beginPath();
  ctx2.roundRect(0, 0, canvas.width - 1, BOX_HEIGHT - 2, BOX_RADIUS);
  ctx2.fill();
  ctx2.shadowColor = 'transparent';

  if (logo) {
    ctx2.drawImage(logo, PAD_X, (BOX_HEIGHT - 2 - LOGO_SIZE) / 2, LOGO_SIZE, LOGO_SIZE);
  }

  ctx2.fillStyle = '#111827';
  ctx2.textBaseline = 'middle';
  ctx2.fillText(priceLabel, PAD_X + logoWidth, BOX_HEIGHT / 2 - 1);

  ctx2.fillStyle = freshHex;
  ctx2.beginPath();
  ctx2.arc(
    PAD_X + logoWidth + textWidth + DOT_GAP + DOT_RADIUS,
    BOX_HEIGHT / 2 - 1,
    DOT_RADIUS,
    0,
    Math.PI * 2,
  );
  ctx2.fill();

  return ctx2.getImageData(0, 0, canvas.width, canvas.height);
}

export function ensurePillImages(
  map: MaplibreMap,
  pills: ReadonlyArray<{ key: string; label: string; fresh: string; logo?: HTMLImageElement }>,
): void {
  for (const pill of pills) {
    if (map.hasImage(pill.key)) continue;
    map.addImage(pill.key, drawPill(pill.label, pill.fresh, pill.logo), { pixelRatio: 2 });
  }
}
