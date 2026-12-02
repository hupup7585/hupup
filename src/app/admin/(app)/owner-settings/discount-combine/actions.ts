"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { msgQuery } from "@/lib/url-message";

const BACK = "/admin/owner-settings/discount-combine";

/** Settings > Offers > Discount Combining (Abraham, Dec 2, 2026, 12:10-12:11 AM). Owner only. */
export async function saveCombineAction(f: FormData) {
  const owner = await requireOwner();
  const { DISCOUNT_KEYS, parseCombine } = await import("@/lib/discount-combine");
  const raw = Object.fromEntries(DISCOUNT_KEYS.map((k) => [k, { combine: f.get(`${k}.combine`) === "yes", with: f.getAll(`${k}.with`).map(String) }]));
  // a "No" discount keeps no ticks (it always stands alone)
  const cfg = parseCombine(raw);
  for (const k of DISCOUNT_KEYS) if (!cfg[k].combine) cfg[k].with = [];
  const { saveSetting } = await import("@/lib/settings");
  await saveSetting("discountCombine", JSON.stringify(cfg), owner.userId, "Discount Combining page");
  revalidatePath(BACK);
  redirect(`${BACK}?${msgQuery("Saved. New prices follow these rules.", "ok")}`);
}
