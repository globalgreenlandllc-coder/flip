"use client";

import { Icon } from "@/components/ui/icon";

/**
 * Take the deal away (Deal Studio, 2026-11-28): the deal as a JSON file (lib/api/deal-export.ts: the numbers on the
 * screen and their honesty marks, no photos), and the browser's own Print, which the print styles lay out as a report
 * (app/globals.css, "Print").
 */
export function ExportControls({ build, fileName }: { build: () => unknown; fileName: () => string }) {
  const download = () => {
    const blob = new Blob([JSON.stringify(build(), null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName();
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
  };
  return (
    <div className="flex flex-wrap items-center gap-2 print:hidden" data-export-controls>
      <button type="button" className="btn-secondary px-3 py-2 text-sm" onClick={download} data-export-json>
        <Icon name="download" className="h-4 w-4" />
        Export
      </button>
      <button type="button" className="btn-secondary px-3 py-2 text-sm" onClick={() => window.print()} data-print>
        <Icon name="file" className="h-4 w-4" />
        Print
      </button>
    </div>
  );
}
