"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { msgQuery } from "@/lib/url-message";
import { requireOwner } from "@/lib/auth";
import { getSettings, saveSetting } from "@/lib/settings";
import { MENU_RECORDINGS, menuOrder, setMenuOrder, type MenuId } from "@/lib/ivr/menu-order";

/** Owner only: move one recording of a menu up or down, or put the menu back in its first order. */
export async function moveMenuPartAction(form: FormData) {
  const owner = await requireOwner("/admin/phone/menu-order");
  const menu = String(form.get("menu") ?? "") as MenuId;
  if (!(menu in MENU_RECORDINGS)) return redirect("/admin/phone/menu-order");
  const s = await getSettings();
  if (form.get("reset") === "1") {
    await saveSetting("menuOrders", setMenuOrder(menu, [...MENU_RECORDINGS[menu].keys], s.menuOrders), owner.userId);
  } else {
    const order: string[] = menuOrder(menu, s.menuOrders);
    const i = order.indexOf(String(form.get("part") ?? ""));
    const j = form.get("dir") === "up" ? i - 1 : i + 1;
    if (i >= 0 && j >= 0 && j < order.length) {
      [order[i], order[j]] = [order[j], order[i]];
      await saveSetting("menuOrders", setMenuOrder(menu, order, s.menuOrders), owner.userId);
    }
  }
  revalidatePath("/admin/phone/menu-order");
  // Phone audit 19 (Nov 24, 2026): the Owner sees that the new order saved
  redirect(`/admin/phone/menu-order?${msgQuery(form.get("reset") === "1" ? "Saved: back to the first order." : "Saved. The phone plays the new order now.")}`);
}
