"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { OUTAGE_IMPORT_PATH, outageConfirm, outageDryRun, type LineResult } from "@/lib/outage-import";

export type ImportResult = { ok: false; message: string } | { ok: true; lines: LineResult[] };

/** CR-17: the dry run (nothing is saved). Owner only; refused while the switch outageImportOn is Off. */
export async function dryRunPaperOrdersAction(text: string): Promise<ImportResult> {
  const me = await requireOwner(OUTAGE_IMPORT_PATH);
  return outageDryRun(String(text ?? ""), { userId: me.userId ?? null, role: me.role, name: me.name ?? null });
}

/**
 * CR-17: books the lines that can be booked, through New Booking's own path (no payment, nothing sent to the customer).
 * Each order gets its own audit row; this adds one for the whole import.
 */
export async function confirmPaperOrdersAction(text: string): Promise<ImportResult> {
  const me = await requireOwner(OUTAGE_IMPORT_PATH);
  const r = await outageConfirm(String(text ?? ""), { userId: me.userId ?? null, role: me.role, name: me.name ?? null });
  if (r.ok) {
    const count = (v: LineResult["verdict"]) => r.lines.filter((l) => l.verdict === v).length;
    await db.insert(schema.auditLog).values({ userId: me.userId ?? null, action: "outage_import.confirmed", entityType: "orders", entityId: null, after: { booked: count("booked"), taken: count("taken"), bad: count("bad"), orders: r.lines.filter((l) => l.orderId).map((l) => l.orderId) } });
    revalidatePath("/admin", "layout");
  }
  return r;
}
