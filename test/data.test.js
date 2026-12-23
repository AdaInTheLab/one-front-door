import { describe, expect, test } from 'bun:test';
import { lookup, resolveDataTokens, resolveDataDeep } from '../src/lib/data.js';

const data = {
  venue: { name: 'Hall & Garden', rooms: ['Main hall', 'Annexe'] },
  next: { date: '16 January', places: 2, open: true },
};

describe('lookup', () => {
  test('follows a dotted path, into lists too', () => {
    expect(lookup(data, 'venue.name')).toBe('Hall & Garden');
    expect(lookup(data, 'venue.rooms.1')).toBe('Annexe');
  });

  test('returns undefined for anything missing', () => {
    expect(lookup(data, 'venue.postcode')).toBeUndefined();
    expect(lookup(data, 'next.date.year')).toBeUndefined();
    expect(lookup(undefined, 'venue')).toBeUndefined();
    expect(lookup(data, 'constructor')).toBeUndefined();
  });
});

describe('::data tokens in text', () => {
  test('are replaced with the value', () => {
    expect(resolveDataTokens('On ::data[next.date], ::data[next.places] places.', data))
      .toBe('On 16 January, 2 places.');
  });

  test('are escaped when the text is on its way to HTML', () => {
    expect(resolveDataTokens('At ::data[venue.name]', data, { escape: true })).toBe('At Hall &amp; Garden');
    expect(resolveDataTokens('At ::data[venue.name]', data)).toBe('At Hall & Garden');
  });

  test('a token that points at nothing is an error that says what is nearby', () => {
    expect(() => resolveDataTokens('On ::data[next.dat]', data))
      .toThrow(/::data\[next\.dat\] points at nothing.*Closest keys: next\.date, next\.places/);
  });

  test('a token with no site data at all says so', () => {
    expect(() => resolveDataTokens('On ::data[next.date]', {})).toThrow(/no `data` to read from/);
    expect(() => resolveDataTokens('On ::data[next.date]', undefined)).toThrow(/no `data` to read from/);
  });

  test('a token that points at a list is an error that suggests a room', () => {
    expect(() => resolveDataTokens('::data[venue.rooms]', data)).toThrow(/a list.*each="venue\.rooms"/);
  });

  test('text without tokens is returned untouched', () => {
    expect(resolveDataTokens('Plain :: text [x]', data)).toBe('Plain :: text [x]');
  });
});

describe('::data tokens in frontmatter', () => {
  test('are resolved in nested strings, unescaped', () => {
    expect(resolveDataDeep({ purpose: 'Visit ::data[venue.name]', jsonld: { name: ['::data[next.date]'] } }, data))
      .toEqual({ purpose: 'Visit Hall & Garden', jsonld: { name: ['16 January'] } });
  });

  test('a string that is only a token takes the value whole, whatever its type', () => {
    expect(resolveDataDeep({ a: '::data[venue]', b: '::data[next.places]', c: '::data[next.open]' }, data))
      .toEqual({ a: data.venue, b: 2, c: true });
  });

  test('leaves other values alone', () => {
    const when = new Date('2027-01-16');
    expect(resolveDataDeep({ n: 3, ok: false, when, none: null }, data)).toEqual({ n: 3, ok: false, when, none: null });
  });

  test('a missing value is an error', () => {
    expect(() => resolveDataDeep({ jsonld: { startDate: '::data[next.start]' } }, data)).toThrow(/next\.start/);
  });
});
