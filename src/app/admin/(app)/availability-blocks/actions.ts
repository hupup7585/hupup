"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { addBlock, BlockError, endBlock, listBlocks } from "@/lib/availability-blocks";

/*
 * New plan Main, WF-18 + WF-25: Owner-only actions for the Availability Blocks screen (the screen itself is built in the
 * Admin section). Owner only by default; a role the Owner allowed on /admin/availability-blocks may use them through
 * the existing permissions. Each returns a plain-English message instead of throwing, so the screen can show it.
 */
const PAGE = "/admin/availability-blocks";
export type BlockActionResult = { ok: boolean; message: string; id?: number };

const failed = (e: unknown): BlockActionResult => {
  if (e instanceof BlockError) return { ok: false, message: e.message };
  console.error("[availability blocks]", e);
  return { ok: false, message: "Something went wrong. Nothing was saved; please try again." };
};

/** Add a block: item, how many, first and last day, and the reason. */
export async function addBlockAction(form: FormData): Promise<BlockActionResult> {
  const s = await requireOwner(PAGE);
  try {
    const row = await addBlock(
      {
        productId: Number(form.get("productId")),
        qty: Number(form.get("qty")),
        startDate: String(form.get("startDate") ?? ""),
        endDate: String(form.get("endDate") ?? ""),
        reason: String(form.get("reason") ?? ""),
      },
      { userId: s.userId },
    );
    revalidatePath(PAGE);
    revalidatePath("/admin/calendar");
    return { ok: true, message: "Block saved.", id: row.id };
  } catch (e) {
    return failed(e);
  }
}

/** End (remove) a block. It is kept with who ended it, when and why; nothing is deleted. */
export async function endBlockAction(form: FormData): Promise<BlockActionResult> {
  const s = await requireOwner(PAGE);
  try {
    const row = await endBlock(Number(form.get("id")), { userId: s.userId }, String(form.get("reason") ?? ""));
    revalidatePath(PAGE);
    revalidatePath("/admin/calendar");
    return { ok: true, message: "Block ended.", id: row.id };
  } catch (e) {
    return failed(e);
  }
}

/** The blocks for one item or all, that touch the range when one is given (open and ended). */
export async function listBlocksAction(productId?: number, from?: string, to?: string) {
  await requireOwner(PAGE);
  return listBlocks(productId || undefined, from || undefined, to || undefined);
}
