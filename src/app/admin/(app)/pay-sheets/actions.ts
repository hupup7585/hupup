"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { isDbId } from "@/lib/db-id";
import { msgQuery } from "@/lib/url-message";

/** New plan A624 A625 A626 (driverPayOn, mileagePayOn, workerTipsOn, Off): the Owner's pay sheet records. No money moves. */
type W = typeof import("@/lib/worker-time-pay");
const go = (m: string): never => redirect(`/admin/pay-sheets?${msgQuery(m, "ps")}`);

async function run(sw: (l: W, st: Record<string, unknown>) => boolean, ok: string, fn: (L: W, who: { userId: number | null; role: string }) => Promise<unknown>) {
  const s = await requireOwner("/admin/pay-sheets");
  const L = await import("@/lib/worker-time-pay");
  if (!sw(L, (await getSettings()) as unknown as Record<string, unknown>)) go("This is turned off in Settings.");
  let m = ok;
  try {
    await fn(L, { userId: s.userId ?? null, role: s.role });
  } catch (e) {
    if (!(e instanceof L.WorkerError)) throw e;
    m = `Not saved: ${e.message}`;
  }
  revalidatePath("/admin/pay-sheets");
  go(m);
}

/** A624 / A625: pay per stop and per mile. record: setPayRates writes staff_entries "wrk_pay_rates" and auditLog "worker.pay_rates". */
export async function payRatesAction(fd: FormData) {
  await run((l, st) => l.driverPayOn(st) || l.mileagePayOn(st), "Rates saved.", (L, who) => L.setPayRates(L.dollarsToCents(fd.get("perStop")), L.dollarsToCents(fd.get("perMile")), who));
}

/** A626: a tip given to a worker. record: addTip writes staff_entries "wrk_tip" and auditLog "worker.tip". */
export async function tipAction(fd: FormData) {
  const userId = Number(fd.get("userId") || 0);
  if (!isDbId(userId)) go("Not saved: choose a worker.");
  await run((l, st) => l.workerTipsOn(st), "Tip written down.", (L, who) => L.addTip(userId, L.dollarsToCents(fd.get("amount")), String(fd.get("date") ?? ""), String(fd.get("note") ?? ""), who));
}
