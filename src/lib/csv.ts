/**
 * CSV builder for spreadsheet apps configured for es-AR:
 *  - ";" separator, "," decimal separator, UTF-8 BOM.
 *  - Cells starting with = + - @ (and tab/CR) are prefixed with "'" to
 *    prevent CSV/formula injection when opened in Excel or Sheets.
 */
export type CsvValue = string | number | null | undefined;

export function csvCell(value: CsvValue): string {
  if (value === null || value === undefined) return "";
  let s = typeof value === "number" ? (Number.isFinite(value) ? String(Math.round(value * 1000) / 1000).replace(".", ",") : "") : String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[";\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function toCsv(headers: string[], rows: CsvValue[][]): string {
  const lines = [headers.map(csvCell).join(";"), ...rows.map((r) => r.map(csvCell).join(";"))];
  return `﻿${lines.join("\r\n")}\r\n`;
}
