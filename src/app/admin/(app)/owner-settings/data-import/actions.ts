"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { DATA_IMPORT_PATH, runDataImport, type ImportKind, type ImportLine } from "@/lib/data-import";

export type DataImportResult = { ok: false; message: string } | { ok: true; lines: ImportLine[] };

/** Main proof 4, A836: the dry run (nothing is saved). Owner only; refused while dataImportOn is Off. */
export async function dryRunDataImportAction(kind: ImportKind, text: string): Promise<DataImportResult> {
  const me = await requireOwner(DATA_IMPORT_PATH);
  return runDataImport(kind, String(text ?? ""), { userId: me.userId ?? null, role: me.role }, false);
}

/** Main proof 4, A836: adds the lines marked Would Add. record: runDataImport writes the auditLog row "data_import.<kind>". */
export async function confirmDataImportAction(kind: ImportKind, text: string): Promise<DataImportResult> {
  const me = await requireOwner(DATA_IMPORT_PATH);
  const r = await runDataImport(kind, String(text ?? ""), { userId: me.userId ?? null, role: me.role }, true);
  if (r.ok) revalidatePath("/admin", "layout");
  return r;
}
