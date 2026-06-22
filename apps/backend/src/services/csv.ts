/** Shared CSV helpers used by export endpoints. Kept tiny and dependency-free. */

/** Quote and escape a single CSV cell (RFC 4180 style). */
export function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

/** Join a row of values into an escaped CSV line. */
export function csvRow(values: unknown[]): string {
  return values.map(csvCell).join(',');
}
