import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { AFTER_SALE_KINDS, afterSaleRules, recentAfterSale, runAfterSale, type AfterSaleKind } from "@/lib/after-sale";
import { orderNumber } from "@/lib/order-number";
import { dualDateTime } from "@/lib/dual-date";

export const metadata = { title: "After-Sale Messages | Settings | Hup Up Attractions" };
export const dynamic = "force-dynamic";

const NAME: Record<AfterSaleKind, [string, string]> = {
  survey: ["Survey Message", "Some days after pickup, a short message with the survey link. Only to customers who agreed to order texts."],
  upsell: ["Add-On Suggestion", "Some days after a booking, while the event is at least 3 days away, the add-on the offer rules give for the items (Marketing page). Sent as a promotion."],
  referral: ["Referral Invitation", "Some days after pickup, an invitation to tell friends with the customer's own code (R and the customer number). Sent as a promotion; no reward is given automatically."],
};
const WHY: Record<string, string> = { "words not approved": "Waiting for the words to be approved", "no survey link": "Waiting for the survey link" };

/**
 * After-sale messages (Dec 4, 2026): the Owner's overview of the three automatic messages. Each switch is Off to start
 * and its words wait for Abraham's approval on New Plan Words; this page only reads (a preview of who would get each
 * message today, sending nothing) and links to where each setting is changed. Reads the settings afterSaleSurveyOn,
 * afterSaleUpsellOn, afterSaleReferralOn, afterSaleSurveyDaysAfter, afterSaleUpsellDaysAfter, afterSaleReferralDaysAfter,
 * afterSaleSurveyChannel, afterSaleUpsellChannel, afterSaleReferralChannel and afterSaleSurveyLink.
 */
export default async function AfterSalePage() {
  await requireOwner("/admin/owner-settings/after-sale");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const preview = await runAfterSale(new Date(), { dryRun: true });
  const recent = await recentAfterSale(30);
  return (
    <div className="w-full max-w-3xl">
      <p className="text-sm">
        <Link className="font-semibold text-navy underline" href="/admin/owner-settings">Settings</Link> › After-Sale Messages
      </p>
      <h1 className="text-2xl font-black sm:text-3xl">After-Sale Messages</h1>
      <p className="mb-4 mt-1 text-muted">Three messages that can go out by themselves after an order. Each one sends only while its switch is On and every line of its words is approved. Never on Shabbos or Yom Tov, once per order, and at most once per customer in 14 days.</p>
      {AFTER_SALE_KINDS.map((k) => {
        const r = afterSaleRules(st, k);
        const p = preview[k];
        return (
          <section key={k} className="card mb-4 p-4" data-after-sale={k}>
            <h2 className="text-xl font-black">{NAME[k][0]}</h2>
            <p className="mb-2 text-sm text-muted">{NAME[k][1]}</p>
            <ul className="space-y-1 text-sm">
              <li>Switch: <b>{r.on ? "On" : "Off"}</b></li>
              <li>Words: <b>{r.words ? "Approved" : (WHY[r.why ?? ""] ?? "Waiting for approval")}</b></li>
              <li>When: {r.daysAfter} {r.daysAfter === 1 ? "day" : "days"} after {k === "upsell" ? "the booking" : "pickup"}; by {r.channel === "both" ? "email and text" : r.channel}</li>
              <li>Would go to today: {p.due.length ? p.due.map((id) => `order number ${orderNumber(id)}`).join(", ") : "nobody"}{r.on && r.words ? "" : " (preview only: nothing is sent while it waits)"}</li>
            </ul>
            <p className="mt-2 text-sm">
              <Link className="font-semibold text-navy underline" href={`/admin/config?q=${encodeURIComponent(NAME[k][0])}`}>Change the Switch, Days and Channel</Link>
              {" · "}
              <Link className="font-semibold text-navy underline" href="/admin/owner-settings/new-plan-words">Words (New Plan Words)</Link>
            </p>
          </section>
        );
      })}
      <section className="card p-4">
        <h2 className="text-xl font-black">Last Messages Sent</h2>
        {recent.length ? (
          <ul className="mt-2 space-y-1 text-sm">
            {recent.map((a) => (
              <li key={a.id}>{dualDateTime(new Date(a.createdAt))}: {NAME[a.action.replace("aftersale.", "") as AfterSaleKind]?.[0] ?? a.action}, <Link className="text-navy underline" href={`/admin/orders/${a.entityId}`}>order number {orderNumber(Number(a.entityId))}</Link> by {String((a.after as { channel?: string } | null)?.channel ?? "")}</li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-muted">None sent yet.</p>
        )}
      </section>
    </div>
  );
}
