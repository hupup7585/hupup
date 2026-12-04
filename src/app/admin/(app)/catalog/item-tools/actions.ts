"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { isDbId } from "@/lib/db-id";
import { msgQuery } from "@/lib/url-message";

/** New plan Item Tools (Dec 3, 2026): Owner only; each action checks its own switch. Items made here start turned off. */
type L = typeof import("@/lib/item-tools");
async function start(sw: (l: L, st: Record<string, unknown>) => boolean) {
  const me = await requireStaff(["owner"]);
  const lib = await import("@/lib/item-tools");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const go = (m: string): never => redirect(`/admin/catalog/item-tools?${msgQuery(m, "im")}`);
  if (!sw(lib, st)) go("This is turned off in Settings.");
  const who = { userId: me.userId ?? null, role: me.role };
  const run = async (ok: (r: unknown) => string, fn: () => Promise<unknown>) => {
    let m: string;
    try {
      m = ok(await fn());
    } catch (e) {
      if (!(e instanceof lib.ItemToolError)) throw e;
      m = `Not saved: ${e.message}`;
    }
    revalidatePath("/admin/catalog/item-tools");
    revalidatePath("/admin/catalog");
    go(m);
  };
  return { lib, st, who, go, run };
}

export async function saveExtrasAction(fd: FormData) {
  const { lib, st, who, go, run } = await start((l, s) => l.itemExtrasOn(s));
  const id = Number(fd.get("productId"));
  if (!isDbId(id)) go("Not found.");
  const form = Object.fromEntries([...fd.entries()].map(([k, v]) => [k, String(v)]));
  // record: saveExtras writes the auditLog row "catalog.item_extras"
  await run(() => "Saved.", () => lib.saveExtras(id, form, st, who));
}
export async function duplicateAction(fd: FormData) {
  const { lib, who, go, run } = await start((l, s) => l.itemDuplicateOn(s));
  const id = Number(fd.get("productId"));
  if (!isDbId(id)) go("Not found.");
  // record: duplicateItem writes the auditLog row "catalog.item_copy"
  await run(() => "Copy made, turned off. Turn it on in Catalog when it is ready.", () => lib.duplicateItem(id, who));
}
export async function importAction(fd: FormData) {
  const { lib, who, run } = await start((l, s) => l.itemImportOn(s));
  // record: importItems writes the auditLog row "catalog.item_import"
  await run((ids) => `${(ids as number[]).length} items added, each turned off.`, () => lib.importItems(String(fd.get("rows") ?? ""), who));
}
export async function bulkAction(fd: FormData) {
  const { lib, who, run } = await start((l, s) => l.itemBulkOn(s));
  const ids = fd.getAll("ids").map((v) => Number(v)).filter(isDbId);
  // record: bulkEdit writes the auditLog row "catalog.item_bulk"
  await run((n) => `Changed ${n} items.`, () => lib.bulkEdit(ids, String(fd.get("op") ?? ""), String(fd.get("value") ?? ""), who));
}
