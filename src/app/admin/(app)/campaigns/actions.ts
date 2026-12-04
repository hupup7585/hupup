"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner, requireStaff } from "@/lib/auth";
import { approveCampaign, cancelCampaign, createCampaign, sendCampaign } from "@/lib/campaigns";

const back = (msg: string, err = false): never => redirect(`/admin/campaigns?${err ? "err" : "msg"}=${encodeURIComponent(msg)}`);
const fail = (e: unknown) => back((e as Error).message || "Something went wrong.", true);

/** Owner: write a new campaign (draft). */
export async function createCampaignAction(form: FormData) {
  const s = await requireOwner("/admin/campaigns");
  try {
    await createCampaign({ name: String(form.get("name") ?? ""), body: String(form.get("body") ?? "") }, s.userId);
  } catch (e) {
    fail(e);
  }
  revalidatePath("/admin/campaigns");
  back("Draft saved. Approve the wording when it's ready.");
}

/** Owner: approve the wording (then the Owner or the Secretary can send it). */
export async function approveCampaignAction(form: FormData) {
  const s = await requireOwner("/admin/campaigns");
  try {
    await approveCampaign(Number(form.get("id")), s.userId);
  } catch (e) {
    fail(e);
  }
  revalidatePath("/admin/campaigns");
  back("Approved. It can be sent now.");
}

/** Owner: cancel a campaign that hasn't been sent. */
export async function cancelCampaignAction(form: FormData) {
  const s = await requireOwner("/admin/campaigns");
  try {
    await cancelCampaign(Number(form.get("id")), s.userId);
  } catch (e) {
    fail(e);
  }
  revalidatePath("/admin/campaigns");
  back("Canceled.");
}

/** Owner or Secretary: send an approved campaign to eligible customers only. */
export async function sendCampaignAction(form: FormData) {
  const s = await requireStaff(["owner", "secretary"]);
  let msg = "";
  try {
    const c = await sendCampaign(Number(form.get("id")), s.userId);
    msg = `Sent to ${c.sentCount ?? 0}. ${c.heldCount ? `${c.heldCount} will go out at 8 AM their time. ` : ""}${c.skippedCount ? `${c.skippedCount} skipped (not eligible).` : ""}`.trim();
  } catch (e) {
    fail(e);
  }
  revalidatePath("/admin/campaigns");
  back(msg);
}

/** Q60 (Abraham, Dec 1, 2026, 10:32 PM ET): the Owner edits the JOIN invite text. Must keep the business name and JOIN. */
export async function saveJoinInviteAction(form: FormData) {
  const s = await requireOwner("/admin/campaigns");
  const { JOIN_INVITE_MAX } = await import("@/lib/join-invite");
  const text = String(form.get("joinInviteText") ?? "").replace(/\s+/g, " ").trim();
  if (!text) back("Type the invite text.", true);
  if (text.length > JOIN_INVITE_MAX) back(`Keep the invite text to ${JOIN_INVITE_MAX} characters.`, true);
  if (!text.startsWith("Hup Up Attractions") || !/\bJOIN\b/.test(text)) back('The invite text must start with "Hup Up Attractions" and ask to reply JOIN.', true);
  const { saveSetting } = await import("@/lib/settings");
  await saveSetting("joinInviteText", text, s.userId);
  revalidatePath("/admin/campaigns");
  back("JOIN invite text saved.");
}

/** New plan item 36 (Dec 2, 2026): the JOIN invitation switch (Owner only, logged with the value before). */
export async function saveJoinInviteOnAction(form: FormData) {
  const s = await requireOwner("/admin/campaigns");
  const on = form.get("joinInviteOn") === "on";
  const { saveSetting } = await import("@/lib/settings");
  await saveSetting("joinInviteOn", on, s.userId, "Switched on Campaigns");
  revalidatePath("/admin/campaigns");
  back(on ? "JOIN invitation is on: customers who get order texts and are not on promotions are invited once, in the sending hours." : "JOIN invitation is off.");
}

const PROMO_RULES = ["promosPerYear", "promoStartHour", "promoEndHour"];
/** New plan item 36: the yearly limit (never above the SMS Terms) and the sending hours (never wider than 8 AM - 9 PM). */
export async function savePromoRuleAction(form: FormData) {
  const s = await requireOwner("/admin/campaigns");
  const key = String(form.get("key") ?? "");
  let msg = "Saved. It counts from the next promotional text.";
  let err = false;
  try {
    if (!PROMO_RULES.includes(key)) throw new Error("Unknown setting.");
    const { publishNow } = await import("@/lib/setting-publish");
    // the other hour must still leave a window (start before end): checked in the publish step, for every page
    await publishNow(key, String(form.get("value") ?? "").trim(), s.userId, "Changed on Campaigns");
    (await import("@/lib/sms")).refreshSmsCalendar(true);
  } catch (e) {
    msg = (e as Error).message ? `Not saved: ${(e as Error).message}` : "Not saved.";
    err = true;
  }
  revalidatePath("/admin/campaigns");
  back(msg, err);
}
export async function undoPromoRuleAction(form: FormData) {
  const s = await requireOwner("/admin/campaigns");
  const key = String(form.get("key") ?? "");
  let msg = "The value from before the last change is back.";
  let err = false;
  try {
    if (!PROMO_RULES.includes(key)) throw new Error("Unknown setting.");
    await (await import("@/lib/setting-publish")).undoNow(key, s.userId);
  } catch (e) {
    msg = `Not saved: ${(e as Error).message}`;
    err = true;
  }
  revalidatePath("/admin/campaigns");
  back(msg, err);
}


/** WB-54 ask: the Owner sends the keep-offers text, once per unproven website sign-up. */
export async function sendKeepOffersAction() {
  const { requireOwner } = await import("@/lib/auth");
  const me = await requireOwner("/admin/campaigns");
  const { sendKeepOffersAsks } = await import("@/lib/unproven-signups");
  const r = await sendKeepOffersAsks(me.userId ?? null);
  const { redirect } = await import("next/navigation");
  redirect(r.error ? `/admin/campaigns?err=${encodeURIComponent(r.error)}` : `/admin/campaigns?msg=${encodeURIComponent(`Sent ${r.sent} keep-offers ${r.sent === 1 ? "text" : "texts"}.`)}`);
}

/** Admin idea #8 (campaignTargetingOn, Off): the tags a campaign is sent to (Owner). Empty = everyone signed up. */
export async function saveTargetAction(form: FormData) {
  const s = await requireOwner("/admin/campaigns");
  const ext = await import("@/lib/campaign-extras");
  const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  if (!ext.targetingOn(st)) back("Tag targeting is turned off in Settings.", true);
  const id = Number(form.get("id"));
  if (!Number.isInteger(id) || id <= 0) back("Campaign not found.", true);
  const { db, schema } = await import("@/lib/db");
  const { eq } = await import("drizzle-orm");
  const [c] = await db.select({ status: schema.smsCampaigns.status }).from(schema.smsCampaigns).where(eq(schema.smsCampaigns.id, id)).limit(1);
  if (!c || (c.status !== "draft" && c.status !== "approved")) back("Tags can be chosen only before a campaign is sent.", true);
  await ext.saveTarget(st, id, ext.tagsFromText(String(form.get("tags") ?? "")), s.userId ?? null);
  revalidatePath("/admin/campaigns");
  back("Tags saved.");
}
