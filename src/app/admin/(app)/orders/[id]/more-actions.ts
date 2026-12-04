"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { isDbId } from "@/lib/db-id";
import { msgQuery } from "@/lib/url-message";
import { orderPath } from "@/lib/order-path";

/** New plan A323 / A336 (Dec 3, 2026): an attention flag and the time To Be Decided on an order. Owner and Secretary; each checks its switch. */
type L = typeof import("@/lib/order-more");
async function start(fd: FormData, sw: (l: L, st: Record<string, unknown>) => boolean) {
  const me = await requireStaff(["owner", "secretary"]);
  const orderId = Number(fd.get("orderId") || 0);
  if (!isDbId(orderId)) redirect("/admin/orders");
  const lib = await import("@/lib/order-more");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const go = (m: string): never => redirect(`${orderPath(orderId)}?${msgQuery(m, "om")}#order-more`);
  if (!sw(lib, st)) go("This is turned off in Settings.");
  const run = async (fn: () => Promise<boolean>) => {
    let m = "Saved.";
    try {
      if (!(await fn())) m = "No change.";
    } catch (e) {
      if (!(e instanceof lib.OrderMoreError)) throw e;
      m = `Not saved: ${e.message}`;
    }
    revalidatePath(orderPath(orderId));
    revalidatePath("/admin/orders");
    go(m);
  };
  return { lib, st, orderId, who: { userId: me.userId ?? null, role: me.role }, run };
}

export async function setOrderFlagAction(fd: FormData) {
  const { lib, st, orderId, who, run } = await start(fd, (l, s) => l.leadFlagsOn(s));
  // record: setFlag writes staff_entries "ord_flag" and the auditLog row "order.flag"
  await run(() => lib.setFlag("order", orderId, String(fd.get("flag") ?? ""), st, who));
}
export async function setTbdAction(fd: FormData) {
  const { lib, orderId, who, run } = await start(fd, (l, s) => l.orderTbdOn(s));
  // record: setTbd writes staff_entries "ord_tbd" and the auditLog row "order.time_tbd"
  await run(() => lib.setTbd(orderId, { delivery: fd.get("delivery") === "1", pickup: fd.get("pickup") === "1" }, who));
}
