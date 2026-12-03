"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { msgQuery } from "@/lib/url-message";

/**
 * New plan A620 (timeClockOn, Off): clock in, clock out and breaks, for oneself (Owner, Secretary and drivers from
 * their Deliveries page). Refused while the switch is Off. record: clock writes staff_entries "wrk_clock" and auditLog
 * "worker.clock".
 */
export async function clockAction(fd: FormData) {
  const s = await requireStaff(["owner", "secretary", "delivery"]);
  const home = s.role === "delivery" ? "/admin/deliveries" : "/admin/time-clock";
  const go = (m: string): never => redirect(`${home}?${msgQuery(m, "tc")}#time-clock`);
  const L = await import("@/lib/worker-time-pay");
  if (!L.timeClockOn((await getSettings()) as unknown as Record<string, unknown>)) go("The time clock is turned off in Settings.");
  const action = String(fd.get("clock") ?? "") as import("@/lib/worker-time-pay").ClockAction;
  const done: Record<string, string> = { in: "Clocked in.", out: "Clocked out.", break_start: "Break started.", break_end: "Break ended." };
  let m = done[action] ?? "Choose a clock button.";
  try {
    // record: clock writes staff_entries "wrk_clock" and auditLog "worker.clock"
    await L.clock(action, { userId: s.userId ?? null, role: s.role });
  } catch (e) {
    if (!(e instanceof L.WorkerError)) throw e;
    m = `Not saved: ${e.message}`;
  }
  revalidatePath(home);
  go(m);
}
