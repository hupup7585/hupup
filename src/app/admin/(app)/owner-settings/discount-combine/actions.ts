"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { msgQuery } from "@/lib/url-message";

const BACK = "/admin/owner-settings/discount-combine";

/** Settings > Offers > Discount Combining (Abraham, Dec 2, 2026, 12:10-12:11 AM). Owner only. */
export async function saveCombineAction(f: FormData) {
  const owner = await requireOwner("/admin/owner-settings/discount-combine");
  const { DISCOUNT_KEYS, parseCombine } = await import("@/lib/discount-combine");
  const raw = Object.fromEntries(DISCOUNT_KEYS.map((k) => [k, { combine: f.get(`${k}.combine`) === "yes", with: f.getAll(`${k}.with`).map(String) }]));
  // a "No" discount keeps no ticks (it always stands alone)
  const cfg = parseCombine(raw);
  for (const k of DISCOUNT_KEYS) if (!cfg[k].combine) cfg[k].with = [];
  const { getSettings, saveSetting } = await import("@/lib/settings");
  const { pageSaveTag } = await import("@/lib/page-undo");
  const { db, schema } = await import("@/lib/db");
  const before = (await getSettings()).discountCombine;
  await saveSetting("discountCombine", JSON.stringify(cfg), owner.userId, pageSaveTag("Discount Combining page"));
  // payments audit (rule R6): every change in Activity, with Undo below
  await db.insert(schema.auditLog).values({ userId: owner.userId, action: "settings.discount_combine", entityType: "settings", entityId: "discountCombine", before: { discountCombine: before }, after: { discountCombine: cfg } });
  revalidatePath(BACK);
  redirect(`${BACK}?${msgQuery("Saved. New prices follow these rules.", "ok")}`);
}

/** Payments audit (rule R6): undo the last change on this page. Owner only; logged in Activity. */
export async function undoCombineAction() {
  const owner = await requireOwner("/admin/owner-settings/discount-combine");
  const { undoLastPageChange, UndoError } = await import("@/lib/page-undo");
  const { db, schema } = await import("@/lib/db");
  let keys: string[] = [];
  try {
    keys = await undoLastPageChange(["discountCombine"], owner.userId);
  } catch (e) {
    if (e instanceof UndoError) redirect(`${BACK}?${msgQuery(e.message, "err")}`);
    throw e;
  }
  await db.insert(schema.auditLog).values({ userId: owner.userId, action: "settings.discount_combine_undo", entityType: "settings", entityId: "discountCombine", before: null, after: { undone: keys } });
  revalidatePath(BACK);
  redirect(`${BACK}?${msgQuery("The last change was undone. Press again to step back one more.", "ok")}`);
}
