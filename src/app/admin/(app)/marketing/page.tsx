import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { db, schema } from "@/lib/db";
import { trustedMsg } from "@/lib/url-message";
import { dualDateTime } from "@/lib/dual-date";
import { orderNumber } from "@/lib/order-number";
import { orderPath } from "@/lib/order-path";
import { rewardGivenAction, surveyAnswerAction } from "./actions";

export const metadata = { title: "Marketing · Admin" };
export const dynamic = "force-dynamic";

type Sp = { mk?: string; mks?: string; from?: string; to?: string; item?: string; tag?: string; type?: string };

/**
 * New plan A528 A530 A531 A533 A538 (Dec 3, 2026): customer filters (preview only), add-on offer previews with DRAFT
 * words, survey answers taken by phone and referral rewards. Each part shows only while its switch is On; the page is
 * not found while all are Off. Nothing on this page sends anything to a customer.
 */
export default async function MarketingPage({ searchParams }: { searchParams: Promise<Sp> }) {
  await requireStaff(["owner", "secretary"]);
  const L = await import("@/lib/marketing-extras");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  if (!L.anyMarketingOn(st)) notFound();
  const sp = await searchParams;
  const msg = trustedMsg(sp.mk, sp.mks);
  const products = await db.select({ id: schema.products.id, name: schema.products.name }).from(schema.products).where(eq(schema.products.active, true)).orderBy(asc(schema.products.name));
  const asked = Boolean(sp.from || sp.to || sp.item || sp.tag || sp.type);
  const type = (["past", "repeat", "never"].includes(String(sp.type)) ? sp.type : "") as "" | "past" | "repeat" | "never";
  const filtered = L.campaignFiltersOn(st) && asked ? await L.filterPromoCustomers({ from: sp.from, to: sp.to, productId: Number(sp.item) || undefined, tag: sp.tag?.trim() || undefined, type }) : null;
  const tags = L.campaignFiltersOn(st) ? await (await import("@/lib/customer-profile")).allTags() : [];
  const rules = L.upsellRules(st);
  const survey = L.customerSurveyOn(st) ? await L.surveys() : null;
  const surveyWords = survey ? (await import("@/lib/draft-words")).approvedWords("survey", st) : null; // Admin deep audit Dec 4: only approved questions are read to customers
  const refs = L.referralRewardsOn(st) ? await L.referrals() : [];
  const reward = Math.max(0, Number(st.referralRewardDollars) || 0);
  return (
    <div className="w-full space-y-5">
      <h1 className="text-2xl font-black sm:text-3xl">Marketing</h1>
      {msg && <p className="card p-3 text-sm font-semibold" role="status">{msg}</p>}

      {L.campaignFiltersOn(st) && (
        <section className="card p-4 text-sm" data-campaign-filters>
          <h2 className="text-lg font-extrabold">Choose Customers by Filters</h2>
          <p className="mb-3 text-muted">Only customers who signed up for promotions (and did not reply STOP) are counted. This is a preview list; sending stays with an approved campaign on the <Link className="text-navy underline" href="/admin/campaigns">Campaigns</Link> page.</p>
          <form className="flex flex-wrap items-end gap-2" method="get">
            <label className="block"><span className="label">Event From</span><input type="date" name="from" defaultValue={sp.from} className="input" /></label>
            <label className="block"><span className="label">Event To</span><input type="date" name="to" defaultValue={sp.to} className="input" /></label>
            <label className="block"><span className="label">Item Rented</span><select name="item" defaultValue={sp.item ?? ""} className="input"><option value="">Any</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label className="block"><span className="label">Tag</span><select name="tag" defaultValue={sp.tag ?? ""} className="input"><option value="">Any</option>{tags.map((t) => <option key={t} value={t}>{t}</option>)}</select></label>
            <label className="block"><span className="label">Customer Type</span><select name="type" defaultValue={type} className="input"><option value="">Any</option><option value="past">Has Booked Before</option><option value="repeat">Booked Two or More Times</option><option value="never">Never Booked</option></select></label>
            <button className="btn-dark" type="submit">Show the List</button>
          </form>
          {filtered && (
            <div className="mt-3" data-filter-result>
              <p className="font-semibold">{filtered.count} customer{filtered.count === 1 ? "" : "s"} match.</p>
              <ul className="mt-1 columns-2">{filtered.people.map((p) => <li key={p.customerId}><Link className="text-navy underline" href={`/admin/customers/${p.customerId}`}>{p.name || "No name"}</Link></li>)}</ul>
            </div>
          )}
        </section>
      )}

      {(L.upsellAfterBookingOn(st) || L.upsellAtCheckoutOn(st)) && (
        <section className="card p-4 text-sm" data-upsell-preview>
          <h2 className="text-lg font-extrabold">Add-on Offers (Preview)</h2>
          <p className="mb-2 text-muted">The Owner&apos;s offer rules (Settings: Promotions, Add-On Offer Rules). The words below are a draft that waits for Abraham&apos;s OK: nothing is sent to customers or shown on the website.</p>
          {rules.length === 0 ? <p className="text-muted">No offer rules yet.</p> : (
            <ul className="space-y-2">
              {rules.map((r, i) => (
                <li key={i}>
                  <b>{r.item}</b> suggests <b>{r.addon}</b>
                  {L.upsellAfterBookingOn(st) && <span className="block text-muted">After booking ({L.upsellPreviewWords(st, "afterBooking").approved ? "approved" : "draft"}): {L.draftWords(L.upsellPreviewWords(st, "afterBooking").words, r)}</span>}
                  {L.upsellAtCheckoutOn(st) && <span className="block text-muted">Before checkout ({L.upsellPreviewWords(st, "atCheckout").approved ? "approved" : "draft"}): {L.draftWords(L.upsellPreviewWords(st, "atCheckout").words, r)}</span>}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {survey && (
        <section className="card p-4 text-sm" data-customer-survey>
          <h2 className="text-lg font-extrabold">Satisfaction Survey by Phone</h2>
          {!surveyWords ? (
            <p className="mb-2 font-semibold" role="status" data-survey-waiting>The survey questions wait for Abraham&apos;s approval on Settings, New Plan Words. Do not read the drafts to customers yet.</p>
          ) : (
          <>
          <p className="mb-2 text-muted">Read the questions to the customer after the event and write down the answers. Nothing is sent.</p>
          <form action={surveyAnswerAction} className="grid gap-2 sm:grid-cols-2">
            <label className="block"><span className="label">Order Number</span><input name="orderNumber" inputMode="numeric" required className="input" /></label>
            {L.SURVEY_KEYS.map((k) => (
              <label key={k} className="block"><span className="label">{surveyWords[k]}</span>
                <select name={k} required className="input" defaultValue=""><option value="" disabled>Choose</option>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}</option>)}</select>
              </label>
            ))}
            <label className="block sm:col-span-2"><span className="label">Comment</span><input name="comment" maxLength={500} className="input" /></label>
            <button className="btn-dark sm:col-span-2" type="submit">Save Answers</button>
          </form>
          </>
          )}
          <p className="mt-3">Averages: {L.SURVEY_KEYS.map((k) => `${k === "item" ? "Item" : k === "service" ? "Service" : "Experience"} ${survey.averages[k] ?? "none yet"}`).join(" · ")}</p>
          <ul className="mt-2 space-y-1">
            {survey.rows.slice(0, 50).map((r) => (
              <li key={r.id}><Link className="text-navy underline" href={orderPath(r.orderId!)}>Order number {orderNumber(r.orderId!)}</Link>: service {String(r.data.service)}, experience {String(r.data.experience)}, item {String(r.data.item)}{r.data.comment ? `, "${String(r.data.comment)}"` : ""} · {dualDateTime(r.createdAt)}</li>
            ))}
          </ul>
        </section>
      )}

      {L.referralRewardsOn(st) && (
        <section className="card p-4 text-sm" data-referral-rewards>
          <h2 className="text-lg font-extrabold">Referral Rewards</h2>
          <p className="mb-2 text-muted">Who referred whom, from Referred By on the customer page. {reward ? `The Owner's reward: ${reward} dollars per referral.` : "The Owner has not set a reward amount."} Marking a reward as given is a record only; no money moves.</p>
          {refs.length === 0 ? <p className="text-muted">No referrals written down yet.</p> : (
            <ul className="space-y-2">
              {refs.map((r) => (
                <li key={r.customerId} className="flex flex-wrap items-center gap-2" data-referral={r.customerId}>
                  <span><b>{r.referredBy}</b> referred <Link className="text-navy underline" href={`/admin/customers/${r.customerId}`}>{r.name || "a customer"}</Link></span>
                  {r.reward ? (
                    <span className="text-muted">Reward given {dualDateTime(r.reward.createdAt)}{r.reward.data.note ? ` (${String(r.reward.data.note)})` : ""}</span>
                  ) : (
                    <form action={rewardGivenAction} className="flex gap-2">
                      <input type="hidden" name="customerId" value={r.customerId} />
                      <input name="note" maxLength={200} className="input !py-1 text-xs" placeholder="How it was given" />
                      <button className="btn-ghost px-2 py-1 text-xs" type="submit">Mark Given</button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
