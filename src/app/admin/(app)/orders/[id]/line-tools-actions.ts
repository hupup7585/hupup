"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { isDbId } from "@/lib/db-id";
import { msgQuery } from "@/lib/url-message";
import { orderPath } from "@/lib/order-path";

/** New plan A301 / A303 (Dec 3, 2026): the order page's Line Tools box (serviceToItemOn, pullOnlyOn; both Off). */
type Lib = typeof import("@/lib/order-line-tools");
async function start(fd: FormData, sw: (l: Lib, st: Record<string, unknown>) => boolean) {
  const me = await requireStaff(["owner", "secretary"]);
  const id = Number(fd.get("orderId"));
  if (!isDbId(id)) redirect("/admin/orders");
  const lib = await import("@/lib/order-line-tools");
  const back = (m: string): never => redirect(`${orderPath(id)}?${msgQuery(m, "lt")}#line-tools`);
  if (!sw(lib, (await getSettings()) as unknown as Record<string, unknown>)) back("This is turned off in Settings.");
  const who = { userId: me.userId ?? null, role: me.role };
  const run = async (ok: string, fn: () => Promise<unknown>) => {
    let m = ok;
    try {
      await fn();
    } catch (e) {
      if (!(e instanceof lib.LineToolError)) throw e;
      m = `Not saved: ${e.message}`;
    }
    revalidatePath(orderPath(id));
    back(m);
  };
  return { id, lib, who, back, run };
}

export async function makeItemAction(fd: FormData) {
  const { lib, who, back, run } = await start(fd, (l, s) => l.serviceToItemOn(s));
  const serviceId = Number(fd.get("serviceId"));
  const categoryId = Number(fd.get("categoryId"));
  if (!isDbId(serviceId) || !isDbId(categoryId)) back("Choose a line and a category.");
  // record: makeItemFromService writes the auditLog row "catalog.item_from_line"
  await run("Added to Catalog, turned off. Turn it on in Catalog when it is ready.", () => lib.makeItemFromService(serviceId, categoryId, who));
}

export async function addPullOnlyAction(fd: FormData) {
  const { id, lib, who, run } = await start(fd, (l, s) => l.pullOnlyOn(s));
  // record: addPullOnly writes the auditLog row "order.pull_only"
  await run("Added to the things to bring.", () => lib.addPullOnly(id, fd.get("name"), fd.get("qty"), who));
}

export async function removePullOnlyAction(fd: FormData) {
  const { id, lib, who, back, run } = await start(fd, (l, s) => l.pullOnlyOn(s));
  const entryId = Number(fd.get("entryId"));
  if (!isDbId(entryId)) back("Not found.");
  // record: removePullOnly writes the auditLog row "order.pull_only" (taken off, never deleted)
  await run("Taken off the things to bring.", () => lib.removePullOnly(entryId, id, who));
}
