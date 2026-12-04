"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { isDbId } from "@/lib/db-id";
import { orderPath } from "@/lib/order-path";
import { msgQuery } from "@/lib/url-message";

/** WF-166 / CR-B94 (Off to start): email the customer the rental agreement link (and the signed copy, if accepted). */
export async function sendContractEmailAction(orderId: number) {
  if (!isDbId(orderId)) return;
  const s = await requireStaff(["owner", "secretary"]);
  // recorded: sendContractEmail writes the auditLog row (order.contract_email) with who, when, to whom and whether it went
  const r = await (await import("@/lib/contract-email")).sendContractEmail(orderId, { userId: s.userId ?? null });
  revalidatePath(orderPath(orderId));
  redirect(`${orderPath(orderId)}?${msgQuery(r.message, "contract")}`);
}
