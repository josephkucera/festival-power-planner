import type { CableOverride } from './model';

/** Tolerance for floating-point length comparisons, in m. */
const EPSILON = 1e-9;

/** Required cable length in m: route length × (1 + reserve). */
export function requiredLength(routeLength: number, reserve: number): number {
  if (!Number.isFinite(routeLength) || routeLength < 0) {
    throw new RangeError(`Route length must be a non-negative number, got ${routeLength}`);
  }
  if (!Number.isFinite(reserve) || reserve < 0) {
    throw new RangeError(`Reserve must be a non-negative number, got ${reserve}`);
  }
  return routeLength * (1 + reserve);
}

export interface SelectionOptions {
  /** Maximum number of pieces joined in one branch. */
  maxPieces: number;
  /** Total/required ratio from which a joined alternative is suggested. */
  surplusInfoRatio: number;
}

export interface Combination {
  /** Piece lengths in m, longest first. */
  pieces: number[];
  total: number;
  surplus: number;
}

export type CableSelection =
  | (Combination & {
      ok: true;
      /** More than one piece, i.e. the branch contains joints. */
      joined: boolean;
      /** Set if the surplus is large and a cheaper joined alternative exists (info only). */
      joinedAlternative?: Combination;
      /** Selection comes from a manual override. */
      manual: boolean;
    })
  | { ok: false; reason: 'too-long'; required: number };

function sortedUniqueLengths(lengths: readonly number[]): number[] {
  const valid = lengths.filter((l) => Number.isFinite(l) && l > 0);
  if (valid.length === 0) {
    throw new RangeError('At least one positive standard length is required');
  }
  return [...new Set(valid)].sort((a, b) => a - b);
}

function combination(pieces: number[], required: number): Combination {
  const sorted = [...pieces].sort((a, b) => b - a);
  const total = sorted.reduce((sum, l) => sum + l, 0);
  return { pieces: sorted, total, surplus: total - required };
}

/** All multisets of `count` lengths (lengths ascending, output non-decreasing). */
function* multisets(lengths: readonly number[], count: number, start = 0): Generator<number[]> {
  if (count === 0) {
    yield [];
    return;
  }
  for (const [i, length] of lengths.entries()) {
    if (i < start) continue;
    for (const rest of multisets(lengths, count - 1, i)) {
      yield [length, ...rest];
    }
  }
}

/** Best combination of exactly `count` pieces covering `required` (minimum total), if any. */
function bestOfCount(
  lengths: readonly number[],
  count: number,
  required: number,
): Combination | undefined {
  let best: Combination | undefined;
  for (const pieces of multisets(lengths, count)) {
    const candidate = combination(pieces, required);
    if (candidate.total + EPSILON >= required && (!best || candidate.total < best.total)) {
      best = candidate;
    }
  }
  return best;
}

/** Joined alternative (2..maxPieces pieces) with the smallest total, then fewest pieces. */
function bestJoined(
  lengths: readonly number[],
  required: number,
  maxPieces: number,
): Combination | undefined {
  let best: Combination | undefined;
  for (let count = 2; count <= maxPieces; count++) {
    const candidate = bestOfCount(lengths, count, required);
    if (candidate && (!best || candidate.total < best.total - EPSILON)) {
      best = candidate;
    }
  }
  return best;
}

/**
 * Choose pre-made cable pieces for a required length (reserve already included).
 * 1) The shortest single piece that suffices always wins, even with a large surplus.
 * 2) Otherwise the combination with the fewest pieces, then the smallest surplus.
 * If the surplus ratio is at least `surplusInfoRatio`, a shorter joined alternative is attached
 * as information.
 */
export function selectCables(
  required: number,
  standardLengths: readonly number[],
  options: SelectionOptions,
): CableSelection {
  if (!Number.isFinite(required) || required <= 0) {
    throw new RangeError(`Required length must be positive, got ${required}`);
  }
  if (!Number.isInteger(options.maxPieces) || options.maxPieces < 1) {
    throw new RangeError(`maxPieces must be a positive integer, got ${options.maxPieces}`);
  }
  const lengths = sortedUniqueLengths(standardLengths);

  const single = lengths.find((l) => l + EPSILON >= required);
  if (single !== undefined) {
    const chosen = combination([single], required);
    const result: CableSelection = { ok: true, ...chosen, joined: false, manual: false };
    if (chosen.total / required >= options.surplusInfoRatio) {
      const alternative = bestJoined(lengths, required, options.maxPieces);
      if (alternative && alternative.total < chosen.total - EPSILON) {
        result.joinedAlternative = alternative;
      }
    }
    return result;
  }

  for (let count = 2; count <= options.maxPieces; count++) {
    const best = bestOfCount(lengths, count, required);
    if (best) {
      return { ok: true, ...best, joined: true, manual: false };
    }
  }
  return { ok: false, reason: 'too-long', required };
}

/**
 * Apply a manual override: explicit pieces win; otherwise an overridden required length is used
 * for the automatic selection.
 */
export function selectCablesWithOverride(
  computedRequired: number,
  override: CableOverride | undefined,
  standardLengths: readonly number[],
  options: SelectionOptions,
): CableSelection {
  const required = override?.requiredLength ?? computedRequired;
  if (override?.pieces && override.pieces.length > 0) {
    if (override.pieces.some((l) => !Number.isFinite(l) || l <= 0)) {
      throw new RangeError('Override pieces must be positive lengths');
    }
    const chosen = combination(override.pieces, required);
    return { ok: true, ...chosen, joined: chosen.pieces.length > 1, manual: true };
  }
  return selectCables(required, standardLengths, options);
}
