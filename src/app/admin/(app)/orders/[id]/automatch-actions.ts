"use server";

import { requireAdmin } from "@/lib/auth";
import { isDbId } from "@/lib/db-id";

/**
 * Sola auto-match (Abraham, Dec 3, 2026): the order page of a Card Approved order asks every 30 seconds for 10
 * minutes, then every 5 minutes, whether Sola's sale can be matched now. Returns whether the page should reload.
 */
export async function autoMatchNowAction(orderId: number): Promise<{ changed: boolean; waiting: boolean }> {
  await requireAdmin();
  if (!isDbId(orderId)) return { changed: false, waiting: false };
  const { autoMatchOrder } = await import("@/lib/sola-automatch");
  const r = await autoMatchOrder(orderId, { source: "order page" });
  return { changed: r.result === "recorded" || r.result === "ambiguous", waiting: r.result === "waiting" || r.result === "unavailable" };
}
