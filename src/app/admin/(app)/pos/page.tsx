import { bookingLock } from "@/lib/jewish-calendar";
import { calendarNow } from "@/lib/clock";
import { getSettings } from "@/lib/settings";
import { requireAdmin } from "@/lib/auth";
import { asc, eq } from "drizzle-orm";
import { webConsentCopy } from "@/lib/sms-terms-v2";
import { smsNumberDisplay } from "@/lib/sms-number";
import { db, schema } from "@/lib/db";
import { isValidISO, todayISO } from "@/lib/dates";
import PosForm from "./PosForm";
import { loadWords, word } from "@/lib/customer-words";
/** The New booking words passed to the form (Settings > Wording, New booking words). */
const NEW_BOOKING_WORDS = ["dateLabel", "customerHeading", "name", "phone", "email", "address", "notes", "termsLabel", "paymentHeading", "amountReceived", "pay_cash", "pay_check", "pay_card", "pay_later", "pay_link", "pay_hold", "bookButton", "taxExempt", "taxExemptExplain", "exemptNumber", "exemptFile", "holdLength", "holdExact", "billingDelivery", "billingHome", "billingExplain"];
import { POS_PAY_CHOICES, posPayChoicesOff } from "@/lib/pos-pay-choices";
import { trustedMsg } from "@/lib/url-message";
import { savePosPayChoicesAction } from "./pay-choices-actions";
import { itemPhoto } from "@/lib/item-name";
import { orderNumber } from "@/lib/orders";
import { writtenShabbos } from "@/lib/written-shabbos";
import { formatMoney } from "@/lib/money";
import { removeTemplateAction } from "./template-actions";

/** Month calendar date picker (Abraham, Nov 17, 2026): preview only until he approves the screenshot. */
const MONTH_CALENDAR_LIVE_APPROVED = true; // approved by Abraham, Nov 17, 2026

export default async function PosPage({ searchParams }: { searchParams: Promise<{ date?: string; product?: string; ok?: string; oks?: string; err?: string; errs?: string; edit?: string; quote?: string; copy?: string; part?: string | string[]; template?: string; package?: string }> }) {
  const staff = await requireAdmin(); // Code audit M9
  await loadWords(); // New booking's words in the Owner's words (Settings > Wording)
  const sp = await searchParams;
  const [cats, prods] = await Promise.all([
    db.select().from(schema.categories).orderBy(asc(schema.categories.sortOrder), asc(schema.categories.id)),
    db.select().from(schema.products).where(eq(schema.products.active, true)).orderBy(asc(schema.products.sortOrder), asc(schema.products.id)),
  ]);
  const settings = await getSettings();
  const { addonsNeedMaze } = await import("@/lib/laser-addon-rules");
  const addonsMazeOnly = await addonsNeedMaze(db as never);
  const lock = bookingLock(calendarNow(), settings);
  const payOff = posPayChoicesOff(settings.posPayChoicesOff);
  // Edit order (Abraham, Nov 30, 2026, 10:05 PM ET): the same first page, filled in with the order (Owner, Secretary)
  const editId = sp.edit && /^\d{1,9}$/.test(sp.edit) ? Number(sp.edit) : null;
  const { canEditOrder, editPrefill, editRights } = await import("@/lib/edit-order");
  const editSt = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  const rights = editId ? await editRights(staff, editSt) : undefined;
  const editing = editId ? await editPrefill(editId, rights) : null;
  const editStatus = editing ? (await db.select({ status: schema.orders.status, customerId: schema.orders.customerId }).from(schema.orders).where(eq(schema.orders.id, editing.orderId)).limit(1))[0] : null;
  if (editId && (!editing || !editStatus || !canEditOrder(staff.role, editStatus.status, editSt, rights))) {
    return (
      <div className="w-full">
        <h1 className="mb-5 text-2xl font-black sm:text-3xl">Edit Order</h1>
        <p className="card p-4 font-semibold" data-edit-refused>{!editing ? "Order not found." : "This order can't be edited (it is cancelled, or a phone cart still being booked), or only the Owner and the Secretary can edit it."}</p>
      </div>
    );
  }
  // Deep audit (Dec 1, 2026): an item on the order that was turned off in Catalog since still shows while editing, so it
  // can be kept or taken off (never added to: the save refuses more of a turned-off item)
  const offIds = editing ? Object.keys(editing.items).map(Number).filter((id) => !prods.some((p) => p.id === id)) : [];
  const { inArray } = await import("drizzle-orm");
  const offOnOrder = offIds.length ? (await db.select().from(schema.products).where(inArray(schema.products.id, offIds))).map((p) => ({ ...p, name: `${p.name} (turned off in Catalog)` })) : [];
  const shownProds = [...prods, ...offOnOrder];
  const [homeRow] = editing && editStatus?.customerId ? await db.select({ address: schema.customers.address }).from(schema.customers).where(eq(schema.customers.id, editStatus.customerId)).limit(1) : [];
  // New plan WF-4.4-7 / WF-4.4-8: Save as Quote and the saved quotes (only when the Owner turned it on; new bookings only)
  const pq = await import("@/lib/pos-quotes");
  const quotesOn = !editing && pq.posQuotesOn(settings as unknown as Record<string, unknown>);
  const quoteId = quotesOn && sp.quote && /^\d{1,9}$/.test(sp.quote) ? Number(sp.quote) : null;
  const quotePrefill = quoteId ? await pq.quotePrefill(quoteId) : null;
  const savedQuotes = quotesOn ? await pq.recentQuotes(20) : [];
  // New plan WF-4.4-11: someone else opened this order to edit in the last 15 minutes (only while editPresenceOn is on)
  const { editPresenceOn, noteEditOpened, EDIT_PRESENCE_MINUTES, editLockOn, editLockRefusal } = await import("@/lib/edit-order");
  // Main proof 4, A325: with editLockOn the open is recorded too (it is how the lock is held); Off = as before
  const lockOn = Boolean(editing) && editLockOn(editSt);
  const otherEditor = editing && (editPresenceOn(editSt) || lockOn) ? await noteEditOpened(editing.orderId, staff.userId ?? null).catch(() => null) : null;
  const lockedBy = editing && lockOn ? await editLockRefusal(editing.orderId, staff.userId ?? null).catch(() => null) : null;
  const ok = trustedMsg(sp.ok, sp.oks);
  const err = trustedMsg(sp.err, sp.errs);
  // New plan A293 / CR-B52 and A294: a new booking filled from an old order (chosen parts) or from an order template
  const oc = await import("@/lib/order-copy");
  const stRec = settings as unknown as Record<string, unknown>;
  const copyId = !editing && !quotePrefill && oc.orderDuplicateOn(stRec) && sp.copy && /^\d{1,9}$/.test(sp.copy) ? Number(sp.copy) : null;
  const templateId = !editing && !quotePrefill && !copyId && oc.orderTemplatesOn(stRec) && sp.template && /^\d{1,9}$/.test(sp.template) ? Number(sp.template) : null;
  // New plan A250 (packageLinkOn, Off): /admin/pos?package=<item number> fills in that package
  const packageId = !editing && !quotePrefill && !copyId && !templateId && oc.packageLinkOn(stRec) && sp.package && /^\d{1,9}$/.test(sp.package) ? Number(sp.package) : null;
  const copySeed = copyId ? await oc.copyPrefill(copyId, oc.parseParts(Array.isArray(sp.part) ? sp.part.join(",") : sp.part)) : templateId ? await oc.templatePrefill(templateId) : packageId ? await oc.packagePrefill(packageId, stRec.packageContents) : null;
  const templates = !editing && oc.orderTemplatesOn(stRec) ? await oc.listTemplates() : [];
  return (
    <div className="w-full">
      <h1 className="mb-5 text-2xl font-black sm:text-3xl">{editing ? `Edit Order Number ${orderNumber(editing.orderId)}` : "New Booking"}</h1>
      {lockedBy && (
        <p className="card mb-5 border-2 border-[#C83A2F] p-4 font-semibold text-[#5C1A14]" role="alert" data-edit-locked>
          {lockedBy.replace(/^Not saved\. /, "").replace(/ Nothing was changed\.$/, "")} Your save will be refused until then.
        </p>
      )}
      {!lockedBy && otherEditor && editPresenceOn(editSt) && (
        <p className="card mb-5 border-2 border-[#E8C76A] bg-[#FFF8E1] p-4 font-semibold" role="alert" data-edit-presence>
          {otherEditor.name} opened this order to edit at {otherEditor.at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" })} (in the last {EDIT_PRESENCE_MINUTES} minutes). Check with them first. If they save before you, your save is stopped so nothing is lost.
        </p>
      )}
      {lock.locked && (
        <p className="card mb-5 border-2 border-[#C83A2F] p-4 font-semibold text-[#5C1A14]" data-booking-locked>
          {/* Admin bug 5 (Z15): written "Shabbos" */}
          Booking is closed on {writtenShabbos(String(lock.reason))}. It opens again {lock.opensAt ? `at ${lock.opensAt.toLocaleString("en-US", { weekday: "long", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" })}` : `after ${writtenShabbos(String(lock.reason))}`}. This happens by itself; nothing to switch.
        </p>
      )}
      {copySeed && (
        <p className="card mb-5 p-4 text-sm font-semibold" data-pos-copy>
          {copySeed.from.kind === "order" ? `Filled from ${copySeed.from.label}.` : copySeed.from.kind === "package" ? `Filled with the package ${copySeed.from.label}.` : `Filled from the template ${copySeed.from.label}.`} Pick the date. Nothing is booked, charged or sent until you book it.
        </p>
      )}
      {(copyId || templateId || packageId) && !copySeed && <p className="card mb-5 p-3 text-sm font-semibold" data-pos-copy-missing>That order, template or package was not found.</p>}
      <PosForm
        words={Object.fromEntries(NEW_BOOKING_WORDS.map((k) => [k, word(`newbooking.${k}`)]))}
        payChoicesOff={payOff}
        showPhotos={settings.posItemPhotosOn !== false && String(settings.posItemPhotosOn) !== "false"}
        subRent={editing ? undefined : await (async () => { const ex = (await import("@/lib/overbooking")).overbookExtras(settings as unknown as Record<string, unknown>, staff.role); return ex.size ? Object.fromEntries(ex) : undefined; })() /* Main proof 4, A259: "never" = none, as today */}
        pickerStyle={(["full", "nameOnly", "list"] as const).find((v) => v === String((settings as { posPickerStyle?: unknown }).posPickerStyle)) ?? "full"}
        availableSize={(["large", "medium", "small"] as const).find((v) => v === String((settings as { posAvailableSize?: unknown }).posAvailableSize)) ?? "large"}
        today={todayISO()}
        initialDate={sp.date && isValidISO(sp.date) ? sp.date : ""}
        initialProduct={sp.product ? Number(sp.product) : null}
        categories={cats.map((c) => ({ id: c.id, name: c.name }))}
        // Item photos (Abraham, Nov 28, 2026, 8:03 PM): the Catalog photo, else the category photo
        photos={Object.fromEntries(shownProds.map((p) => [p.id, itemPhoto(p, cats.find((c) => c.id === p.categoryId))]))}
        holdExplain={(await import("@/lib/staff-hold")).STAFF_HOLD_EXPLAIN}
        addonsMazeOnly={addonsMazeOnly}
        rentalTimes={(await import("@/lib/rental-days")).rentalTimes(settings as unknown as Record<string, unknown>)}
        itemTypes={String((settings as { itemTypes?: unknown }).itemTypes ?? "")}
        products={shownProds.map((p) => ({ id: p.id, categoryId: p.categoryId, name: p.name, priceCents: p.priceCents, quantity: p.quantity }))}
        askTerms={await (await import("@/lib/terms-scope")).termsOnFor("booking")}
        offerThuSun={Boolean(settings.offerThuSunOn)}
        alternatives={(settings as unknown as Record<string, unknown>).posAlternativesOn === true}
        readBack={(settings as unknown as Record<string, unknown>).posReadBackOn === true}
        quotes={quotesOn ? { prefill: quotePrefill } : undefined}
        copy={copySeed}
        // New plan A458 (surfaceAccessoriesOn, Off = no list, as today): the setup surface, staff only
        surfaces={await (async () => {
          if ((settings as unknown as Record<string, unknown>).surfaceAccessoriesOn !== true) return undefined;
          const SR = await import("@/lib/surface-rules");
          const [row] = editing ? await db.select({ d: schema.orders.eventDetails }).from(schema.orders).where(eq(schema.orders.id, editing.orderId)).limit(1) : [];
          return { options: SR.SURFACES.map((v) => ({ value: v, label: SR.SURFACE_LABEL[v] })), initial: SR.surfaceOf(((row?.d ?? {}) as Record<string, unknown>).surfaceKey) ?? "" };
        })()}
        monthCalendar={MONTH_CALENDAR_LIVE_APPROVED || process.env.VERCEL_ENV !== "production"}
        monthView={(await import("@/lib/past-booking")).calendarMonthView(settings as unknown as Record<string, unknown>)}
        pastOk={(await import("@/lib/past-booking")).pastOkFor(staff.role, settings as unknown as Record<string, unknown>)}
        edit={editing ? { ...editing, isOwner: staff.role === "owner", homeAddress: homeRow?.address ?? null } : undefined}
        consent={{ transactionalText: webConsentCopy().transactional, marketingText: webConsentCopy().marketing, smsNumber: smsNumberDisplay() }}
        // Setup (Abraham, Dec 1, 2026): the Owner's Setup service, new bookings only; none with a price = no box
        setup={editing ? null : await (async () => { const m = await import("@/lib/setup-addon"); const s = await m.setupService(); return s ? { name: s.name, firstCents: s.priceCents, additionalCents: s.additionalCents } : null; /* the KJ price until the address is checked: then the live total's price */ })().then(async (x) => ((await (await import("@/lib/money-alternatives")).setupOfferedOn("admin")) ? x : null) /* Y47: Setup off in Admin */)}
      />
      {templates.length > 0 && (
        <section className="card mt-6 p-4 text-sm" data-pos-templates>
          <h2 className="mb-2 font-bold">Order Templates</h2>
          <ul className="space-y-1">
            {templates.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-2">
                <a className="font-semibold text-navy underline" href={`/admin/pos?template=${t.id}`}>{t.name}</a>
                <span className="text-muted">{Object.values(t.items ?? {}).reduce((a, b) => a + b, 0)} items</span>
                <form action={removeTemplateAction}>
                  <input type="hidden" name="id" value={t.id} />
                  <button className="text-xs text-navy underline" type="submit">Remove From List</button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      )}
      {quoteId && !quotePrefill && <p className="card mt-4 p-3 text-sm font-semibold" data-pos-quote-missing>That quote is not on the list.</p>}
      {quotesOn && savedQuotes.length > 0 && (
        <section className="card mt-6 p-4 text-sm" data-pos-saved-quotes>
          <h2 className="mb-2 font-bold">Saved Quotes</h2>
          <ul className="space-y-1">
            {savedQuotes.map((q) => (
              <li key={q.id} className="flex flex-wrap items-center gap-2">
                <a className="font-semibold text-navy underline" href={`/admin/pos?quote=${q.quoteId}`}>{q.customerName}</a>
                <span>for {q.eventDate}</span>
                <span className="text-muted">version {q.version}{q.totalCents != null ? `, ${formatMoney(q.totalCents)}` : ""}</span>
                {q.doc && <a className="text-navy underline" href={`/admin/bookkeeping/invoice/${q.doc.id}`}>{q.doc.number ?? `Number ${q.doc.id}`}</a>}
                {q.doc?.relatedInvoiceId ? <span className="text-xs font-semibold text-[#13895C]">Became an Invoice</span> : null}
              </li>
            ))}
          </ul>
        </section>
      )}
      {editing && editStatus && (await (async () => {
        // Edit order: Add Service (Abraham, Nov 30, 2026, 10:37 / 10:38 PM ET): the order's services and the Services list
        const { listServices, SERVICE_FIELD_EXPLANATIONS } = await import("@/lib/order-services");
        const { listCatalog } = await import("@/lib/service-catalog");
        const ServicesPanel = (await import("../orders/[id]/ServicesPanel")).default;
        const services = (await listServices(editing.orderId)).filter((s) => s.amountCents >= 0); // discounts have their own box
        return (
          <div className="mt-6" data-edit-services>
            <ServicesPanel
              orderId={editing.orderId}
              cancelled={editStatus.status === "CANCELLED"}
              help={SERVICE_FIELD_EXPLANATIONS}
              services={services.map((s) => ({ id: s.id, name: s.name, amountCents: s.amountCents, note: s.note, showNoteOnReceipt: s.showNoteOnReceipt, taxable: s.taxable, locked: Boolean(s.lockedAt) }))}
              catalog={(await listCatalog({ activeOnly: true })).map((c) => ({ id: c.id, name: c.name, priceCents: c.priceCents, taxable: c.taxable }))}
              isOwner={staff.role === "owner"}
              cardLast4={editing.cardLast4}
              paidCents={editing.paidCents}
            />
            {/* New plan A542 (pastCustomerPromoOn, Off): a suggestion only; staff give it with Add Discount below */}
            {await (async () => {
              const past = await (await import("@/lib/marketing-extras")).pastCustomerSuggestion(editStatus.customerId, (await getSettings()) as unknown as Record<string, unknown>, editing.orderId);
              return past ? <p className="mt-4 text-sm" data-past-customer-suggestion><b>Suggestion:</b> this customer has {past.pastOrders} past orders, so the Owner&apos;s rule suggests {past.percent} percent off. To give it, use Add Discount. Nothing is applied by itself.</p> : null;
            })()}
            {/* Add Discount on Edit Order (Abraham, Dec 2, 2026) */}
            {await (async () => {
              const DiscountPanel = (await import("../orders/[id]/DiscountPanel")).default;
              const props = await (await import("@/lib/order-discounts")).discountBoxProps(editing.orderId, staff);
              return props ? <div className="mt-4" data-edit-discounts><DiscountPanel {...props} /></div> : null;
            })()}
          </div>
        );
      })())}
      {staff.role === "owner" && !editing && (
        /* Settings plan step 4 (Owner only): a tick per payment choice on New booking */
        <details className="card mt-6 p-4" data-pay-choices open={ok || err ? true : undefined}>
          <summary className="cursor-pointer font-bold">Payment Choices{payOff.length ? ` (${payOff.length} Switched Off)` : ""}</summary>
          <p className="mt-1 text-sm text-muted">Tick the payment choices staff can use on New booking. An unticked choice is not shown and cannot be used. Keep at least one ticked. Bookings already made are not changed.</p>
          {ok && <p className="mt-1 text-sm font-bold text-navy" data-pay-choices-ok>{ok}</p>}
          {err && <p className="mt-1 text-sm font-bold text-[#C83A2F]" role="alert">{err}</p>}
          <form action={savePosPayChoicesAction} className="mt-3">
            <div className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
              {POS_PAY_CHOICES.map(([k, label]) => (
                <label key={k} className="flex items-center gap-2">
                  <input type="checkbox" name="choice" value={k} defaultChecked={!payOff.includes(k)} data-pay-choice={k} />
                  {label}
                </label>
              ))}
            </div>
            <button className="btn mt-3" type="submit">Save Payment Choices</button>
          </form>
        </details>
      )}
    </div>
  );
}
