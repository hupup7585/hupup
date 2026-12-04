"use server";

import { redirect } from "next/navigation";
import { msgQuery } from "@/lib/url-message";
import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { getSettings, saveSetting } from "@/lib/settings";
import { digitsTemplateError } from "@/lib/sola-phonepay";
import { toE164 } from "@/lib/phone";
import { guardOn, sensitiveRefusal } from "@/lib/switch-guard";

/** Owner only: Sola PhonePay settings (Abraham, Nov 14, 2026). Every change is in the audit log; the PIN is never here. */
export async function savePhonePayAction(form: FormData) {
  const owner = await requireOwner("/admin/phone/phonepay");
  const back = (m: string) => redirect(`/admin/phone/phonepay?${msgQuery(m)}`);
  const on = form.get("on") === "on";
  const ownerOnly = form.get("ownerOnly") === "on";
  const number = toE164(String(form.get("number") ?? ""));
  const backup = toE164(String(form.get("backup") ?? ""));
  const digits = String(form.get("digits") ?? "").replace(/\s+/g, "");
  if (!number || !backup) return back("Enter both PhonePay numbers, for example (833) 434-3354.");
  const err = digitsTemplateError(digits);
  if (err) return back(err);
  const customDigits = String(form.get("customDigits") ?? "").replace(/\s+/g, "");
  const customErr = digitsTemplateError(customDigits);
  if (customErr) return back(`Custom charge: ${customErr}`);
  const capDollars = Number(String(form.get("customCap") ?? "").replace(/[$,\s]/g, ""));
  if (!Number.isFinite(capDollars) || capDollars < 1 || capDollars > 99999) return back("The highest custom amount must be between $1.00 and $99,999.00.");
  const customCap = String(Math.round(capDollars * 100));
  const testLines = String(form.get("testNumbers") ?? "").split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean);
  const testNumbers = testLines.map((x) => toE164(x));
  if (testNumbers.some((x) => !x)) return back("Each payment test number must be a 10-digit phone number, one per line.");
  // Limits (Abraham, Nov 17, 2026): tries per call, and declines per caller phone in 24 hours
  const tries = Math.floor(Number(form.get("triesPerCall")));
  const declines = Math.floor(Number(form.get("callsPerDay")));
  if (!(tries >= 1 && tries <= 20) || !(declines >= 1 && declines <= 20)) return back("Tries per call and calls per day must each be a number from 1 to 20.");
  // Every number is checked before anything is saved (Hark's review H4: no half-saved form, nothing quietly ignored)
  const waitRaw = String(form.get("declineHangupSeconds") ?? "").trim();
  const waitSec = Number(waitRaw);
  if (waitRaw !== "" && !(Number.isFinite(waitSec) && waitSec >= 0 && waitSec <= 15)) return back("The wait after a declined card must be a number of seconds from 0 to 15.");
  // Sola hang-up helper (Abraham, Nov 18, 2026, option a): on/off and the silence check seconds
  const silence = Math.floor(Number(form.get("silenceSeconds")));
  if (!(silence >= 5 && silence <= 120)) return back("The silence check must be a number of seconds from 5 to 120.");
  const before = await getSettings();
  // Hark's review item 9: with the safety check on, turning on PhonePay or Stripe needs a fresh code and the typed words
  const provider = form.get("provider") === "stripe" ? "stripe" : "sola";
  const payOn = on && !before.solaPhonePayOn;
  const stripeOn = provider === "stripe" && before.phoneCardProvider !== "stripe";
  if (payOn && stripeOn && (await guardOn())) return back("Not saved. Turn on one at a time: first PhonePay, Save, then choose Stripe and Save again.");
  const refusal = (await sensitiveRefusal(owner.userId ?? null, "solaPhonePayOn", payOn, form)) ?? (await sensitiveRefusal(owner.userId ?? null, "stripeProvider", stripeOn, form));
  if (refusal) return back(`Not saved. ${refusal}`);
  // payments audit (rule R6): one tag per save, so "Undo the Last Change" puts back this save's numbers together
  const { pageSaveTag } = await import("@/lib/page-undo");
  const tag = pageSaveTag("Sola PhonePay");
  await saveSetting("phonePayTriesPerCall", String(tries), owner.userId, tag);
  await saveSetting("phonePayCallsPerDay", String(declines), owner.userId, tag);
  if (waitRaw !== "") await saveSetting("phonePayDeclineHangupSeconds", String(waitSec), owner.userId, tag);
  await saveSetting("phonePaySilenceSeconds", String(silence), owner.userId, tag);
  await saveSetting("solaListenOn", form.get("listenOn") === "on", owner.userId, tag);
  // P1 item 4 (Abraham, Dec 3, 2026): everything about the helper editable here (only when its fields were on the form)
  if (form.get("listenShown") === "1") {
    const n = (k: string, lo: number, hi: number, d: string) => {
      const x = Number(String(form.get(k) ?? "").trim());
      return Number.isInteger(x) && x >= lo && x <= hi ? String(x) : d;
    };
    const steps = ["direct", "music", "backup"].filter((x) => form.get(`listenStep_${x}`) === "on");
    await saveSetting("solaListenSteps", steps.join(","), owner.userId, tag);
    await saveSetting("solaListenMaxMinutes", n("listenMaxMinutes", 1, 30, "10"), owner.userId, tag);
    await saveSetting("solaListenPauseMs", n("listenPauseMs", 200, 3000, "500"), owner.userId, tag);
    await saveSetting("solaListenKeyDays", n("listenKeyDays", 1, 365, "45"), owner.userId, tag);
    await saveSetting("solaListenKeyGraceHours", n("listenKeyGraceHours", 1, 24, "2"), owner.userId, tag);
  }
  // Sola word listener (Abraham approved Dec 3, 2026, 7:58 PM ET; Off by default): only when its fields were on the form
  if (form.get("wordsShown") === "1") {
    const int = (k: string, lo: number, hi: number, d: string) => {
      const n = Number(String(form.get(k) ?? "").trim());
      return Number.isInteger(n) && n >= lo && n <= hi ? String(n) : d;
    };
    const words = (k: string, d: string) => String(form.get(k) ?? "").replace(/\s+/g, " ").trim().slice(0, 200) || d;
    await saveSetting("solaWordsOn", form.get("wordsOn") === "on", owner.userId, tag);
    await saveSetting("solaWordsApproved", words("wordsApproved", "approved"), owner.userId, tag);
    await saveSetting("solaWordsDeclined", words("wordsDeclined", "declined,denied,not approved"), owner.userId, tag);
    await saveSetting("solaWordsRefPauseMs", int("wordsRefPauseMs", 300, 5000, "1000"), owner.userId, tag);
    await saveSetting("solaWordsRefWaitSeconds", int("wordsRefWaitSeconds", 5, 60, "15"), owner.userId, tag);
    await saveSetting("solaWordsCheckMinutes", int("wordsCheckMinutes", 5, 120, "15"), owner.userId, tag);
  }
  await saveSetting("solaPhonePayOn", on, owner.userId, tag);
  await saveSetting("solaPhonePayOwnerOnly", ownerOnly, owner.userId, tag);
  await saveSetting("solaPhonePayNumber", number, owner.userId, tag);
  await saveSetting("solaPhonePayBackup", backup, owner.userId, tag);
  await saveSetting("solaPhonePayDigits", digits, owner.userId, tag);
  await saveSetting("solaPhonePayCustomDigits", customDigits, owner.userId, tag);
  await saveSetting("solaPhonePayCustomCapCents", customCap, owner.userId, tag);
  await saveSetting("paymentTestNumbers", testNumbers.join("\n"), owner.userId, tag);
  await saveSetting("phoneCardProvider", provider, owner.userId, tag);
  await db.insert(schema.auditLog).values({
    userId: owner.userId,
    action: "settings.phonepay_updated",
    entityType: "settings",
    entityId: "sola_phonepay",
    before: { provider: before.phoneCardProvider, on: before.solaPhonePayOn, ownerOnly: before.solaPhonePayOwnerOnly, number: before.solaPhonePayNumber, backup: before.solaPhonePayBackup, digits: before.solaPhonePayDigits },
    after: { on, ownerOnly, number, backup, digits, customDigits, customCap, testNumbers, provider, tries, declines, listenOn: form.get("listenOn") === "on", silence },
  });
  revalidatePath("/admin/phone/phonepay");
  return back("Saved.");
}

/**
 * Item 61 (Abraham, Dec 2, 2026): card by phone safety. Which failed tries email the Owner, and the hours the card block
 * counts back (24 as before). Owner only; logged in Activity; Undo steps back. The lookup rules stay locked (R7).
 */
export async function savePhonePaySafetyAction(form: FormData) {
  const owner = await requireOwner("/admin/phone/phonepay");
  const { FAIL_EMAILS, emailsOff } = await import("@/lib/phonepay-safety");
  const { pageSaveTag } = await import("@/lib/page-undo");
  const back = (m: string, ok = false): never => redirect(`/admin/phone/phonepay?${msgQuery(m, ok ? "safe" : "safeErr")}#safety`);
  const hours = Math.floor(Number(form.get("blockHours")));
  if (!(hours >= 1 && hours <= 168)) back("Not saved. The card block hours must be a whole number from 1 to 168 (one week).");
  const silentMin = Math.floor(Number(form.get("solaNoResultMinutes")));
  if (!(silentMin >= 1 && silentMin <= 14)) back("Not saved. The minutes with no result from Sola must be a whole number from 1 to 14.");
  const off = FAIL_EMAILS.filter((e) => form.get(`email_${e.key}`) !== "on").map((e) => e.key).join(",");
  const s = await getSettings();
  const tag = pageSaveTag("Card by phone safety");
  await saveSetting("phonePayBlockHours" as never, String(hours) as never, owner.userId, tag);
  await saveSetting("phonePayEmailsOff" as never, off as never, owner.userId, tag);
  await saveSetting("phonePaySolaNoResultMinutes" as never, String(silentMin) as never, owner.userId, tag);
  await saveSetting("unconfirmedTryAgainEnding" as never, (form.get("unconfirmedTryAgainEnding") === "on") as never, owner.userId, tag);
  await db.insert(schema.auditLog).values({
    userId: owner.userId,
    action: "settings.phonepay_safety",
    entityType: "settings",
    entityId: "phonepay_safety",
    before: { blockHours: s.phonePayBlockHours, emailsOff: [...emailsOff(s.phonePayEmailsOff)], solaNoResultMinutes: s.phonePaySolaNoResultMinutes },
    after: { blockHours: hours, emailsOff: off ? off.split(",") : [], solaNoResultMinutes: silentMin },
  });
  revalidatePath("/admin/phone/phonepay");
  back("Saved. Card payments by phone follow it from now on.", true);
}

/** Item 61: undo the last change to card by phone safety (rule R6). */
export async function undoPhonePaySafetyAction() {
  const owner = await requireOwner("/admin/phone/phonepay");
  const { undoLastPageChange, UndoError } = await import("@/lib/page-undo");
  const { SAFETY_PAGE_KEYS } = await import("@/lib/phonepay-safety");
  let keys: string[] = [];
  try {
    keys = await undoLastPageChange(SAFETY_PAGE_KEYS, owner.userId);
  } catch (e) {
    if (e instanceof UndoError) redirect(`/admin/phone/phonepay?${msgQuery(e.message, "safeErr")}#safety`);
    throw e;
  }
  await db.insert(schema.auditLog).values({ userId: owner.userId, action: "settings.phonepay_safety_undo", entityType: "settings", entityId: "phonepay_safety", before: null, after: { undone: keys } });
  revalidatePath("/admin/phone/phonepay");
  redirect(`/admin/phone/phonepay?${msgQuery("The last change was undone. Press again to step back one more.", "safe")}#safety`);
}

/**
 * New plan 9B item 17 (Abraham, Dec 2, 2026): the hold line before the payment line (on or off, which recording), the
 * longest the call to Sola waits for it (seconds), and the wait before calling Sola again. Owner only; each save is in
 * the settings history, with Undo Last Change below the form.
 */
export async function savePayHoldAction(form: FormData) {
  const owner = await requireOwner("/admin/phone/phonepay");
  const back = (m: string) => redirect(`/admin/phone/phonepay?${msgQuery(m)}#pay-hold`);
  const { PROMPTS } = await import("@/lib/ivr/prompts");
  const line = String(form.get("holdLine") ?? "").trim();
  if (!(line in PROMPTS)) return back(`"${line}" is not a recording slot. Use a slot name from Hotline prompts, for example pay_hold_secure.`);
  const max = Number(form.get("holdMaxWait"));
  if (!(Number.isInteger(max) && max >= 10 && max <= 120)) return back("The longest wait for the hold line must be a whole number of seconds from 10 to 120.");
  const retry = Number(form.get("retryWait"));
  if (!(Number.isInteger(retry) && retry >= 1 && retry <= 15)) return back("The wait before calling Sola again must be a whole number of seconds from 1 to 15.");
  await saveSetting("phonePayHoldLineOn", form.get("holdLineOn") === "on", owner.userId);
  await saveSetting("phonePayHoldLine", line, owner.userId);
  await saveSetting("phonePayHoldMaxWait", String(max), owner.userId);
  await saveSetting("phonePayRetryWaitSeconds", String(retry), owner.userId);
  revalidatePath("/admin/phone/phonepay");
  return back("Saved.");
}

export async function undoPayHoldAction() {
  const owner = await requireOwner("/admin/phone/phonepay");
  const { undoLastSettingsChange } = await import("@/lib/undo-settings");
  const r = await undoLastSettingsChange(["phonePayHoldLineOn", "phonePayHoldLine", "phonePayHoldMaxWait", "phonePayRetryWaitSeconds"], owner.userId, "Sola PhonePay page: hold line");
  revalidatePath("/admin/phone/phonepay");
  redirect(`/admin/phone/phonepay?${msgQuery(r.restored.length ? `Undone: ${r.restored.join(", ")}.` : r.skipped.length ? `Nothing undone: ${r.skipped.join(", ")} changed since.` : "Nothing to undo yet.")}#pay-hold`);
}

/**
 * Payments audit (rule R6): undo the main form's last save. Locked (R7): an undo never turns on card payments by phone,
 * Stripe, calls from every number, or the paid hang-up helper; those change only with their own switches above (and the
 * safety check), so they are left out here.
 */
export async function undoPhonePayAction() {
  const owner = await requireOwner("/admin/phone/phonepay");
  const { undoLastPageChange, UndoError } = await import("@/lib/page-undo");
  let keys: string[] = [];
  try {
    keys = await undoLastPageChange((await import("@/lib/phonepay-safety")).PHONEPAY_UNDO_KEYS, owner.userId);
  } catch (e) {
    if (e instanceof UndoError) redirect(`/admin/phone/phonepay?${msgQuery(e.message)}`);
    throw e;
  }
  await db.insert(schema.auditLog).values({ userId: owner.userId, action: "settings.phonepay_undo", entityType: "settings", entityId: "sola_phonepay", before: null, after: { undone: keys } });
  revalidatePath("/admin/phone/phonepay");
  redirect(`/admin/phone/phonepay?${msgQuery("The last change to the numbers and digits was undone. Press again to step back one more.")}`);
}

/** P1 item 3 (Abraham, Dec 3, 2026): the Owner's "Change Key Now" for the Sola listening helper (old key kept 2 hours). */
export async function changeListenKeyAction() {
  const owner = await requireOwner("/admin/phone/phonepay");
  const r = await (await import("@/lib/sola-listen-key")).changeListenKey({ userId: owner.userId ?? null, name: owner.name }, "button", Date.now(), (await import("@/lib/sola-listen-key")).graceMs((await getSettings()) as never));
  revalidatePath("/admin/phone/phonepay");
  redirect(`/admin/phone/phonepay?${msgQuery(r.message)}`);
}
