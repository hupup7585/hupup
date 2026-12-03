"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { saveSetting } from "@/lib/settings";
import { SEARCH_KINDS } from "@/lib/search-kinds";

/** Search page, "Kinds of results" box (Owner only): a ticked kind shows in the results; an unticked one does not. */
export async function saveSearchKindsAction(form: FormData) {
  const owner = await requireOwner("/admin/search");
  const on = new Set(form.getAll("kind").map(String));
  await saveSetting("searchKindsOff", SEARCH_KINDS.filter((k) => !on.has(k)).join("\n"), owner.userId ?? null, "Search page, kinds of results");
  revalidatePath("/admin/search");
  const q = String(form.get("q") ?? "");
  redirect(`/admin/search?${new URLSearchParams({ ...(q ? { q } : {}), kindsSaved: "1" }).toString()}`);
}
