import type { ExportSheet } from "@/lib/exportSheets";

const MIN_COLUMN_WIDTH = 8;
const MAX_COLUMN_WIDTH = 60;
const DATE_FORMAT = "yyyy-mm-dd hh:mm";

function cellLength(value: unknown): number {
  if (value instanceof Date) return DATE_FORMAT.length;
  return value === null || value === undefined ? 0 : String(value).length;
}

/** Fit each column to its longest cell, within limits, so the file opens readable. */
function columnWidths(sheet: ExportSheet): { width: number }[] {
  return sheet.header.map((title, col) => {
    const longest = Math.max(title.length, ...sheet.rows.map((row) => cellLength(row[col])));
    return { width: Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, longest + 2)) };
  });
}

/** Loaded on click only, so the xlsx writer stays out of the main bundle. */
export async function downloadXlsx(fileName: string, sheets: ExportSheet[]): Promise<void> {
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  await writeXlsxFile(
    sheets.map((sheet) => ({
      sheet: sheet.name,
      columns: columnWidths(sheet),
      dateFormat: DATE_FORMAT,
      data: [
        sheet.header.map((title) => ({ value: title, fontWeight: "bold" as const })),
        ...sheet.rows,
      ],
    })),
  ).toFile(fileName);
}
