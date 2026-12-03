/**
 * WB-38 (deep check website, Dec 2, 2026): extra download buttons in Admin, each a switch (off = today).
 *  - excel: All Orders gets a Download Excel button beside Download CSV (the same list as an Excel file).
 *  - sheets: every report on Reports gets a Google Sheets file (to upload with File > Import) and a link to open a new
 *    Google Sheet. No Google account link, key or paid service.
 */
const on = (v: unknown) => v === true || v === "on" || v === "true";
export function exportButtons(s: Record<string, unknown>): { excel: boolean; sheets: boolean } {
  return { excel: on(s.adminExportExcelOn), sheets: on(s.adminExportSheetsOn) };
}
