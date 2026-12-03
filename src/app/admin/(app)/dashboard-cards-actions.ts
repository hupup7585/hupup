"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner, requireStaff } from "@/lib/auth";
import { getSettings, saveSetting } from "@/lib/settings";
import { DASHBOARD_CARDS, OPT_IN_CARDS, cardsByUser, dashboardPerUser } from "@/lib/dashboard-cards";

/** Dashboard, "Cards shown" box (Owner only): a ticked card shows; an unticked one is hidden. */
export async function saveDashboardCardsAction(form: FormData) {
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  // decided item A13 (Off): with per-user layouts on, the choice is kept for this person only, so anyone who may open
  // the Dashboard saves their own (no "Approve settings" tick needed: it changes nothing for anyone else)
  const own = dashboardPerUser(st) ? await myDashboardSaver() : null;
  const who = own ?? (await requireOwner("/admin"));
  const on = new Set(form.getAll("card").map(String));
  const off = Object.keys(DASHBOARD_CARDS).filter((k) => !on.has(k)).join("\n");
  const optIn = Object.keys(OPT_IN_CARDS).filter((k) => on.has(k)).join("\n");
  if (own && own.userId !== null) {
    await saveSetting("dashboardCardsByUser", JSON.stringify({ ...cardsByUser(st), [String(own.userId)]: { off, optIn } }), own.userId, "Dashboard, my cards shown");
  } else {
    await saveSetting("dashboardCardsOff", off, who.userId ?? null, "Dashboard, cards shown");
    await saveSetting("dashboardCardsOptIn", optIn, who.userId ?? null, "Dashboard, cards shown");
  }
  revalidatePath("/admin");
  redirect("/admin?cardsSaved=1");
}

/** A13: the signed-in person, when they may open the Dashboard (the Owner, or someone whose ticks include it). */
async function myDashboardSaver() {
  const s = await requireStaff(["owner", "secretary"]);
  if (s.role === "owner") return s;
  const { allowedSections } = await import("@/lib/staff-perms");
  const { sectionFor } = await import("@/lib/permissions");
  const sec = sectionFor("/admin");
  const mine = await allowedSections(s);
  return sec && mine?.includes(sec) ? s : null;
}
