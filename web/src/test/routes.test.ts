import { describe, expect, it } from 'vitest';
import { parseOverlayPath, stationPath } from '../domain/routes';

describe('parseOverlayPath', () => {
  it('maps / to the base route', () => {
    expect(parseOverlayPath('/')).toEqual({
      listOpen: false,
      infoOpen: false,
      stationId: null,
      known: true,
    });
  });

  it('maps /list to an open list with no selection', () => {
    expect(parseOverlayPath('/list')).toEqual({
      listOpen: true,
      infoOpen: false,
      stationId: null,
      known: true,
    });
  });

  it('maps /list/<id> to an open list with a selection', () => {
    expect(parseOverlayPath('/list/abc-123')).toEqual({
      listOpen: true,
      infoOpen: false,
      stationId: 'abc-123',
      known: true,
    });
  });

  it('maps /station/<id> to a selection without the list', () => {
    expect(parseOverlayPath('/station/xyz')).toEqual({
      listOpen: false,
      infoOpen: false,
      stationId: 'xyz',
      known: true,
    });
  });

  it('maps /info to the attribution modal', () => {
    expect(parseOverlayPath('/info')).toEqual({
      listOpen: false,
      infoOpen: true,
      stationId: null,
      known: true,
    });
  });

  it('decodes percent-encoded station ids', () => {
    expect(parseOverlayPath('/station/a%20b').stationId).toBe('a b');
    expect(parseOverlayPath('/list/a%2Fb').stationId).toBe('a/b');
  });

  it.each([
    '/bogus',
    '/station',
    '/list/a/b',
    '/station/a/b',
    '/info/x',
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
