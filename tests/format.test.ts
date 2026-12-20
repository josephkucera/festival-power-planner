import { describe, expect, it } from 'vitest';
import {
  czPlural,
  parseNonNegativeNumber,
  parsePieces,
  parsePositiveNumber,
} from '../src/ui/format';

describe('parsePositiveNumber', () => {
  it('accepts decimal comma and point', () => {
    expect(parsePositiveNumber('12,5')).toBe(12.5);
    expect(parsePositiveNumber(' 12.5 ')).toBe(12.5);
    expect(parsePositiveNumber('1 250')).toBe(1250);
    expect(parsePositiveNumber('7')).toBe(7);
  });

  it('rejects invalid or non-positive input', () => {
    for (const input of ['', 'abc', '0', '-3', '1,2,3', '12m']) {
      expect(parsePositiveNumber(input)).toBeNull();
    }
  });
});

describe('parsePieces', () => {
  it('parses piece lists', () => {
    expect(parsePieces('10+5')).toEqual([10, 5]);
    expect(parsePieces(' 25 ; 10,5 ')).toEqual([25, 10.5]);
  });

  it('rejects invalid lists', () => {
    for (const input of ['', '+', '10+x', '10+-5']) {
      expect(parsePieces(input)).toBeNull();
    }
  });
});

describe('czPlural', () => {
  it('picks the Czech plural form', () => {
    expect([0, 1, 2, 4, 5, 11].map((n) => czPlural(n, 'chyba', 'chyby', 'chyb'))).toEqual([
      'chyb',
      'chyba',
      'chyby',
      'chyby',
      'chyb',
      'chyb',
    ]);
  });
});

describe('parseNonNegativeNumber', () => {
  it('accepts zero and decimals, rejects negatives and text', () => {
    expect(parseNonNegativeNumber('0')).toBe(0);
    expect(parseNonNegativeNumber(' 0,25 ')).toBe(0.25);
    expect(parseNonNegativeNumber('-1')).toBeNull();
    expect(parseNonNegativeNumber('abc')).toBeNull();
  });
});
