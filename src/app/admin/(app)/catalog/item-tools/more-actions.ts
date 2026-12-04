"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { isDbId } from "@/lib/db-id";
import { msgQuery } from "@/lib/url-message";

/** New plan A191 A194 A215 A218 A220 A224 A238 (Dec 3, 2026): Owner only; each action checks its own switch. */
type L = typeof import("@/lib/catalog-more");
async function start(sw: (l: L, st: Record<string, unknown>) => boolean) {
  const me = await requireStaff(["owner"]);
  const lib = await import("@/lib/catalog-more");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const go = (m: string): never => redirect(`/admin/catalog/item-tools?${msgQuery(m, "im")}`);
  if (!sw(lib, st)) go("This is turned off in Settings.");
  const who = { userId: me.userId ?? null, role: me.role };
  const run = async (ok: string, fn: () => Promise<unknown>) => {
    let m = ok;
    try {
      await fn();
    } catch (e) {
      if (!(e instanceof lib.CatalogMoreError)) throw e;
      m = `Not saved: ${e.message}`;
    }
    revalidatePath("/admin/catalog/item-tools");
    revalidatePath("/", "layout");
    go(m);
  };
  return { lib, st, who, go, run };
}

export async function saveMarksAction(fd: FormData) {
  const { lib, st, who, go, run } = await start((l, s) => l.itemMarksOn(s));
  const id = Number(fd.get("productId"));
  if (!isDbId(id)) go("Not found.");
  const form = Object.fromEntries([...fd.entries()].map(([k, v]) => [k, String(v)]));
  // record: saveMarks writes staff_entries "cat_item" and the auditLog row "catalog.item_marks"
  await run("Saved.", () => lib.saveMarks(id, form, st, who));
}
export async function setParentAction(fd: FormData) {
  const { lib, who, go, run } = await start((l, s) => l.catParentsOn(s));
  const id = Number(fd.get("categoryId"));
  if (!isDbId(id)) go("Not found.");
  const parent = Number(fd.get("parentId") || 0);
  // record: setParent writes staff_entries "cat_parent" and the auditLog row "catalog.category_parent"
  await run("Saved.", () => lib.setParent(id, isDbId(parent) ? parent : null, who));
}
export async function saveCollectionAction(fd: FormData) {
  const { lib, who, run } = await start((l, s) => l.catCollectionsOn(s));
  const raw = Number(fd.get("collectionId") || 0);
  const ids = fd.getAll("productIds").map((v) => Number(v)).filter(isDbId);
  // record: saveCollection writes staff_entries "cat_collection" and the auditLog row "catalog.collection"
  await run("Collection saved.", () => lib.saveCollection(isDbId(raw) ? raw : null, fd.get("name"), ids, who));
}
export async function removeCollectionAction(fd: FormData) {
  const { lib, who, go, run } = await start((l, s) => l.catCollectionsOn(s));
  const id = Number(fd.get("collectionId"));
  if (!isDbId(id)) go("Not found.");
  // record: removeCollection writes the auditLog row "catalog.collection_removed"
  await run("Collection removed (kept in the history).", () => lib.removeCollection(id, who));
}
