"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { getSettings, saveSetting } from "@/lib/settings";
import { msgQuery } from "@/lib/url-message";
import { pageSaveTag } from "@/lib/page-undo";
import { methodFromForm, parseMethods, type PayMethod } from "@/lib/payment-methods";

/** New plan item 59 (Abraham, Dec 2, 2026): General settings > Payment Methods. Owner only; every change in Activity. */
const go = (m: string, ok = false): never => redirect(`/admin/settings?${msgQuery(m, ok ? "ok" : "m")}#payment-methods`);

async function save(next: PayMethod[], before: PayMethod[], userId: number | null, what: string) {
  await saveSetting("paymentMethodList" as never, JSON.stringify(next) as never, userId, pageSaveTag("Payment Methods"));
  await db.insert(schema.auditLog).values({ userId, action: "settings.payment_methods", entityType: "settings", entityId: "paymentMethodList", before: { methods: before } as never, after: { what, methods: next } as never });
  revalidatePath("/admin", "layout");
}

export async function savePayMethodAction(fd: FormData) {
  const owner = await requireOwner("/admin/settings");
  const list = parseMethods((await getSettings()).paymentMethodList);
  const key = String(fd.get("key") ?? "").trim();
  const at = key ? list.findIndex((m) => m.key === key) : -1;
  if (key && at < 0) go("That method is no longer on the list. Nothing was changed.");
  if (!key && list.length >= 40) go("The list holds up to 40 methods. Remove one first.");
  const r = methodFromForm((k) => String(fd.get(k) ?? ""), (k) => fd.getAll(k).map(String), key || `m${Date.now().toString(36)}`, at >= 0 ? list[at].builtIn : false);
  if ("errors" in r) return go(`Not saved: ${r.errors.join("; ")}. Nothing was changed.`);
  const next = [...list];
  if (at >= 0) next[at] = r.method;
  else next.push(r.method);
  await save(next, list, owner.userId, at >= 0 ? `edited ${r.method.name}` : `added ${r.method.name}`);
  go(`${r.method.name} ${at >= 0 ? "saved" : "added"}.`, true);
}

export async function payMethodCommandAction(fd: FormData) {
  const owner = await requireOwner("/admin/settings");
  const list = parseMethods((await getSettings()).paymentMethodList);
  const i = list.findIndex((m) => m.key === String(fd.get("key") ?? ""));
  const cmd = String(fd.get("cmd") ?? "");
  if (i < 0) return go("That method is no longer on the list. Nothing was changed.");
  const next = list.map((m) => ({ ...m }));
  const m = next[i];
  let msg: string;
  if (cmd === "toggle") {
    m.on = !m.on;
    msg = `${m.name} is ${m.on ? "on" : "off"}.`;
  } else if (cmd === "up" || cmd === "down") {
    const j = cmd === "up" ? i - 1 : i + 1;
    if (j < 0 || j >= next.length) return go("It is already at that end of the list.", true);
    [next[i], next[j]] = [next[j], next[i]];
    msg = `${m.name} moved ${cmd}.`;
  } else if (cmd === "remove") {
    // R1: a built-in method is turned off and kept (its code stays); the Owner's own is removed
    if (m.builtIn) return go(`${m.name} is built in: turn it off instead (it stays on the list).`);
    next.splice(i, 1);
    msg = `${m.name} removed. Undo the last change brings it back.`;
  } else return go("Unknown change. Nothing was changed.");
  await save(next, list, owner.userId, `${cmd} ${m.name}`);
  go(msg, true);
}

export async function undoPayMethodsAction() {
  const owner = await requireOwner("/admin/settings");
  const { undoLastPageChange, UndoError } = await import("@/lib/page-undo");
  let keys: string[] = [];
  try {
    keys = await undoLastPageChange(["paymentMethodList", "payLinkOwnMethodsOn", "payLinkOwnMethodsTitle"], owner.userId);
  } catch (e) {
    if (e instanceof UndoError) return go(e.message);
    throw e;
  }
  await db.insert(schema.auditLog).values({ userId: owner.userId, action: "settings.payment_methods_undo", entityType: "settings", entityId: "paymentMethodList", before: null, after: { undone: keys } });
  revalidatePath("/admin", "layout");
  go("The last change to the payment methods was undone. Press again to step back one more.", true);
}

/**
 * Payments audit (Dec 2, 2026): your own methods on the payment link. Off to start; turning it on is Abraham's OK of
 * the heading and the How to pay words. Owner only; logged in Activity; Undo steps back.
 */
export async function savePayLinkMethodsAction(fd: FormData) {
  const owner = await requireOwner("/admin/settings");
  const { getSettings, saveSetting: save2 } = await import("@/lib/settings");
  const { PAY_LINK_TITLE_DEFAULT } = await import("@/lib/payment-methods");
  const on = fd.get("payLinkOwnMethodsOn") === "on";
  const title = String(fd.get("payLinkOwnMethodsTitle") ?? "").replace(/\s+/g, " ").trim().slice(0, 60) || PAY_LINK_TITLE_DEFAULT;
  const s = await getSettings();
  const tag = pageSaveTag("Payment Methods");
  await save2("payLinkOwnMethodsOn" as never, on as never, owner.userId, tag);
  await save2("payLinkOwnMethodsTitle" as never, title as never, owner.userId, tag);
  await db.insert(schema.auditLog).values({ userId: owner.userId, action: "settings.pay_link_methods", entityType: "settings", entityId: "paymentMethodList", before: { on: s.payLinkOwnMethodsOn, title: s.payLinkOwnMethodsTitle }, after: { on, title } });
  revalidatePath("/admin", "layout");
  go(on ? "Saved. Payment links now show your own methods that tick Payment Link." : "Saved. Payment links show only the card form, as before.", true);
}
