import ConfirmSubmit from "@/components/ConfirmSubmit";
import { requireStaff } from "@/lib/auth";
import { CAMPAIGNS_NOT_ACTIVE, campaignMessage, campaignRecipients, campaignsCanSend, eligibleOf, listCampaigns, promoSignups, segments } from "@/lib/campaigns";
import { PROMOS_PER_YEAR } from "@/lib/sms-consent-copy";
import { JOIN_INVITE_MAX, JOIN_INVITE_ON, joinInviteTemplate, joinInviteText } from "@/lib/join-invite";
import { and, asc, eq, isNotNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { config } from "@/lib/config";
import { smsNumberDisplay } from "@/lib/sms-number";
import { PROMO_MAX_CHARS, dollars, promoCostEstimate } from "@/lib/promo-text";
import { kb } from "@/lib/picture-shrink";
import CampaignComposer from "./CampaignComposer";
import { formatPhone } from "@/lib/phone";
import { loadWords, word } from "@/lib/customer-words";
import { alertDateTime } from "@/lib/voicemail";
import { approveCampaignAction, cancelCampaignAction, saveJoinInviteAction, sendCampaignAction } from "./actions";

export const dynamic = "force-dynamic";

const SOURCE: Record<string, string> = { web: "Website", phone: "Phone", keyword: "Text reply", sms_reply: "Text reply", pos: "Staff (New booking)", staff: "Staff" };
const STATUS: Record<string, string> = { draft: "Draft", approved: "Approved, ready to send", sent: "Sent", sending: "Sending (if it stopped partway, Send finishes it after 10 minutes)", canceled: "Canceled" };

/** Promo campaigns (Abraham, Nov 9, 2026): Owner writes and approves; Owner or Secretary sends to eligible customers only. */
export default async function CampaignsPage({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string }> }) {
  await loadWords(); // the page's words in the Owner's words (Settings > Wording, Campaigns page words)
  const staff = await requireStaff(["owner", "secretary"]);
  const owner = staff.role === "owner";
  const sp = await searchParams;
  const [signups, campaigns] = await Promise.all([promoSignups(), listCampaigns()]);
  const eligible = eligibleOf(signups);
  const canSend = campaignsCanSend();
  const messages = new Map(await Promise.all(campaigns.map(async (c) => [c.id, await campaignMessage(c)] as const)));
  const catalog = owner
    ? await db.select({ id: schema.products.id, name: schema.products.name }).from(schema.products).where(and(eq(schema.products.active, true), isNotNull(schema.products.imageUrl))).orderBy(asc(schema.products.name))
    : [];
  return (
    <div className="w-full space-y-5">
      <div>
        <h1 className="mb-1 text-2xl font-black sm:text-3xl">{word("campaigns.title")}</h1>
        <p className="text-muted">{word("campaigns.intro", { max: PROMOS_PER_YEAR })}</p>
      </div>
      {!canSend && (
        <p data-not-active="campaigns" className="rounded-xl bg-[#FFF8E1] px-4 py-3 text-sm text-[#5C4600]"><b>{CAMPAIGNS_NOT_ACTIVE}</b><span className="block">You can write and approve campaigns now; sending starts once texting is approved.</span></p>
      )}
      {sp.msg && <p className="rounded-xl bg-[#E3F8EF] px-4 py-3 text-sm font-semibold text-[#13895C]" role="status">{sp.msg}</p>}
      {sp.err && <p className="rounded-xl bg-[#FFE6E4] px-4 py-3 text-sm font-semibold text-[#C83A2F]" role="alert">{sp.err}</p>}

      <div className="grid gap-3 sm:grid-cols-3" data-promo-counts>
        <div className="card p-4"><div className="text-sm text-muted">Signed up for promos</div><div className="text-2xl font-black">{signups.length}</div></div>
        <div className="card p-4"><div className="text-sm text-muted">Can get the next campaign</div><div className="text-2xl font-black">{eligible.length}</div></div>
        <div className="card p-4"><div className="text-sm text-muted">Reached {PROMOS_PER_YEAR} this year</div><div className="text-2xl font-black">{signups.filter((s) => s.status === "At yearly limit").length}</div></div>
      </div>

      {owner && (
        <div className="card p-5" data-join-invite>
          <h2 className="mb-1 text-lg font-extrabold">{word("campaigns.join")}</h2>
          <p className="mb-2 text-sm">
            <b>{JOIN_INVITE_ON ? "On" : "Off"}</b>
            {JOIN_INVITE_ON ? "" : ": waiting for Abraham to choose the exact wording."} One separate text per customer (never inside an order text), to customers with order-text consent who aren&rsquo;t on promos. A JOIN reply only sends the confirmation text; YES within 24 hours signs up.
          </p>
          <p className="text-sm text-muted">Draft for the regular invitations (not sent): &ldquo;{joinInviteText()}&rdquo;</p>
          {/* Q60 (Abraham, Dec 1, 2026, 10:32 PM ET): the approved one-time JOIN invite, editable here */}
          <form action={saveJoinInviteAction} className="mt-3" data-join-invite-form>
            <label className="block">
              <span className="label">JOIN Invite Text</span>
              <textarea name="joinInviteText" className="input" rows={3} maxLength={JOIN_INVITE_MAX} defaultValue={await joinInviteTemplate()} />
            </label>
            <p className="mt-1 text-xs text-muted">Sent once to a number that gets order texts. It joins promos only after its owner replies JOIN. JOIN number: (845) 415-7585.</p>
            <button className="btn mt-2" type="submit">Save Invite Text</button>
          </form>
        </div>
      )}

      <div className="card p-5">
        <h2 className="mb-3 text-lg font-extrabold">{word("campaigns.list")}</h2>
        {campaigns.length === 0 ? (
          <p className="text-muted">{word(owner ? "campaigns.emptyOwner" : "campaigns.emptyStaff")}</p>
        ) : (
          <ul className="divide-y divide-line">
            {campaigns.map((c) => {
              const m = messages.get(c.id)!;
              const text = m.text;
              const seg = segments(text);
              const cost = promoCostEstimate(text, m.pictures.length, eligible.length);
              return (
                <li key={c.id} className="py-4" data-campaign={c.id}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-bold">{c.name}</div>
                    <span className="rounded-full bg-bg px-3 py-1 text-xs font-bold">{STATUS[c.status] ?? c.status}</span>
                  </div>
                  {m.pictures.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-2" data-campaign-pictures>
                      {m.pictures.map((p, i) => (
                        <figure key={p.id} className="w-32 text-xs">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={`/api/media/promo/${p.token}.jpg`} alt={p.fileName ?? "Promo picture"} className="h-24 w-32 rounded-lg object-cover" />
                          <figcaption className="mt-0.5 text-muted">
                            {kb(p.jpgBytes)} JPG
                            {owner && p.source === "upload" && p.originalComplete && (
                              <>
                                {" "}
                                · <a className="underline" href={`/api/admin/promo-pictures/${p.id}/original`}>Original</a>
                              </>
                            )}
                          </figcaption>
                        </figure>
                      ))}
                    </div>
                  )}
                  <p className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-bg p-3 text-sm" data-campaign-preview>{text}</p>
                  <p className="mt-1 text-xs text-muted">
                    {seg.chars.toLocaleString("en-US")} of {PROMO_MAX_CHARS.toLocaleString("en-US")} characters. Sends as {cost.kind}
                    {cost.kind === "SMS" ? ` (${seg.segments} segment${seg.segments === 1 ? "" : "s"})` : ` with ${m.pictures.length} picture${m.pictures.length === 1 ? "" : "s"}`} from {smsNumberDisplay()}. Estimated cost {dollars(cost.perCustomer)} per customer, about {dollars(cost.total)} for {eligible.length}. Written {alertDateTime(c.createdAt)}
                    {c.approvedAt ? `. Approved ${alertDateTime(c.approvedAt)}` : ""}
                    {c.sentAt ? `. Sent ${alertDateTime(c.sentAt)}: ${c.sentCount ?? 0} sent, ${c.heldCount ?? 0} waiting for 8 AM, ${c.skippedCount ?? 0} skipped` : ""}.
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {owner && c.status === "draft" && (
                      <form action={approveCampaignAction}><input type="hidden" name="id" value={c.id} /><button className="btn-dark">Approve Wording</button></form>
                    )}
                    {(c.status === "approved" || c.status === "sending") && (
                      <form action={sendCampaignAction}>
                        <input type="hidden" name="id" value={c.id} />
                        <ConfirmSubmit message={`Send this campaign to ${eligible.length} customer${eligible.length === 1 ? "" : "s"} now, as ${cost.kind}? Estimated cost about ${dollars(cost.total)}. This can't be undone.`} className="btn" disabled={!canSend || eligible.length === 0} title={!canSend ? CAMPAIGNS_NOT_ACTIVE : eligible.length === 0 ? "No customer can get a promo right now" : undefined}>
                          Send to {eligible.length} customer{eligible.length === 1 ? "" : "s"}
                        </ConfirmSubmit>
                      </form>
                    )}
                    {(c.status === "sent" || c.status === "sending") && <CampaignHistory id={c.id} />}
                    {owner && (c.status === "draft" || c.status === "approved") && (
                      <form action={cancelCampaignAction}><input type="hidden" name="id" value={c.id} /><ConfirmSubmit message="Cancel this campaign? It will not be sent." className="btn-ghost">Cancel Campaign</ConfirmSubmit></form>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {owner && (
        <div className="card p-5">
          <h2 className="mb-1 text-lg font-extrabold">{word("campaigns.write")}</h2>
          <p className="mb-3 text-sm text-muted">{word("campaigns.writeHelp", { chars: PROMO_MAX_CHARS.toLocaleString("en-US") })}</p>
          <CampaignComposer products={catalog} eligibleCount={eligible.length} baseUrl={config.baseUrl()} fromNumber={smsNumberDisplay()} />
        </div>
      )}

      <div className="card p-5">
        <h2 className="mb-3 text-lg font-extrabold">{word("campaigns.signups")}</h2>
        {signups.length === 0 ? (
          <p className="text-muted">{word("campaigns.signupsEmpty")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-promo-signups>
              <thead><tr><th className="th">Customer</th><th className="th">Phone</th><th className="th">Signed Up</th><th className="th">How</th><th className="th">Promos This Year</th><th className="th">Status</th></tr></thead>
              <tbody>
                {signups.map((s) => (
                  <tr key={s.customerId} className="border-t border-line">
                    <td className="py-2"><a className="underline" href={`/admin/customers/${s.customerId}`}>{s.name || "No name yet"}</a></td>
                    <td>{formatPhone(s.phone)}</td>
                    <td>{s.signedUpAt ? alertDateTime(s.signedUpAt) : ""}</td>
                    <td>{s.source ? SOURCE[s.source] ?? s.source : ""}</td>
                    <td>{s.thisYear} of {PROMOS_PER_YEAR}</td>
                    <td>{s.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

const RESULT: Record<string, string> = { sent: "Sent", held: "Waiting for 8 AM their time", skipped: "Skipped", pending: "Sending" };

/** Campaign history: recipients, skipped customers and why, and delivery results. */
async function CampaignHistory({ id }: { id: number }) {
  const rows = await campaignRecipients(id);
  return (
    <details className="w-full" data-campaign-history>
      <summary className="cursor-pointer text-sm font-semibold">{word("campaigns.results", { count: rows.length })}</summary>
      <table className="mt-2 w-full text-sm">
        <thead>
          <tr><th className="th">Customer</th><th className="th">Phone</th><th className="th">Result</th><th className="th">Delivery</th><th className="th">Why</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.customerId} className="border-t border-line">
              <td className="py-1.5">{r.name || "No name yet"}</td>
              <td>{formatPhone(r.phone)}</td>
              <td>{RESULT[r.status] ?? r.status}</td>
              <td>{r.delivery ?? ""}</td>
              <td>{r.reason ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
