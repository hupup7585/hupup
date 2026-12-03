import { TZ as BUSINESS_TZ } from "@/lib/dates";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, desc, eq, sql } from "drizzle-orm";
import { visibleBoxSql } from "@/lib/vm-privacy";
import { db, schema } from "@/lib/db";
import { requireStaff } from "@/lib/auth";
import { sendOrderInvoiceAction } from "../../orders/[id]/invoice-send-actions";
import { formatPhone } from "@/lib/phone";
import { formatMoney } from "@/lib/money";
import { orderNumber } from "@/lib/orders";
import { CUSTOMER_COLS } from "@/lib/messages";
import { filesForCustomer } from "@/lib/message-files";
import MessageFiles from "@/components/staff/MessageFiles";
import { StatusBadge } from "@/components/StatusBadge";
import { saveCustomerAction, setTestEntryAction } from "../actions";
import DualDate from "@/components/DualDate";
import { dualDateTime, localISO } from "@/lib/dual-date";
import { SOURCE_LABEL, customerConsent, senderNames } from "@/lib/customer-consent";
import { alertDateTime, textingActive } from "@/lib/voicemail";
import { orderPath } from "@/lib/order-path";
import { payState } from "@/lib/pay-label";

export const dynamic = "force-dynamic";

const TZ = BUSINESS_TZ;
const when = (d: Date | string) => dualDateTime(d);

type Event = { at: Date; kind: string; text: string; href?: string };

/** One customer: details (editable), bookings, and a timeline of texts, calls and voicemails. */
import { callOutcomeName } from "@/lib/call-outcomes";

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  await (await import("@/lib/customer-words")).loadWords(); // the status names in the Owner's words (Settings > Wording)
  const staff = await requireStaff(["owner", "secretary"]);
  const id = Number((await params).id);
  const [c] = (await import("@/lib/db-id")).isDbId(id) ? await db.select(CUSTOMER_COLS).from(schema.customers).where(eq(schema.customers.id, id)).limit(1) : [];
  if (!c) notFound();
  const phone = c.phone ?? "";
  const orders = await db
    .select({ id: schema.orders.id, status: schema.orders.status, eventDate: schema.orders.eventDate, subtotalCents: schema.orders.subtotalCents, paidCents: schema.orders.paidCents, channel: schema.orders.channel })
    .from(schema.orders)
    .where(eq(schema.orders.customerId, id))
    .orderBy(desc(schema.orders.eventDate));
  const msgs = await db
    .select({ at: schema.messages.createdAt, direction: schema.messages.direction, body: schema.messages.body, status: schema.messages.status, userId: schema.messages.userId, kind: schema.messages.kind })
    .from(schema.messages)
    .where(eq(schema.messages.contactPhone, phone))
    .orderBy(desc(schema.messages.createdAt))
    .limit(100);
  const calls = (await db.execute(sql`SELECT started_at, outcome FROM call_sessions WHERE from_number = ${phone} ORDER BY started_at DESC LIMIT 100`)).rows as { started_at: string; outcome: string }[];
  // Voicemail arrives with migration 0012; skip quietly until it exists.
  const vms = await db
    .select({ id: schema.voicemails.id, at: schema.voicemails.createdAt, durationSec: schema.voicemails.durationSec, transcription: schema.voicemails.transcription })
    .from(schema.voicemails)
    // M64 (Abraham, Nov 27, 2026): the Owner's personal box never shows on a customer page for anyone else
    .where(and(eq(schema.voicemails.fromNumber, phone), visibleBoxSql(schema.voicemails.boxId, staff)))
    .limit(50)
    .catch(() => []);
  const consent = await customerConsent({ id: c.id, phone: c.phone, smsOptOut: c.smsOptOut });
  const senders = await senderNames(msgs.map((m) => m.userId));
  const timeline: Event[] = [
    ...msgs.map((m) => ({
      at: m.at,
      kind: m.direction === "in" ? "Text from customer" : m.kind === "marketing" ? "Promo text sent" : "Text sent",
      text: m.body + (m.direction === "out" ? ` (${m.status}; sent by ${m.userId ? senders.get(m.userId) ?? "staff" : "System"})` : ""),
    })),
    ...calls.map((k) => ({ at: new Date(k.started_at), kind: "Call", text: callOutcomeName(k.outcome) })),
    ...vms.map((v) => ({ at: v.at, kind: "Voicemail", text: v.transcription || `${v.durationSec}s message`, href: "/admin/voicemail" })),
  ];
  const showMoney = staff.role === "owner";
  // New plan WF-4.2-5: orders, Bookkeeping documents, emails and website inquiries in the same timeline (customerTimelineOn)
  const tl = await import("@/lib/customer-timeline");
  const timelineAll = tl.customerTimelineOn((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>);
  if (timelineAll) {
    const { STATUS_LABEL } = await import("@/lib/status-history");
    timeline.push(...(await tl.moreTimeline(c, { showMoney, booksOk: await (await import("@/lib/books")).canUseBooks(staff).catch(() => false), statusName: (s) => STATUS_LABEL[s] ?? s, orderPath, orderNumber }).catch(() => [])));
  }
  timeline.sort((a, b) => b.at.getTime() - a.at.getTime());
  const payOpts = (await import("@/lib/pay-label")).payStateOpts((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>, staff.role); // PA-13
  const { mergeLinks } = await import("@/lib/duplicate-customers");
  const merges = await mergeLinks(c.id).catch(() => ({ mergedIn: [] as number[], mergedInto: null as number | null }));
  // Deep check A-33: the Owner's customer data box (download always; erase only while the switch is on)
  const privacy = await import("@/lib/customer-privacy");
  const eraseOn = privacy.privacyEraseOn((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>);
  const { erasePersonalAction } = await import("./privacy-actions");
  // Deep check A-18: store credit (only when the Owner turned it on)
  const wd = await import("@/lib/weather-day");
  const credit = wd.creditOn((await (await import("@/lib/settings")).getSettings()) as never) ? await wd.creditOf(c.id).catch(() => null) : null;
  const { useCreditAction } = await import("@/app/admin/(app)/calendar/weather/actions");
  const creditOrderNo = (await import("@/lib/order-number")).orderNumber;
  // Deep check AD-06 (b): a read-only copy of the merged records' consent and Terms records, when the Owner turned it on
  // New plan WF-4.2-3 / WF-4.2-4: more contacts and a customer type (only when the Owner turned it on)
  const cc = await import("@/lib/customer-contacts");
  const ccSettings = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  const contactsBox = cc.contactsOn(ccSettings)
    ? {
        list: await cc.listContacts(c.id),
        types: cc.customerTypes(ccSettings.customerTypes),
        type: (await db.select({ t: schema.customers.customerType }).from(schema.customers).where(eq(schema.customers.id, c.id)).limit(1))[0]?.t ?? "",
        actions: await import("./contact-actions"),
      }
    : null;
  // Main proof part 1 (CR-B25, CR-B26, CR-B27): the Profile box, only for the parts the Owner turned on
  const rp = await import("@/lib/record-profiles");
  const profileBox =
    rp.customerProfileExtrasOn(ccSettings) || rp.orgBillingDetailsOn(ccSettings) || rp.venueDetailsOn(ccSettings)
      ? {
          extras: rp.customerProfileExtrasOn(ccSettings) ? await rp.customerExtras(c.id) : null,
          sources: rp.referralSources(ccSettings.referralSourceList),
          billing: rp.orgBillingDetailsOn(ccSettings) ? { ...(await rp.orgBilling(c.id)), billedFor: await rp.billedFor(c.id) } : null,
          venues: rp.venueDetailsOn(ccSettings) ? await Promise.all((await (await import("@/lib/saved-venues")).customerVenues(c.id)).map(async (v) => ({ ...v, d: await rp.venueDetails(v.contactId) }))) : null,
          actions: await import("./profile-actions"),
        }
      : null;
  const legalCopy = merges.mergedIn.length &&(await (await import("@/lib/duplicate-customers")).mergeConsentChoice()) === "show" ? await (await import("@/lib/duplicate-customers")).mergedLegalRecords(merges.mergedIn).catch(() => []) : [];

  return (
    <div className="w-full">
      <Link href="/admin/customers" className="text-sm font-semibold text-navy hover:underline">← Customers</Link>
      {(merges.mergedInto || merges.mergedIn.length > 0) && (
        <div className="card mt-2 p-3 text-sm" data-merge-links>
          {merges.mergedInto && (
            <div className="font-semibold">
              This record was merged into <Link className="text-navy underline" href={`/admin/customers/${merges.mergedInto}`}>customer number {merges.mergedInto}</Link>. Its consent and terms records stay here as written.
            </div>
          )}
          {merges.mergedIn.length > 0 && (
            <div>
              Merged into this record:{" "}
              {merges.mergedIn.map((m, i) => (
                <span key={m}>{i ? ", " : ""}<Link className="font-semibold text-navy underline" href={`/admin/customers/${m}`}>customer number {m}</Link></span>
              ))}{" "}
              (their consent and terms records stay on those pages as written).
            </div>
          )}
          {legalCopy.length > 0 && (
            <div className="mt-2" data-legal-copy>
              <div className="font-semibold">Consent and Terms Records on the Merged Records (Read Only)</div>
              <ul className="mt-1 list-disc pl-5">
                {legalCopy.map((r) => (
                  <li key={`${r.kind}-${r.id}`}>
                    {r.kind}: {r.detail}{r.phone ? `, phone ${r.phone}` : ""}, {dualDateTime(new Date(r.at))} (customer number {r.customerId})
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      {contactsBox && (
        <section id="contacts" className="card mt-3 p-3 text-sm" data-customer-contacts>
          <h2 className="font-bold">Contacts</h2>
          <form action={contactsBox.actions.setCustomerTypeAction} className="mt-2 flex flex-wrap items-end gap-2">
            <input type="hidden" name="customerId" value={c.id} />
            <label className="block">
              <span className="block text-xs font-semibold">Customer Type</span>
              <select name="type" className="input" defaultValue={contactsBox.type}>
                <option value="">None</option>
                {contactsBox.type && !contactsBox.types.some((t) => t.toLowerCase() === contactsBox.type.toLowerCase()) && <option value={contactsBox.type}>{contactsBox.type} (no longer on the list)</option>}
                {contactsBox.types.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </label>
            <button className="btn-ghost">Save Type</button>
          </form>
          {contactsBox.list.length > 0 ? (
            <ul className="mt-3 space-y-1">
              {contactsBox.list.map((k) => (
                <li key={k.id} className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{cc.CONTACT_KIND_LABEL[k.kind as keyof typeof cc.CONTACT_KIND_LABEL] ?? k.kind}:</span>
                  <span>{k.kind === "phone" ? formatPhone(k.value) : k.value}</span>
                  {k.label && <span className="text-slate-500">({k.label})</span>}
                  <form action={contactsBox.actions.removeContactAction}>
                    <input type="hidden" name="customerId" value={c.id} />
                    <input type="hidden" name="contactId" value={k.id} />
                    <button className="text-xs font-semibold text-coral underline">Remove</button>
                  </form>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-slate-500">No other contacts yet.</p>
          )}
          <form action={contactsBox.actions.addContactAction} className="mt-3 flex flex-wrap items-end gap-2">
            <input type="hidden" name="customerId" value={c.id} />
            <label className="block">
              <span className="block text-xs font-semibold">Kind</span>
              <select name="kind" className="input" defaultValue="phone">
                {cc.CONTACT_KINDS.map((k) => (
                  <option key={k} value={k}>{cc.CONTACT_KIND_LABEL[k]}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="block text-xs font-semibold">Contact</span>
              <input name="value" className="input" maxLength={cc.CONTACT_MAX} autoComplete="off" />
            </label>
            <label className="block">
              <span className="block text-xs font-semibold">Note (Optional)</span>
              <input name="label" className="input" maxLength={cc.LABEL_MAX} autoComplete="off" placeholder="Office, Wife, Camp director" />
            </label>
            <button className="btn-ghost">Add Contact</button>
          </form>
        </section>
      )}
      {profileBox && (
        <section id="profile" className="card mt-3 p-3 text-sm" data-customer-profile>
          <h2 className="font-bold">Profile</h2>
          {profileBox.extras && (
            <form action={profileBox.actions.saveCustomerExtrasAction} className="mt-2 grid gap-2 sm:grid-cols-2" data-profile-extras>
              <input type="hidden" name="customerId" value={c.id} />
              {profileBox.extras.blocked && (
                <p className="sm:col-span-2 font-semibold text-[#C83A2F]" role="alert">
                  Blocked{profileBox.extras.blockedAt ? ` since ${dualDateTime(new Date(profileBox.extras.blockedAt))}` : ""}: {profileBox.extras.blockedReason}
                </p>
              )}
              <label className="block">
                <span className="block text-xs font-semibold">Tags (Comma Between Each)</span>
                <input name="tags" className="input" maxLength={400} defaultValue={profileBox.extras.tags.join(", ")} autoComplete="off" />
              </label>
              <label className="block">
                <span className="block text-xs font-semibold">Referral Source</span>
                {profileBox.sources.length ? (
                  <select name="referralSource" className="input" defaultValue={profileBox.extras.referralSource}>
                    <option value="">None</option>
                    {profileBox.extras.referralSource && !profileBox.sources.some((x) => x.toLowerCase() === profileBox.extras!.referralSource.toLowerCase()) && <option value={profileBox.extras.referralSource}>{profileBox.extras.referralSource}</option>}
                    {profileBox.sources.map((x) => (
                      <option key={x} value={x}>{x}</option>
                    ))}
                  </select>
                ) : (
                  <input name="referralSource" className="input" maxLength={60} defaultValue={profileBox.extras.referralSource} autoComplete="off" />
                )}
              </label>
              <label className="block sm:col-span-2">
                <span className="block text-xs font-semibold">Billing Address</span>
                <input name="billingAddress" className="input w-full" maxLength={200} defaultValue={profileBox.extras.billingAddress} autoComplete="off" />
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" name="blocked" defaultChecked={profileBox.extras.blocked} /> <span className="font-semibold">Blocked</span>
              </label>
              <label className="block">
                <span className="block text-xs font-semibold">Reason (Needed When Blocked)</span>
                <input name="blockedReason" className="input" maxLength={120} defaultValue={profileBox.extras.blockedReason} autoComplete="off" />
              </label>
              <div className="sm:col-span-2">
                <button className="btn-ghost">Save Profile</button>
              </div>
            </form>
          )}
          {profileBox.billing && (
            <form action={profileBox.actions.saveOrgBillingAction} className="mt-3 grid gap-2 border-t pt-3 sm:grid-cols-2" data-profile-billing>
              <input type="hidden" name="customerId" value={c.id} />
              <label className="flex items-center gap-2">
                <input type="checkbox" name="poRequired" defaultChecked={profileBox.billing.poRequired} /> <span className="font-semibold">Purchase Order Required</span>
              </label>
              <label className="block">
                <span className="block text-xs font-semibold">Purchase Order Number</span>
                <input name="poNumber" className="input" maxLength={40} defaultValue={profileBox.billing.poNumber} autoComplete="off" />
              </label>
              <label className="block">
                <span className="block text-xs font-semibold">Purchase Order Notes</span>
                <input name="poNotes" className="input" maxLength={120} defaultValue={profileBox.billing.poNotes} autoComplete="off" />
              </label>
              <label className="block">
                <span className="block text-xs font-semibold">Bill to Customer Number (Consolidated Billing)</span>
                <input name="billToCustomerId" className="input" maxLength={10} inputMode="numeric" defaultValue={profileBox.billing.billToCustomerId ?? ""} autoComplete="off" />
              </label>
              {profileBox.billing.billedFor.length > 0 && (
                <p className="sm:col-span-2">
                  This customer is billed for:{" "}
                  {profileBox.billing.billedFor.map((b, i) => (
                    <span key={b.id}>
                      {i ? ", " : ""}
                      <Link href={`/admin/customers/${b.id}`} className="font-semibold text-navy underline">{b.name ?? `Customer ${b.id}`}</Link>
                    </span>
                  ))}
                </p>
              )}
              <div className="sm:col-span-2">
                <button className="btn-ghost">Save Billing Details</button>
              </div>
            </form>
          )}
          {profileBox.venues && (
            <div className="mt-3 border-t pt-3" data-profile-venues>
              <h3 className="font-semibold">Venue Details</h3>
              {profileBox.venues.length === 0 && <p className="text-slate-500">No saved addresses yet. Add one in the Contacts box.</p>}
              {profileBox.venues.map((v) => (
                <form key={v.contactId} action={profileBox.actions.saveVenueDetailsAction} className="mt-2 grid gap-2 sm:grid-cols-2">
                  <input type="hidden" name="customerId" value={c.id} />
                  <input type="hidden" name="contactId" value={v.contactId} />
                  <p className="sm:col-span-2 font-semibold">{v.name}{v.name !== v.address ? `: ${v.address}` : ""}</p>
                  <label className="block sm:col-span-2">
                    <span className="block text-xs font-semibold">Access Instructions</span>
                    <input name="accessInstructions" className="input w-full" maxLength={500} defaultValue={v.d.accessInstructions} autoComplete="off" />
                  </label>
                  <label className="block">
                    <span className="block text-xs font-semibold">Map Pin (Latitude, Longitude)</span>
                    <input name="mapPin" className="input" maxLength={40} defaultValue={v.d.mapPin} autoComplete="off" />
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" name="permitRequired" defaultChecked={v.d.permitRequired} /> <span className="font-semibold">Permit Required</span>
                  </label>
                  <label className="block">
                    <span className="block text-xs font-semibold">Permit Notes</span>
                    <input name="permitNotes" className="input" maxLength={120} defaultValue={v.d.permitNotes} autoComplete="off" />
                  </label>
                  <label className="block">
                    <span className="block text-xs font-semibold">Surface</span>
                    <input name="surface" className="input" maxLength={60} defaultValue={v.d.surface} autoComplete="off" />
                  </label>
                  <label className="block sm:col-span-2">
                    <span className="block text-xs font-semibold">Power</span>
                    <input name="power" className="input w-full" maxLength={120} defaultValue={v.d.power} autoComplete="off" />
                  </label>
                  <div className="sm:col-span-2">
                    <button className="btn-ghost">Save Venue Details</button>
                  </div>
                </form>
              ))}
            </div>
          )}
        </section>
      )}
      {staff.role === "owner" && (
        <details className="card mt-3 p-3 text-sm" data-customer-privacy>
          <summary className="cursor-pointer font-bold">Customer Data (Owner)</summary>
          <a className="mt-2 inline-block font-semibold text-navy underline" href={`/api/admin/customers/${c.id}/export`} data-customer-export>Download Everything About This Customer (Excel)</a>
          {eraseOn && (
            <form action={erasePersonalAction} className="mt-3 space-y-2" data-customer-erase>
              <input type="hidden" name="customerId" value={c.id} />
              <p>Erase personal details: the name, phone, email, address and notes, the other contacts, and the orders&rsquo; text number and delivery address. Orders, payments, invoices and the consent history are kept. To confirm, type: <b>{privacy.eraseConfirmWords(c.id)}</b></p>
              <input name="confirm" className="input" autoComplete="off" aria-label="Type to confirm" />
              <button className="btn-ghost text-coral">Erase Personal Details</button>
            </form>
          )}
        </details>
      )}
      {credit && credit.entries.length > 0 && (
        <div className="card mt-3 p-3 text-sm" data-store-credit>
          <div className="font-bold">Store Credit: ${(credit.balanceCents / 100).toFixed(2)}</div>
          <ul className="mt-1 list-disc pl-5">{credit.entries.map((e, i) => <li key={i}>{e.used ? "Used" : "Given"} ${(e.cents / 100).toFixed(2)}{e.orderId ? ` (order number ${creditOrderNo(e.orderId)})` : ""}, {dualDateTime(new Date(e.at))}</li>)}</ul>
          {credit.balanceCents > 0 && (
            <form action={useCreditAction} className="mt-2 flex flex-wrap items-end gap-2">
              <input type="hidden" name="customerId" value={c.id} />
              <label className="block"><span className="label">Amount Used</span><input name="amount" inputMode="decimal" className="input" /></label>
              <label className="block"><span className="label">On Order Number</span><input name="orderNumber" inputMode="numeric" className="input" /></label>
              <button className="btn-ghost">Mark Credit Used</button>
            </form>
          )}
        </div>
      )}
      <div className="mb-5 mt-1 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-black sm:text-3xl">
          {c.name || "Unknown caller"}
          {c.isTest && <span data-test-entry className="ml-3 rounded-full bg-bg px-3 py-1 align-middle text-sm font-bold text-muted ring-1 ring-line">Test entry</span>}
        </h1>
        <div className="flex flex-wrap gap-2 text-sm">
          {phone && <a className="btn-ghost" href={`tel:${phone}`}>Call {formatPhone(phone)}</a>}
          {phone && <Link className="btn-ghost" href={`/admin/messages?p=${encodeURIComponent(phone)}`}>Texts</Link>}
          <Link className="btn" href="/admin/pos">+ New Booking</Link>
          {staff.role === "owner" && (
            <form action={setTestEntryAction}>
              <input type="hidden" name="id" value={c.id} />
              <input type="hidden" name="isTest" value={c.isTest ? "0" : "1"} />
              <ConfirmSubmit message={c.isTest ? "Mark this customer as real (not a test entry)?" : "Mark this customer as a test entry? Test entries get no promo texts."} className="btn-ghost">{c.isTest ? "Not a Test Entry" : "Mark as Test Entry"}</ConfirmSubmit>
            </form>
          )}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <form action={saveCustomerAction} className="card grid gap-3 p-5">
          <input type="hidden" name="id" value={c.id} />
          <label className="block"><span className="label">Name</span><input name="name" defaultValue={c.name ?? ""} className="input" /></label>
          <label className="block"><span className="label">Email</span><input name="email" type="email" defaultValue={c.email ?? ""} className="input" /></label>
          <label className="block"><span className="label">Address</span><input name="address" defaultValue={c.address ?? ""} className="input" /></label>
          <label className="block"><span className="label">Notes</span><textarea name="notes" rows={3} defaultValue={c.notes ?? ""} className="input" /></label>
          <p className="text-sm text-muted">
            Customer since <DualDate yi iso={localISO(new Date(c.createdAt))} />.
          </p>
          <button className="btn-dark w-fit">Save</button>
        </form>

        <div className="card p-5">
          <h2 className="mb-3 text-lg font-black">Bookings ({orders.length})</h2>
          {!orders.length && <p className="text-muted">No bookings yet.</p>}
          <ul className="divide-y divide-line">
            {orders.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <Link href={orderPath(o.id)} className="flex items-center gap-2 font-semibold hover:underline">
                  {orderNumber(o.id)} <StatusBadge status={o.status} paidCents={o.paidCents} />
                </Link>
                <span className="text-sm text-muted">
                  <DualDate iso={o.eventDate} /> · {o.channel === "PHONE" ? "Booked by phone" : o.channel === "WEB" ? "Booked on the website" : "Booked in person"}
                  {showMoney && ` · ${payState(o, payOpts).label}`}
                </span>
                {/* Send invoice (Abraham, Nov 29, 2026, 12:19 AM): any order, any time; logged on the order */}
                {o.status !== "CANCELLED" && (
                  <form action={sendOrderInvoiceAction.bind(null, o.id)} data-customer-send-invoice>
                    <ConfirmSubmit message={`Email the invoice for order ${orderNumber(o.id)} to ${c.email || "the customer"}?`} className="text-sm font-semibold text-navy underline">Send Invoice</ConfirmSubmit>
                  </form>
                )}
              </li>
            ))}
          </ul>
          {staff.role === "owner" && (
            <p className="mt-3 text-sm" data-customer-new-invoice>
              <Link className="font-semibold text-navy underline" href="/admin/bookkeeping?tab=invoices">New Invoice for Any Amount</Link>{" "}
              <span className="text-muted">(Bookkeeping, Invoices: free lines with your own description and price, discount, tax, then issue and email it).</span>
            </p>
          )}
        </div>
      </div>

      {await (async () => {
        // Pictures and files sent or received by text (Abraham, Nov 16, 2026)
        const files = await filesForCustomer(c.id);
        if (!files.length) return null;
        return (
          <div className="card mt-4 p-5" data-customer-text-files>
            <h2 className="mb-1 text-lg font-black">Files From Texts ({files.length})</h2>
            <p className="text-sm text-muted">Pictures and files sent to or received from this customer by text.</p>
            <MessageFiles files={files} />
          </div>
        );
      })()}

      <div className="card mt-4 p-5" data-text-consent>
        <h2 className="mb-3 text-lg font-black">Text Messages</h2>
        {!textingActive() && <p className="mb-3 rounded-lg bg-[#FFF8E1] px-3 py-2 text-sm text-[#5C4600]"><b>Not active yet: waiting for Twilio A2P approval</b><span className="block">No texts go out until then; consent is still recorded.</span></p>}
        {consent.blocked && <p className="mb-3 rounded-lg bg-[#FFE6E4] px-3 py-2 text-sm font-semibold text-[#C83A2F]">Blocked: this number replied STOP, so no texts of any kind go to it.</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          {([["Order texts", consent.order], ["Promo texts", consent.promo]] as const).map(([label, p]) => (
            <div key={label} className="rounded-xl border border-line p-4" data-consent-program={label}>
              <div className="text-sm text-muted">{label}</div>
              <div className="text-lg font-black">{p.status}</div>
              {p.since && <div className="text-sm">Since {alertDateTime(p.since)}{p.source ? `, ${p.source}` : ""}</div>}
              {p.lastOptOut && <div className="text-sm text-muted">Last unsubscribed {alertDateTime(p.lastOptOut.at)} ({p.lastOptOut.how})</div>}
            </div>
          ))}
        </div>
        {consent.requests.length > 0 && (
          <div className="mt-3" data-confirmation-requests>
            <h3 className="text-sm font-bold">Confirmation Texts</h3>
            <ul className="mt-1 divide-y divide-line text-sm">
              {consent.requests.map((r) => (
                <li key={r.id} className="py-2">
                  <b>{alertDateTime(r.requestedAt)}</b>: {r.program}, {r.status}. Expires {alertDateTime(r.expiresAt)}
                  {r.resolvedAt ? `; resolved ${alertDateTime(r.resolvedAt)}` : ""}.
                  {r.how ? <span className="block text-muted">Requested: {r.how}</span> : null}
                </li>
              ))}
            </ul>
          </div>
        )}
        {consent.history.length > 0 && (
          <details className="mt-3">
            <summary className="cursor-pointer text-sm font-semibold">Consent History ({consent.history.length}), Kept as Proof</summary>
            <ul className="mt-2 divide-y divide-line text-sm">
              {consent.history.map((h) => (
                <li key={h.id} className="py-2">
                  <b>{alertDateTime(h.createdAt)}</b>: {h.scope === "marketing" ? "Promo texts" : "Order texts"} {h.action === "opt_in" ? "yes" : "no"}, {SOURCE_LABEL[h.source] ?? h.source}
                  {h.keyword ? ` (texted ${h.keyword})` : ""}{h.response ? `, ${h.response}` : ""}
                  {h.wording ? <span className="block text-muted">Wording: &ldquo;{h.wording}&rdquo;</span> : null}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>

      <div className="card mt-4 p-5">
        <h2 className="mb-3 text-lg font-black">Timeline</h2>
        {!timeline.length && <p className="text-muted">{timelineAll ? "Nothing yet." : "No texts, calls or voicemails yet."}</p>}
        <ol className="space-y-2">
          {timeline.map((e, i) => (
            <li key={i} className="flex gap-3 text-[15px]">
              <span className="w-56 shrink-0 text-sm text-muted"><DualDate yi at={e.at} stack /></span>
              <span className="w-36 shrink-0 font-semibold">{e.kind}</span>
              <span className="min-w-0 break-words">{e.href ? <Link className="hover:underline" href={e.href}>{e.text}</Link> : e.text}</span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
