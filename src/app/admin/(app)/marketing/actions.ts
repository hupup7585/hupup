"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { isDbId } from "@/lib/db-id";
import { msgQuery } from "@/lib/url-message";
import { orderIdFromNumber } from "@/lib/order-number";

/** New plan A533 / A538 (customerSurveyOn, referralRewardsOn, Off): the Marketing page's save buttons. Nothing is sent. */
type M = typeof import("@/lib/marketing-extras");
const go = (m: string): never => redirect(`/admin/marketing?${msgQuery(m, "mk")}`);

async function run(sw: (l: M, st: Record<string, unknown>) => boolean, ok: string, fn: (L: M, st: Record<string, unknown>, who: { userId: number | null; role: string }) => Promise<unknown>) {
  const s = await requireStaff(["owner", "secretary"]);
  const L = await import("@/lib/marketing-extras");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  if (!sw(L, st)) go("This is turned off in Settings.");
  let m = ok;
  try {
    await fn(L, st, { userId: s.userId ?? null, role: s.role });
  } catch (e) {
    if (!(e instanceof L.MarketingError)) throw e;
    m = `Not saved: ${e.message}`;
  }
  revalidatePath("/admin/marketing");
  go(m);
}

/** A533: answers a customer gave by phone. record: recordSurvey writes staff_entries "mkt_survey" and auditLog "marketing.survey". */
export async function surveyAnswerAction(fd: FormData) {
  const orderId = orderIdFromNumber(Number(fd.get("orderNumber") || 0));
  if (!isDbId(orderId)) go("Not saved: write the order number.");
  await run((l, st) => l.customerSurveyOn(st), "Survey answers saved.", (L, _st, who) => L.recordSurvey(orderId, Object.fromEntries(L.SURVEY_QUESTIONS_DRAFT.map((q) => [q.key, fd.get(q.key)])), String(fd.get("comment") ?? ""), who));
}

/** A538: the reward for a referral marked as given (a record; no money moves). record: markRewardGiven writes staff_entries "mkt_referral_reward" and auditLog "marketing.referral_reward". */
export async function rewardGivenAction(fd: FormData) {
  const customerId = Number(fd.get("customerId") || 0);
  if (!isDbId(customerId)) go("Not found.");
  await run((l, st) => l.referralRewardsOn(st), "Reward marked as given.", (L, st, who) => L.markRewardGiven(customerId, String(fd.get("note") ?? ""), st, who));
}
