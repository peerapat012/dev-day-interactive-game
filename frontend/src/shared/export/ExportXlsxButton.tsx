"use client";

import { useState } from "react";
import type { ExportSheet } from "@/lib/exportSheets";
import { downloadXlsx } from "@/shared/export/downloadXlsx";
import { toast } from "@/shared/feedback/toastStore";
import { Button } from "@/shared/ui/Button";

/** Builds the sheets on click (they may need a fetch) and downloads one .xlsx file. */
export function ExportXlsxButton({
  fileName,
  buildSheets,
  disabled,
  className = "",
}: {
  fileName: () => string;
  buildSheets: () => ExportSheet[] | Promise<ExportSheet[]>;
  disabled?: boolean;
  className?: string;
}) {
  const [exporting, setExporting] = useState(false);

  async function handleExport() {
    setExporting(true);
    try {
      await downloadXlsx(fileName(), await buildSheets());
    } catch (err) {
      console.error("[export] xlsx failed:", err);
      toast.error(err instanceof Error ? err.message : "Could not create the Excel file.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <Button
      type="button"
      variant="ghost"
      onClick={() => void handleExport()}
      disabled={disabled || exporting}
      className={className}
    >
      {exporting ? "Exporting…" : "Export Excel"}
    </Button>
  );
}
