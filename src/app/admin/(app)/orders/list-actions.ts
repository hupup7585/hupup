"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { isDbId } from "@/lib/db-id";
import { msgQuery } from "@/lib/url-message";

/** New plan A347 saved views and A349 bulk actions on the Orders list (switches ordersSavedViewsOn, ordersBulkOn, Off). */
const st = async () => (await getSettings()) as unknown as Record<string, unknown>;
const back = (query: string, m: string): never => redirect(`/admin/orders?${query ? `${query}&` : ""}${msgQuery(m, "lm")}`);

export async function saveViewAction(fd: FormData) {
  const me = await requireStaff(["owner", "secretary"]);
  const L = await import("@/lib/orders-list-views");
  const query = L.cleanViewQuery(String(fd.get("query") ?? ""));
  if (!L.ordersSavedViewsOn(await st()) || !me.userId) back(query, "Saved views are turned off in Settings.");
  let m = "View saved. It is under Saved Views.";
  try {
    // record: saveView writes the auditLog row "orders.view_save"
    await L.saveView(me.userId!, fd.get("name"), query);
  } catch (e) {
    if (!(e instanceof L.ViewError)) throw e;
    m = `Not saved: ${e.message}`;
  }
  revalidatePath("/admin/orders");
  back(query, m);
}

export async function removeViewAction(fd: FormData) {
  const me = await requireStaff(["owner", "secretary"]);
  const id = Number(fd.get("id"));
  if (!isDbId(id)) redirect("/admin/orders");
  const L = await import("@/lib/orders-list-views");
  if (!L.ordersSavedViewsOn(await st()) || !me.userId) back("", "Saved views are turned off in Settings.");
  // record: removeView writes the auditLog row "orders.view_remove" (taken off the list, never deleted)
  const done = await L.removeView(me.userId!, id);
  revalidatePath("/admin/orders");
  back("", done ? "View taken off the list." : "That view was already off the list.");
}

/** A349: add the same team note or to-do to every ticked order. Nothing about money, status or the customer changes. */
export async function bulkAction(fd: FormData) {
  const me = await requireStaff(["owner", "secretary"]);
  const L = await import("@/lib/orders-list-views");
  const X = await import("@/lib/order-extras");
  const s = await st();
  const query = L.cleanViewQuery(String(fd.get("query") ?? ""));
  if (!L.ordersBulkOn(s)) back(query, "Bulk actions are turned off in Settings.");
  const ids = await L.existingOrderIds(L.parseIds(fd.getAll("ids")));
  if (!ids.length) back(query, "Tick at least one order first.");
  const op = String(fd.get("op") ?? "");
  const text = fd.get("text");
  if (op === "note" && !X.orderThreadOn(s)) back(query, "Team notes are turned off in Settings.");
  if (op === "todo" && !X.orderChecklistOn(s)) back(query, "The order checklist is turned off in Settings.");
  if (op !== "note" && op !== "todo") back(query, "Choose what to do.");
  let done = 0;
  try {
    for (const id of ids) {
      // record: addThreadNote / addCheck write the auditLog rows "order.thread_note" / "order.checklist", one per order
      if (op === "note") await X.addThreadNote(id, text, { userId: me.userId ?? null });
      else await X.addCheck(id, text, fd.get("color"), { userId: me.userId ?? null });
      done++;
    }
  } catch (e) {
    if (!(e instanceof X.ExtrasError)) throw e;
    back(query, `Stopped after ${done} of ${ids.length}: ${e.message}`);
  }
  revalidatePath("/admin/orders");
  back(query, `Added to ${done} ${done === 1 ? "order" : "orders"}.`);
}
