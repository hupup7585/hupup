"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { MIN_LINK_HOLD_MINUTES, getSettings, saveSetting } from "@/lib/settings";

/** Owner: the two payment-link holds (Abraham, Nov 25, 2026: kept separate, phone 10 and Admin 25). Audited. */
export async function saveLinkHoldsAction(_prev: { ok?: boolean; message?: string } | null, form: FormData): Promise<{ ok?: boolean; message?: string }> {
  const owner = await requireOwner("/admin/settings");
  const phone = Math.floor(Number(form.get("phone")));
  const admin = Math.floor(Number(form.get("admin")));
  // Abraham, Dec 1, 2026, 4:51 PM ET: the lowest is 2 minutes (at 1 the phone would say "one minutes")
  if (!(phone >= MIN_LINK_HOLD_MINUTES && phone <= 240) || !(admin >= MIN_LINK_HOLD_MINUTES && admin <= 240)) return { ok: false, message: `Not saved. Each time must be a number of minutes from ${MIN_LINK_HOLD_MINUTES} to 240 (the lowest is ${MIN_LINK_HOLD_MINUTES} minutes).` };
  try {
    const s = await getSettings();
    // payments audit (rule R6): tagged, so "Undo the Last Change" below puts both back together
    const { pageSaveTag } = await import("@/lib/page-undo");
    const tag = pageSaveTag("Payment link holds");
    await saveSetting("phoneLinkHoldMinutes", String(phone), owner.userId, tag);
    await saveSetting("adminLinkHoldMinutes", String(admin), owner.userId, tag);
    await db.insert(schema.auditLog).values({ userId: owner.userId, action: "settings.link_holds_updated", entityType: "settings", entityId: "link_holds", before: { phone: s.phoneLinkHoldMinutes, admin: s.adminLinkHoldMinutes }, after: { phone, admin } });
    revalidatePath("/admin/settings");
    return { ok: true, message: "Saved" };
  } catch {
    return { ok: false, message: "Not saved. Please try again." };
  }
}

/** Owner: "Speed for spoken names" (Abraham, Nov 25, 2026, 12:36). 1.0 = normal, 1.1 = 10 percent faster. Audited. */
export async function saveNameSpeedAction(_prev: { ok?: boolean; message?: string } | null, form: FormData): Promise<{ ok?: boolean; message?: string }> {
  const owner = await requireOwner("/admin/settings");
  const rate = Number(String(form.get("rate") ?? "").replace(",", "."));
  if (!(rate >= 0.5 && rate <= 2)) return { ok: false, message: "Not saved. Use a number from 0.5 to 2 (1.1 is 10 percent faster)." };
  try {
    const before = (await getSettings()).nameSpeakingRate;
    await saveSetting("nameSpeakingRate", String(Math.round(rate * 100) / 100), owner.userId);
    await db.insert(schema.auditLog).values({ userId: owner.userId, action: "settings.name_speed_updated", entityType: "settings", entityId: "name_speaking_rate", before: { rate: before }, after: { rate } });
    revalidatePath("/admin/settings");
    return { ok: true, message: "Saved" };
  } catch {
    return { ok: false, message: "Not saved. Please try again." };
  }
}

/**
 * Item 60 (Abraham, Dec 2, 2026): the minutes the hold restarts with when the customer starts paying, and once per link
 * or each time. Owner only; logged in Activity; Undo steps back.
 */
export async function saveStartPayAction(form: FormData) {
  const owner = await requireOwner("/admin/settings");
  const { redirect } = await import("next/navigation");
  const { msgQuery } = await import("@/lib/url-message");
  const { pageSaveTag } = await import("@/lib/page-undo");
  const back = (m: string, ok = false): never => redirect(`/admin/settings?${msgQuery(m, ok ? "hold" : "holdErr")}#start-pay`);
  const min = Math.floor(Number(form.get("payStartMinutes")));
  if (!(min >= 1 && min <= 60)) back("Not saved. The minutes must be a whole number from 1 to 60.");
  const each = form.get("payStartEachTime") === "on";
  const s = await getSettings();
  const tag = pageSaveTag("Start-paying hold");
  await saveSetting("payStartMinutes" as never, String(min) as never, owner.userId, tag);
  await saveSetting("payStartEachTime" as never, each as never, owner.userId, tag);
  await db.insert(schema.auditLog).values({ userId: owner.userId, action: "settings.start_pay_hold", entityType: "settings", entityId: "start_pay_hold", before: { payStartMinutes: s.payStartMinutes, payStartEachTime: s.payStartEachTime }, after: { payStartMinutes: min, payStartEachTime: each } });
  revalidatePath("/admin/settings");
  back("Saved. Links follow it from now on.", true);
}

/** Item 60: undo the last change to the start-paying hold (rule R6). */
export async function undoStartPayAction() {
  const owner = await requireOwner("/admin/settings");
  const { redirect } = await import("next/navigation");
  const { msgQuery } = await import("@/lib/url-message");
  const { undoLastPageChange, UndoError } = await import("@/lib/page-undo");
  let keys: string[] = [];
  try {
    keys = await undoLastPageChange(["payStartMinutes", "payStartEachTime", "phoneLinkHoldMinutes", "adminLinkHoldMinutes"], owner.userId); // payments audit: the link holds too
  } catch (e) {
    if (e instanceof UndoError) redirect(`/admin/settings?${msgQuery(e.message, "holdErr")}#start-pay`);
    throw e;
  }
  await db.insert(schema.auditLog).values({ userId: owner.userId, action: "settings.start_pay_hold_undo", entityType: "settings", entityId: "start_pay_hold", before: null, after: { undone: keys } });
  revalidatePath("/admin/settings");
  redirect(`/admin/settings?${msgQuery("The last change was undone. Press again to step back one more.", "hold")}#start-pay`);
}
