import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  defaultLocation,
  detectedAnchor,
  sameLocationQuery,
} from '../lib/location';

function stubTimezone(timeZone: string) {
  vi.spyOn(Intl, 'DateTimeFormat').mockReturnValue({
    resolvedOptions: () => ({ timeZone }),
  } as Intl.DateTimeFormat);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('detectedAnchor', () => {
  it('anchors the Sydney timezone family on Sydney', () => {
    for (const timeZone of ['Australia/Sydney', 'Australia/Broken_Hill', 'Australia/Lord_Howe']) {
      stubTimezone(timeZone);
      expect(detectedAnchor()).toMatchObject({ lat: -33.8688, lon: 151.2093, label: 'Sydney' });
      vi.restoreAllMocks();
    }
  });

  it('anchors the legacy Canberra alias on Canberra', () => {
    stubTimezone('Australia/Canberra');
    expect(detectedAnchor()).toMatchObject({ lat: -35.2809, lon: 149.13, label: 'Canberra' });
  });

  it('anchors Melbourne on the same point as the default', () => {
    stubTimezone('Australia/Melbourne');
    expect(detectedAnchor()).toBe(defaultLocation);
  });

  it('returns null for out-of-scope zones so the Melbourne default applies', () => {
    for (const timeZone of ['Australia/Perth', 'Australia/Brisbane', 'America/New_York', 'UTC']) {
      stubTimezone(timeZone);
      expect(detectedAnchor()).toBeNull();
      vi.restoreAllMocks();
    }
  });

  it('defaults to Melbourne', () => {
    expect(defaultLocation).toMatchObject({ lat: -37.8136, lon: 144.9631, label: 'Melbourne' });
  });
});

describe('sameLocationQuery', () => {
  it('matches the recorded location query ignoring case and padding', () => {
    expect(sameLocationQuery('  ALBURY ', 'albury')).toBe(true);
  });

  it('rejects a different or missing location query', () => {
    expect(sameLocationQuery('wodonga', 'albury')).toBe(false);
    expect(sameLocationQuery('albury', null)).toBe(false);
  });
});
