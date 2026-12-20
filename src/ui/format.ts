/** Parse a positive decimal number typed by a Czech user ("12,5" or "12.5"). */
export function parsePositiveNumber(input: string): number | null {
  const normalized = input.trim().replace(/\s+/g, '').replace(',', '.');
  if (!/^\d+(\.\d+)?$|^\.\d+$/.test(normalized)) {
    return null;
  }
  const value = Number(normalized);
  return value > 0 && Number.isFinite(value) ? value : null;
}

const numberFormat = (digits: number) =>
  new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: digits });

/** Format a number for the Czech UI, e.g. 12,5. */
export function formatNumber(value: number, digits = 2): string {
  return numberFormat(digits).format(value);
}
