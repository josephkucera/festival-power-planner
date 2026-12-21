/** Parse a positive decimal number typed by a Czech user ("12,5" or "12.5"). */
export function parsePositiveNumber(input: string): number | null {
  const normalized = input.trim().replace(/\s+/g, '').replace(',', '.');
  if (!/^\d+(\.\d+)?$|^\.\d+$/.test(normalized)) {
    return null;
  }
  const value = Number(normalized);
  return value > 0 && Number.isFinite(value) ? value : null;
}

/** Parse a non-negative decimal number (0 allowed), e.g. "0", "0,5", "12.5". */
export function parseNonNegativeNumber(input: string): number | null {
  const normalized = input.trim().replace(/\s+/g, '').replace(',', '.');
  if (!/^\d+(\.\d+)?$|^\.\d+$/.test(normalized)) return null;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

const numberFormat = (digits: number) =>
  new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: digits });

/** Format a number for the Czech UI, e.g. 12,5. */
export function formatNumber(value: number, digits = 2): string {
  return numberFormat(digits).format(value);
}

/** Furniture size like "2 × 0,5 m", "Ø 0,8 m" or "Ø 1,2 × 0,8 m" (oval). */
export function formatSize(width: number, depth: number, round = false): string {
  if (round && width === depth) return `Ø ${formatNumber(width, 2)} m`;
  return `${round ? 'Ø ' : ''}${formatNumber(width, 2)} × ${formatNumber(depth, 2)} m`;
}

/** Parse cable pieces typed as "10+5", "10 + 5" or "25; 10" into lengths in m. */
export function parsePieces(input: string): number[] | null {
  const parts = input
    .split(/[+;]/)
    .map((p) => p.trim())
    .filter((p) => p !== '');
  if (parts.length === 0) return null;
  const values = parts.map(parsePositiveNumber);
  return values.every((v): v is number => v !== null) ? values : null;
}

/** "25 + 10 m" */
export function formatPieces(pieces: readonly number[]): string {
  return `${pieces.map((p) => formatNumber(p)).join(' + ')} m`;
}

/** Czech plural form: 1 chyba, 2–4 chyby, 0 or 5+ chyb. */
export function czPlural(n: number, one: string, few: string, many: string): string {
  if (n === 1) return one;
  if (n >= 2 && n <= 4) return few;
  return many;
}
