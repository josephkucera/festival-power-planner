/** CSV helpers for Czech spreadsheet apps: semicolon separator, decimal comma. */

export const csvNumber = (n: number) => String(n).replace('.', ',');

function csvCell(value: string): string {
  return /[;"\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** CSV document with a UTF-8 BOM and CRLF lines. */
export function toCsv(rows: readonly (readonly string[])[]): string {
  return '\uFEFF' + rows.map((r) => r.map(csvCell).join(';')).join('\r\n') + '\r\n';
}
