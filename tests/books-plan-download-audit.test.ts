import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/*
 * Website-First p9 (Books plan B1, N9; Dec 3, 2026): every Books export and download leaves a line in the Activity log
 * (who, what, dates). The report export already did (D23); the receipt files, print views, statements, year-end
 * package and files backup do too. Logging never stops a download.
 */
const PLACES: Record<string, RegExp> = {
  "src/app/api/admin/books/export/route.ts": /logExport\(s\.userId, `books:\$\{report\}`/,
  "src/app/api/admin/books/year-end/route.ts": /bookAudit\(s\.userId, "export", "report", "year-end"/,
  "src/app/api/admin/books/files-backup/route.ts": /bookAudit\(s\.userId, "export", "files_backup"/,
  "src/app/admin/(app)/bookkeeping/files/[id]/route.ts": /logExport\(s\.userId, `books:file:/,
  "src/app/admin/(app)/bookkeeping/print/page.tsx": /logExport\(s\.userId, `books:print:/,
  "src/app/admin/(app)/bookkeeping/statement/page.tsx": /logExport\(s\.userId, "books:statement"/,
};

describe("Books plan B1: every Books download is logged", () => {
  for (const [file, re] of Object.entries(PLACES))
    it(file, () => {
      const src = readFileSync(file, "utf8");
      expect(src).toMatch(re);
      // logged only after the permission check
      expect(src.indexOf("Not allowed") === -1 || src.indexOf("Not allowed") < src.search(re)).toBe(true);
    });
  it("a failure to log never stops the download", () => {
    expect(readFileSync("src/lib/export-audit.ts", "utf8")).toMatch(/\.catch\(\(\) => null\)/);
  });
});
