"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { getSettings, saveSetting } from "@/lib/settings";
import { isDbId } from "@/lib/db-id";
import { msgQuery } from "@/lib/url-message";
import { StockRuleError, withAccessory, withBufferDays, withPackageItem } from "@/lib/stock-rules-edit";

/** Catalog > Stock Rules (Dec 3, 2026): saves the same settings as All Settings (accessoryNeeds, rentalBufferDays). */
const back = (m: string, at = "") => redirect(`/admin/catalog/stock-rules?${msgQuery(m)}${at}`);

export async function saveAccessoryAction(form: FormData) {
  const owner = await requireOwner("/admin/catalog/stock-rules");
  const item = Number(form.get("itemId"));
  const acc = Number(form.get("accessoryId"));
  if (!isDbId(item) || !isDbId(acc)) return back("Choose the item and the accessory.");
  let message = "Accessories saved.";
  try {
    const text = withAccessory((await getSettings()).accessoryNeeds, item, acc, form.get("perUnit"));
    await saveSetting("accessoryNeeds", text as never, owner.userId ?? null, "Saved on Catalog, Stock Rules");
  } catch (e) {
    if (!(e instanceof StockRuleError)) throw e;
    message = `Not saved: ${e.message}`;
  }
  revalidatePath("/admin/catalog/stock-rules");
  back(message, `#item-${item}`);
}

export async function saveBufferDaysAction(form: FormData) {
  const owner = await requireOwner("/admin/catalog/stock-rules");
  const key = String(form.get("key") ?? "");
  let message = "Cleaning days saved.";
  try {
    const text = withBufferDays((await getSettings()).rentalBufferDays, key, form.get("days"));
    await saveSetting("rentalBufferDays", text as never, owner.userId ?? null, "Saved on Catalog, Stock Rules");
  } catch (e) {
    if (!(e instanceof StockRuleError)) throw e;
    message = `Not saved: ${e.message}`;
  }
  revalidatePath("/admin/catalog/stock-rules");
  back(message, key.startsWith("c:") ? "#categories" : `#item-${key}`);
}

// Main's follow-up to CR-2 (Dec 3, 2026): what each package contains, one item at a time (the packageContents setting)
export async function savePackageItemAction(form: FormData) {
  const owner = await requireOwner("/admin/catalog/stock-rules");
  const pkg = Number(form.get("packageId"));
  const item = Number(form.get("itemId"));
  if (!isDbId(pkg) || !isDbId(item)) return back("Choose the package and the item in it.", "#packages");
  let message = "Package saved.";
  try {
    const text = withPackageItem((await getSettings()).packageContents, pkg, item, form.get("units"));
    await saveSetting("packageContents", text as never, owner.userId ?? null, "Saved on Catalog, Stock Rules");
  } catch (e) {
    if (!(e instanceof StockRuleError)) throw e;
    message = `Not saved: ${e.message}`;
  }
  revalidatePath("/admin/catalog/stock-rules");
  back(message, "#packages");
}
