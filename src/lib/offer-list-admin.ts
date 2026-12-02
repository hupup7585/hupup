import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, schema } from "@/lib/db";
import { msgQuery } from "@/lib/url-message";
import { getSettings, saveSetting } from "@/lib/settings";
import { pageSaveTag } from "@/lib/page-undo";
import { offerFromForm, parseOffers, type CustomOffer } from "@/lib/custom-offers";

/**
 * The Admin list behind Offers (item 49) and Discounts (item 50): add, edit, on/off, combine, move, remove and undo
 * one entry list kept in one setting. The caller has already checked the Owner. Every change is logged in Activity.
 */
export type ListPage = { key: "customOffers" | "discountRules"; path: string; page: string; keys: string[] };

const go = (p: ListPage, m: string, ok = false): never => redirect(`${p.path}?${msgQuery(m, ok ? "ok" : "m")}`);

async function save(p: ListPage, next: CustomOffer[], userId: number | null, what: string, before: CustomOffer[]) {
  await saveSetting(p.key as never, JSON.stringify(next) as never, userId, pageSaveTag(p.page));
  await db.insert(schema.auditLog).values({ userId, action: `settings.${p.key}`, entityType: "settings", entityId: p.key, before: { entries: before } as never, after: { what, entries: next } as never });
  revalidatePath("/admin", "layout");
}

export async function saveListEntry(p: ListPage, fd: FormData, userId: number | null): Promise<never> {
  const list = parseOffers((await getSettings())[p.key]);
  const editId = String(fd.get("id") ?? "").trim();
  const at = editId ? list.findIndex((o) => o.id === editId) : -1;
  if (editId && at < 0) go(p, "That entry is no longer on the list. Nothing was changed.");
  if (!editId && list.length >= 50) go(p, "The list holds up to 50. Remove one first.");
  const id = editId || `o${Date.now().toString(36)}`;
  const r = offerFromForm((k) => String(fd.get(k) ?? ""), (k) => fd.getAll(k).map(String), id);
  if ("errors" in r) return go(p, `Not saved: ${r.errors.join("; ")}. Nothing was changed.`);
  const next = [...list];
  if (at >= 0) next[at] = r.offer;
  else next.push(r.offer);
  await save(p, next, userId, at >= 0 ? `edited ${r.offer.name}` : `added ${r.offer.name}`, list);
  return go(p, at >= 0 ? `${r.offer.name} saved.` : `${r.offer.name} added${r.offer.needsClaude ? " (Needs Claude to connect: it does not apply until connected)" : r.offer.on ? "" : " (off: turn it on when ready)"}.`, true);
}

export async function listCommand(p: ListPage, fd: FormData, userId: number | null): Promise<never> {
  const list = parseOffers((await getSettings())[p.key]);
  const id = String(fd.get("id") ?? "");
  const cmd = String(fd.get("cmd") ?? "");
  const i = list.findIndex((o) => o.id === id);
  if (i < 0) return go(p, "That entry is no longer on the list. Nothing was changed.");
  const next = [...list];
  const o = { ...next[i] };
  let msg: string;
  if (cmd === "toggle") {
    o.on = !o.on;
    next[i] = o;
    msg = `${o.name} is ${o.on ? "on" : "off"}.`;
  } else if (cmd === "combine") {
    o.combine = !o.combine;
    next[i] = o;
    msg = `${o.name}: ${o.combine ? "adds on top of other discounts" : "not with other discounts"}.`;
  } else if (cmd === "up" || cmd === "down") {
    const j = cmd === "up" ? i - 1 : i + 1;
    if (j < 0 || j >= next.length) return go(p, "It is already at that end of the list.", true);
    [next[i], next[j]] = [next[j], next[i]];
    msg = `${o.name} moved ${cmd}.`;
  } else if (cmd === "remove") {
    next.splice(i, 1);
    msg = `${o.name} removed. Undo the last change brings it back.`;
  } else return go(p, "Unknown change. Nothing was changed.");
  await save(p, next, userId, `${cmd} ${o.name}`, list);
  return go(p, msg, true);
}

export async function undoList(p: ListPage, userId: number | null): Promise<never> {
  const { undoLastPageChange, UndoError } = await import("@/lib/page-undo");
  let keys: string[] = [];
  try {
    keys = await undoLastPageChange(p.keys, userId);
  } catch (e) {
    if (e instanceof UndoError) return go(p, e.message);
    throw e;
  }
  await db.insert(schema.auditLog).values({ userId, action: `settings.${p.key}_undo`, entityType: "settings", entityId: p.key, before: null, after: { undone: keys } });
  revalidatePath("/admin", "layout");
  return go(p, "The last change on this page was undone. Press again to step back one more.", true);
}
