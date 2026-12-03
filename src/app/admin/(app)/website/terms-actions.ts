"use server";
import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { saveSetting } from "@/lib/settings";
import { TERMS_CHANNEL_KEY } from "@/lib/terms-scope";

/** WB-49 (c): the Owner's Turn All On button for the four separate Terms switches; each change is in the history. */
export async function turnAllTermsOnAction() {
  const owner = await requireOwner("/admin/website");
  if (owner.role !== "owner") return;
  for (const key of Object.values(TERMS_CHANNEL_KEY)) await saveSetting(key as never, true as never, owner.userId ?? null, "Website: Terms, Turn All On");
  revalidatePath("/admin/website");
}
