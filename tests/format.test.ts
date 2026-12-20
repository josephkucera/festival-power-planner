import { describe, expect, it } from 'vitest';
import { parsePositiveNumber } from '../src/ui/format';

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
