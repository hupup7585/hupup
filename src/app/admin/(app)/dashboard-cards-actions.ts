"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { saveSetting } from "@/lib/settings";
import { DASHBOARD_CARDS, OPT_IN_CARDS } from "@/lib/dashboard-cards";

/** Dashboard, "Cards shown" box (Owner only): a ticked card shows; an unticked one is hidden. */
export async function saveDashboardCardsAction(form: FormData) {
  const owner = await requireOwner("/admin");
  const on = new Set(form.getAll("card").map(String));
  await saveSetting("dashboardCardsOff", Object.keys(DASHBOARD_CARDS).filter((k) => !on.has(k)).join("\n"), owner.userId ?? null, "Dashboard, cards shown");
  await saveSetting("dashboardCardsOptIn", Object.keys(OPT_IN_CARDS).filter((k) => on.has(k)).join("\n"), owner.userId ?? null, "Dashboard, cards shown");
  revalidatePath("/admin");
  redirect("/admin?cardsSaved=1");
}
