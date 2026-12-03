"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { getSettings, saveSetting } from "@/lib/settings";
import { DASHBOARD_CARDS, OPT_IN_CARDS, cardsByUser, dashboardPerUser } from "@/lib/dashboard-cards";

/** Dashboard, "Cards shown" box (Owner only): a ticked card shows; an unticked one is hidden. */
export async function saveDashboardCardsAction(form: FormData) {
  const owner = await requireOwner("/admin");
  const on = new Set(form.getAll("card").map(String));
  const off = Object.keys(DASHBOARD_CARDS).filter((k) => !on.has(k)).join("\n");
  const optIn = Object.keys(OPT_IN_CARDS).filter((k) => on.has(k)).join("\n");
  // decided item A13 (Off): with per-user layouts on, the choice is kept for this person only
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  if (dashboardPerUser(st) && owner.userId !== null) {
    await saveSetting("dashboardCardsByUser", JSON.stringify({ ...cardsByUser(st), [String(owner.userId)]: { off, optIn } }), owner.userId, "Dashboard, my cards shown");
  } else {
    await saveSetting("dashboardCardsOff", off, owner.userId ?? null, "Dashboard, cards shown");
    await saveSetting("dashboardCardsOptIn", optIn, owner.userId ?? null, "Dashboard, cards shown");
  }
  revalidatePath("/admin");
  redirect("/admin?cardsSaved=1");
}
