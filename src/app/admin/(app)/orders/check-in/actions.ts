"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { msgQuery } from "@/lib/url-message";

/** New plan A461 (Dec 3, 2026): Run Check-in (Owner only; both autoCheckInOn and autoCheckInMarkOn must be On). */
export async function runCheckInAction() {
  const me = await requireStaff(["owner"]);
  const L = await import("@/lib/order-more");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const go = (m: string): never => redirect(`/admin/orders/check-in?${msgQuery(m, "ci")}`);
  if (!L.autoCheckInMarkOn(st)) go("Mark Returned is turned off in Settings.");
  let m: string;
  try {
    // record: runCheckIn writes the auditLog row "order.auto_check_in" for each order (and its status history)
    const r = await L.runCheckIn(st, { userId: me.userId ?? null, role: me.role });
    m = `${r.done.length} marked Picked Up.${r.refused.length ? ` ${r.refused.length} not changed: ${r.refused.map((x) => x.message).join(" ")}` : ""}`;
  } catch (e) {
    if (!(e instanceof L.OrderMoreError)) throw e;
    m = `Not done: ${e.message}`;
  }
  revalidatePath("/admin/orders");
  revalidatePath("/admin/orders/check-in");
  go(m);
}
