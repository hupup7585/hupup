"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { isDbId } from "@/lib/db-id";
import { msgQuery } from "@/lib/url-message";

/**
 * New plan A615 A619 A627 A628 A629 A630 A632 (Dec 3, 2026): the Team page and the worker's own box on Deliveries.
 * Each action checks its own switch. record: every save writes an auditLog row (staff.<kind>, staff.decide).
 */
type L = typeof import("@/lib/staff-extras");
async function start(fd: FormData, sw: (l: L, st: Record<string, unknown>) => boolean, managersOnly = false) {
  const me = await requireStaff(managersOnly ? ["owner", "secretary"] : ["owner", "secretary", "delivery"]);
  const lib = await import("@/lib/staff-extras");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const home = me.role === "delivery" ? "/admin/deliveries" : "/admin/team";
  const go = (m: string): never => redirect(`${home}?${msgQuery(m, "tm")}`);
  if (!sw(lib, st)) go("This is turned off in Settings.");
  const who = { userId: me.userId ?? null, role: me.role };
  const run = async (ok: string, fn: () => Promise<unknown>) => {
    let m = ok;
    try {
      await fn();
    } catch (e) {
      if (!(e instanceof lib.StaffExtrasError)) throw e;
      m = `Not saved: ${e.message}`;
    }
    revalidatePath(home);
    go(m);
  };
  return { lib, st, who, go, run };
}
const id = (fd: FormData, k: string) => Number(fd.get(k));

export async function decideAction(fd: FormData) {
  const { lib, who, go, run } = await start(fd, (l, s) => l.staffShiftsOn(s) || l.staffTimeOffOn(s), true);
  if (!isDbId(id(fd, "id"))) go("Not found.");
  // record: decide writes the auditLog row "staff.decide"
  await run(fd.get("approve") === "1" ? "Approved." : "Declined.", () => lib.decide(id(fd, "id"), fd.get("approve") === "1", who));
}
export async function askToTakeAction(fd: FormData) {
  const { lib, who, go, run } = await start(fd, (l, s) => l.staffShiftsOn(s));
  if (!isDbId(id(fd, "orderId"))) go("Not found.");
  // record: askToTake writes the auditLog row "staff.shift_take"
  await run("Asked. The office will approve it.", () => lib.askToTake(id(fd, "orderId"), String(fd.get("stop")), who));
}
export async function offerStopAction(fd: FormData) {
  const { lib, who, go, run } = await start(fd, (l, s) => l.staffShiftsOn(s));
  if (!isDbId(id(fd, "orderId"))) go("Not found.");
  // record: offerStop writes the auditLog row "staff.shift_offer"
  await run("Offered for a trade.", () => lib.offerStop(id(fd, "orderId"), String(fd.get("stop")), fd.get("note"), who));
}
export async function takeOfferAction(fd: FormData) {
  const { lib, who, go, run } = await start(fd, (l, s) => l.staffShiftsOn(s));
  if (!isDbId(id(fd, "id"))) go("Not found.");
  // record: takeOffer writes the auditLog row "staff.shift_offer_taken"
  await run("Taken. The office will approve the trade.", () => lib.takeOffer(id(fd, "id"), who));
}
export async function timeOffAction(fd: FormData) {
  const { lib, who, run } = await start(fd, (l, s) => l.staffTimeOffOn(s));
  // record: askTimeOff writes the auditLog row "staff.time_off"
  await run("Time-off request sent to the office.", () => lib.askTimeOff(String(fd.get("from")), String(fd.get("to")), fd.get("reason"), who));
}
export async function trainingAction(fd: FormData) {
  const { lib, st, who, go } = await start(fd, (l, s) => l.staffTrainingOn(s));
  let passed = false;
  try {
    // record: takeTraining writes the auditLog row "staff.training"
    passed = await lib.takeTraining(String(fd.get("title")), fd.get("answer"), st, who);
  } catch (e) {
    if (!(e instanceof lib.StaffExtrasError)) throw e;
    go(`Not saved: ${e.message}`);
  }
  go(passed ? "Passed. Saved." : "Not the right answer. Saved as not passed; try again.");
}
export async function safetyAction(fd: FormData) {
  const { lib, who, go, run } = await start(fd, (l, s) => l.staffSafetyOn(s), true);
  if (!isDbId(id(fd, "userId"))) go("Choose a team member.");
  // record: addSafety writes the auditLog row "staff.safety"
  await run("Safety record saved.", () => lib.addSafety(id(fd, "userId"), fd.get("what"), String(fd.get("done")), String(fd.get("expires") ?? ""), who));
}
export async function surveyAction(fd: FormData) {
  const { lib, who, go, run } = await start(fd, (l, s) => l.staffSurveyOn(s), true);
  // Admin deep audit (Dec 4, 2026): the Order Number box takes the order number people see (11001), not the inside id
  const orderId = (await import("@/lib/order-path")).orderIdFromParam(String(fd.get("orderId") ?? ""));
  if (!isDbId(orderId)) go("Not found.");
  // record: addSurvey writes the auditLog row "staff.survey"
  await run("Survey saved.", () => lib.addSurvey(orderId, fd.get("rating"), fd.get("note"), who));
}
export async function eventReportAction(fd: FormData) {
  const { lib, who, go, run } = await start(fd, (l, s) => l.staffEventReportOn(s));
  if (!isDbId(id(fd, "orderId"))) go("Not found.");
  // record: addEventReport writes the auditLog row "staff.event_report"
  await run("Event report saved.", () => lib.addEventReport(id(fd, "orderId"), fd.get("text"), fd.get("problem"), who));
}
export async function positionAction(fd: FormData) {
  const { lib, st, who, go, run } = await start(fd, (l, s) => l.staffPositionsOn(s), true);
  if (!isDbId(id(fd, "userId"))) go("Choose a team member.");
  // record: setPosition writes the auditLog row "staff.position"
  await run("Position saved.", () => lib.setPosition(id(fd, "userId"), String(fd.get("position") ?? ""), st, who));
}
