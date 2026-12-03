"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { getSettings, saveSetting } from "@/lib/settings";
import { msgQuery } from "@/lib/url-message";
import { pageSaveTag } from "@/lib/page-undo";

/** New plan item 51 (Abraham, Dec 2, 2026): General settings > Fees and Tax. Owner only; every change in Activity. */
const BACK = "/admin/settings";
const go = (m: string, ok = false): never => redirect(`${BACK}?${msgQuery(m, ok ? "ok" : "m")}#fees-tax`);
const TAG = () => pageSaveTag("Fees and Tax");

async function log(userId: number | null, action: string, before: unknown, after: unknown) {
  await db.insert(schema.auditLog).values({ userId, action: `settings.${action}`, entityType: "settings", entityId: "fees_tax", before: before as never, after: after as never });
  revalidatePath("/admin", "layout");
}

/** The delivery promo price per zone (dollars typed; blank "anywhere else" = no promo there). */
export async function savePromoPricesAction(fd: FormData) {
  const owner = await requireOwner("/admin/settings");
  await (await import("@/lib/staff-perms")).requireTick(owner, "action:prices"); // deep check A-01: the Change Prices tick
  const cur = (await getSettings()) as Record<string, unknown>;
  const bad: string[] = [];
  const after: Record<string, string> = {};
  for (const [k, label, blankOk] of [["deliveryPromoKjCents", "Kiryas Joel", false], ["deliveryPromoAreaCents", "Nearby towns", false], ["deliveryPromoOutsideCents", "Anywhere else", true]] as const) {
    const t = String(fd.get(k) ?? "").replace(/[$,\s]/g, "");
    if (t === "") {
      if (blankOk) after[k] = "";
      continue;
    }
    if (/^\d+(\.\d{1,2})?$/.test(t) && Number(t) <= 10000) after[k] = String(Math.round(Number(t) * 100));
    else bad.push(`${label}: ${t} (a dollar amount like 0 or 10.00)`);
  }
  if (bad.length) go(`Not saved: ${bad.join("; ")}. Nothing was changed.`);
  const tag = TAG();
  const before = Object.fromEntries(Object.keys(after).map((k) => [k, cur[k]]));
  for (const [k, v] of Object.entries(after)) await saveSetting(k as never, v as never, owner.userId, tag);
  await log(owner.userId, "delivery_promo_prices", before, after);
  go("Promo prices saved. New bookings in the promo dates use them.", true);
}

/** Sales tax per delivery zone: each row a zone and a percent; a blank percent removes the zone's own rate. */
export async function saveZoneTaxAction(fd: FormData) {
  const owner = await requireOwner("/admin/settings");
  await (await import("@/lib/staff-perms")).requireTick(owner, "action:prices"); // deep check A-01: the Change Prices tick
  const { parseTaxRates } = await import("@/lib/fees-tax");
  const s = await getSettings();
  const zones = fd.getAll("zone").map((x) => String(x).trim());
  const pcts = fd.getAll("percent").map((x) => String(x).replace(/[%\s]/g, ""));
  const rows: { zone: string; percent: string }[] = [];
  const bad: string[] = [];
  zones.forEach((zone, i) => {
    const percent = pcts[i] ?? "";
    if (!zone || !percent) return;
    if (!/^\d{1,2}(\.\d{1,4})?$/.test(percent) || Number(percent) > 25) bad.push(`${zone}: ${percent} (a percent like 8.125)`);
    else if (rows.some((r) => r.zone.toLowerCase() === zone.toLowerCase())) bad.push(`${zone} is on the list twice`);
    else rows.push({ zone, percent });
  });
  if (bad.length) go(`Not saved: ${bad.join("; ")}. Nothing was changed.`);
  const before = parseTaxRates(s.taxRatesByZone);
  await saveSetting("taxRatesByZone" as never, (rows.length ? JSON.stringify(rows) : "") as never, owner.userId, TAG());
  await log(owner.userId, "zone_tax_rates", { rates: before }, { rates: rows });
  go("Tax rates saved. New prices use them.", true);
}

/** Add or edit one added fee. */
export async function saveFeeAction(fd: FormData) {
  const owner = await requireOwner("/admin/settings");
  await (await import("@/lib/staff-perms")).requireTick(owner, "action:prices"); // deep check A-01: the Change Prices tick
  const { feeFromForm, parseFees } = await import("@/lib/fees-tax");
  const list = parseFees((await getSettings()).addedFees);
  const editId = String(fd.get("id") ?? "").trim();
  const at = editId ? list.findIndex((f) => f.id === editId) : -1;
  if (editId && at < 0) go("That fee is no longer on the list. Nothing was changed.");
  if (!editId && list.length >= 50) go("The list holds up to 50 fees. Remove one first.");
  const r = feeFromForm((k) => String(fd.get(k) ?? ""), editId || `f${Date.now().toString(36)}`);
  if ("errors" in r) return go(`Not saved: ${r.errors.join("; ")}. Nothing was changed.`);
  const next = [...list];
  if (at >= 0) next[at] = r.fee;
  else next.push(r.fee);
  await saveSetting("addedFees" as never, JSON.stringify(next) as never, owner.userId, TAG());
  await log(owner.userId, "added_fees", { fees: list }, { what: at >= 0 ? `edited ${r.fee.name}` : `added ${r.fee.name}`, fees: next });
  go(`${r.fee.name} ${at >= 0 ? "saved" : "added"}. It waits as Needs Claude to connect before it is charged by itself.`, true);
}

/** On/Off, Move Up/Down or Remove one added fee. */
export async function feeCommandAction(fd: FormData) {
  const owner = await requireOwner("/admin/settings");
  await (await import("@/lib/staff-perms")).requireTick(owner, "action:prices"); // deep check A-01: the Change Prices tick
  const { parseFees } = await import("@/lib/fees-tax");
  const list = parseFees((await getSettings()).addedFees);
  const i = list.findIndex((f) => f.id === String(fd.get("id") ?? ""));
  const cmd = String(fd.get("cmd") ?? "");
  if (i < 0) return go("That fee is no longer on the list. Nothing was changed.");
  const next = [...list];
  const f = { ...next[i] };
  let msg: string;
  if (cmd === "toggle") {
    f.on = !f.on;
    next[i] = f;
    msg = `${f.name} is ${f.on ? "on" : "off"}.`;
  } else if (cmd === "up" || cmd === "down") {
    const j = cmd === "up" ? i - 1 : i + 1;
    if (j < 0 || j >= next.length) return go("It is already at that end of the list.", true);
    [next[i], next[j]] = [next[j], next[i]];
    msg = `${f.name} moved ${cmd}.`;
  } else if (cmd === "remove") {
    next.splice(i, 1);
    msg = `${f.name} removed. Undo the last change brings it back.`;
  } else return go("Unknown change. Nothing was changed.");
  await saveSetting("addedFees" as never, JSON.stringify(next) as never, owner.userId, TAG());
  await log(owner.userId, "added_fees", { fees: list }, { what: `${cmd} ${f.name}`, fees: next });
  go(msg, true);
}

/** Undo the last change in Fees and Tax (rule R6). */
export async function undoFeesAction() {
  const owner = await requireOwner("/admin/settings");
  const { FEES_PAGE_KEYS } = await import("@/lib/fees-tax");
  const { undoLastPageChange, UndoError } = await import("@/lib/page-undo");
  let keys: string[] = [];
  try {
    keys = await undoLastPageChange(FEES_PAGE_KEYS, owner.userId);
  } catch (e) {
    if (e instanceof UndoError) return go(e.message);
    throw e;
  }
  await log(owner.userId, "fees_tax_undo", null, { undone: keys });
  go("The last change in Fees and Tax was undone. Press again to step back one more.", true);
}
