import { describe, expect, it } from 'vitest';
import {
  requiredLength,
  selectCables,
  selectCablesWithOverride,
  type CableSelection,
} from '../src/domain/cableSelection';
import { standardLengthsFor } from '../src/domain/catalog';
import { defaultCatalog } from '../src/catalog';

const options = {
  maxPieces: defaultCatalog.settings.maxPiecesPerBranch,
  surplusInfoRatio: defaultCatalog.settings.surplusInfoRatio,
};
const lengths230 = standardLengthsFor(defaultCatalog, 230);
const lengths400 = standardLengthsFor(defaultCatalog, 400);

function pieces(selection: CableSelection): number[] {
  if (!selection.ok) throw new Error('expected a successful selection');
  return selection.pieces;
}

describe('requiredLength', () => {
  it('adds the default 10 % reserve', () => {
    expect(requiredLength(10, defaultCatalog.settings.lengthReserve)).toBeCloseTo(11);
  });

  it('works without reserve', () => {
    expect(requiredLength(7, 0)).toBe(7);
  });

  it('rejects negative inputs', () => {
    expect(() => requiredLength(-1, 0.1)).toThrow(RangeError);
    expect(() => requiredLength(5, -0.1)).toThrow(RangeError);
  });
});

describe('selectCables – 230 V (5, 10 m)', () => {
  it('3 m → 1× 5 m', () => {
    const result = selectCables(3, lengths230, options);
    expect(pieces(result)).toEqual([5]);
    expect(result).toMatchObject({ joined: false, surplus: 2 });
  });

  it('12 m → 10 + 5 m', () => {
    const result = selectCables(12, lengths230, options);
    expect(pieces(result)).toEqual([10, 5]);
    expect(result).toMatchObject({ joined: true, total: 15, surplus: 3 });
  });

  it('exact standard length needs no extra piece', () => {
    expect(pieces(selectCables(10, lengths230, options))).toEqual([10]);
  });
});

describe('selectCables – 400 V (10, 25 m)', () => {
  it('8 m → 1× 10 m', () => {
    expect(pieces(selectCables(8, lengths400, options))).toEqual([10]);
  });

  it('12 m → 1× 25 m (single piece wins despite surplus)', () => {
    const result = selectCables(12, lengths400, options);
    expect(pieces(result)).toEqual([25]);
    expect(result).toMatchObject({ joined: false });
  });

  it('32 m → 25 + 10 m', () => {
    const result = selectCables(32, lengths400, options);
    expect(pieces(result)).toEqual([25, 10]);
    expect(result).toMatchObject({ joined: true, total: 35 });
  });
});

describe('selectCables – large surplus info', () => {
  it('12 m at 400 V suggests joined 10 + 10 m as an alternative', () => {
    const result = selectCables(12, lengths400, options);
    expect(result.ok && result.joinedAlternative?.pieces).toEqual([10, 10]);
  });

  it('no alternative when the surplus ratio is below the threshold', () => {
    const result = selectCables(8, lengths400, options);
    expect(result.ok && result.joinedAlternative).toBeUndefined();
  });

  it('respects a configurable ratio', () => {
    const result = selectCables(12, lengths400, { ...options, surplusInfoRatio: 3 });
    expect(result.ok && result.joinedAlternative).toBeUndefined();
  });
});

describe('selectCables – limits and edge cases', () => {
  it('prefers fewer pieces over smaller surplus', () => {
    // 21 m at 230 V cannot be covered by 2 pieces (max 20 m) → 10 + 10 + 5.
    // 28 m at 400 V: 25 + 10 (2 pieces, 35 m) beats 10 + 10 + 10 (3 pieces, 30 m).
    expect(pieces(selectCables(21, lengths230, options))).toEqual([10, 10, 5]);
    expect(pieces(selectCables(28, lengths400, options))).toEqual([25, 10]);
  });

  it('fails when the length exceeds max pieces', () => {
    expect(selectCables(31, lengths230, options)).toEqual({
      ok: false,
      reason: 'too-long',
      required: 31,
    });
    expect(pieces(selectCables(31, lengths230, { ...options, maxPieces: 4 }))).toEqual([
      10, 10, 10, 5,
    ]);
  });

  it('tolerates floating-point noise from the reserve', () => {
    // 50/11 m route with 10 % reserve is exactly 5 m up to rounding.
    expect(pieces(selectCables(requiredLength(50 / 11, 0.1), lengths230, options))).toEqual([5]);
  });

  it('rejects invalid input', () => {
    expect(() => selectCables(0, lengths230, options)).toThrow(RangeError);
    expect(() => selectCables(5, [], options)).toThrow(RangeError);
    expect(() => selectCables(5, lengths230, { ...options, maxPieces: 0 })).toThrow(RangeError);
  });
});

describe('selectCablesWithOverride', () => {
  it('uses explicit pieces when given', () => {
    const result = selectCablesWithOverride(12, { pieces: [10, 10] }, lengths400, options);
    expect(result).toMatchObject({ ok: true, pieces: [10, 10], total: 20, manual: true });
  });

  it('uses an overridden required length for automatic selection', () => {
    const result = selectCablesWithOverride(12, { requiredLength: 4 }, lengths230, options);
    expect(result).toMatchObject({ ok: true, pieces: [5], manual: false });
  });

  it('falls back to the computed length without override', () => {
    expect(pieces(selectCablesWithOverride(3, undefined, lengths230, options))).toEqual([5]);
  });
});
