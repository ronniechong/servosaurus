import { describe, expect, it } from 'vitest';
import { brandImageIdFor, brandLogoImageId, BRAND_LOGO_FILES } from '../lib/brandLogos';

describe('brandLogos', () => {
  it('maps canonical brands to logo image ids', () => {
    expect(brandImageIdFor('BP')).toBe('brand-bp');
    expect(brandImageIdFor('Reddy Express')).toBe('brand-reddy');
    expect(brandImageIdFor('7-Eleven')).toBe('brand-7eleven');
    expect(brandImageIdFor('EG Ampol')).toBe('brand-eg-ampol');
  });

  it('returns empty string for unmapped brands', () => {
    expect(brandImageIdFor('Budget')).toBe('');
    expect(brandImageIdFor('Independent')).toBe('');
    expect(brandImageIdFor('No Such Brand')).toBe('');
  });

  it('derives image ids from logo filenames', () => {
    expect(brandLogoImageId('bp.svg')).toBe('brand-bp');
    expect(brandLogoImageId('eg-ampol.svg')).toBe('brand-eg-ampol');
  });

  it('keeps the logo file list unique and svg-only', () => {
    expect(new Set(BRAND_LOGO_FILES).size).toBe(BRAND_LOGO_FILES.length);
    for (const file of BRAND_LOGO_FILES) {
      expect(file).toMatch(/^[a-z0-9-]+\.svg$/);
    }
  });
});
