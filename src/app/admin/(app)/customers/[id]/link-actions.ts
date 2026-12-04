"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { isDbId } from "@/lib/db-id";
import { msgQuery } from "@/lib/url-message";

/** New plan A480 (Dec 3, 2026): link two customer records (same family or business). Owner and Secretary; customerLinksOn. */
type L = typeof import("@/lib/order-more");
async function start(fd: FormData) {
  const s = await requireStaff(["owner", "secretary"]);
  const customerId = Number(fd.get("customerId"));
  if (!isDbId(customerId)) redirect("/admin/customers");
  const lib: L = await import("@/lib/order-more");
  const go = (m: string): never => redirect(`/admin/customers/${customerId}?${msgQuery(m, "lk")}#linked-customers`);
  if (!lib.customerLinksOn((await getSettings()) as unknown as Record<string, unknown>)) go("Linked customers are turned off in Settings.");
  const run = async (ok: string, fn: () => Promise<unknown>) => {
    let m = ok;
    try {
      await fn();
    } catch (e) {
      if (!(e instanceof lib.OrderMoreError)) throw e;
      m = `Not saved: ${e.message}`;
    }
    revalidatePath(`/admin/customers/${customerId}`);
    go(m);
  };
  return { lib, customerId, who: { userId: s.userId ?? null, role: s.role }, run };
}

export async function addCustomerLinkAction(fd: FormData) {
  const { lib, customerId, who, run } = await start(fd);
  const other = Number(fd.get("otherId"));
  // record: addLink writes staff_entries "ord_customer_link" and the auditLog rows "customer.link"
  await run("Linked.", async () => {
    if (!isDbId(other)) throw new lib.OrderMoreError("Type the other customer's number.");
    return lib.addLink(customerId, other, fd.get("label"), who);
  });
}
export async function removeCustomerLinkAction(fd: FormData) {
  const { lib, who, run } = await start(fd);
  const entryId = Number(fd.get("entryId"));
  // record: removeLink writes the auditLog rows "customer.link_removed"
  await run("Link removed (kept in the history).", async () => {
    if (!isDbId(entryId)) throw new lib.OrderMoreError("That link was not found.");
    return lib.removeLink(entryId, who);
  });
}
